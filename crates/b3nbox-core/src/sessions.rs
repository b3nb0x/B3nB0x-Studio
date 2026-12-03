use rusqlite::Connection;
use serde::{Deserialize, Serialize};
use std::sync::{Mutex, MutexGuard};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SessionMessage {
    pub id: i64,
    pub role: String,
    pub content: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct Session {
    pub id: String,
    pub name: String,
    pub created_at: String,
    pub message_count: i64,
    pub owner: String,
}

pub struct SessionStore {
    conn: Mutex<Connection>,
}

impl SessionStore {
    pub fn open(path: &str) -> Result<Self, String> {
        if let Some(dir) = std::path::Path::new(path).parent() {
            std::fs::create_dir_all(dir).map_err(|e| e.to_string())?;
        }
        let conn = Connection::open(path).map_err(|e| e.to_string())?;
        // foreign_keys gilt pro Verbindung und muss bei jedem Oeffnen gesetzt werden.
        conn.execute_batch(
            "PRAGMA foreign_keys = ON;
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                name TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now'))
            );
            CREATE TABLE IF NOT EXISTS session_messages (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                role TEXT NOT NULL,
                content TEXT NOT NULL,
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_session_messages_session ON session_messages(session_id);",
        )
        .map_err(|e| e.to_string())?;
        // Migration: Besitzer-Spalte. Alt-Sessions bekommen '' (nur Admins sehen sie).
        let has_owner = conn
            .prepare("SELECT 1 FROM pragma_table_info('sessions') WHERE name = 'owner'")
            .and_then(|mut st| st.exists([]))
            .map_err(|e| e.to_string())?;
        if !has_owner {
            conn.execute_batch("ALTER TABLE sessions ADD COLUMN owner TEXT NOT NULL DEFAULT ''")
                .map_err(|e| e.to_string())?;
        }
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// Poison-tolerant: ein Panic in einem anderen Thread legt den Store nicht lahm.
    fn lock(&self) -> MutexGuard<'_, Connection> {
        self.conn.lock().unwrap_or_else(|e| e.into_inner())
    }

    pub fn create_session(&self, name: &str, owner: &str) -> Result<Session, String> {
        let id = Uuid::new_v4().to_string();
        let conn = self.lock();
        conn.execute(
            "INSERT INTO sessions (id, name, owner) VALUES (?1, ?2, ?3)",
            rusqlite::params![id, name, owner],
        )
        .map_err(|e| e.to_string())?;
        Ok(Session {
            id,
            name: name.to_string(),
            created_at: String::new(),
            message_count: 0,
            owner: owner.to_string(),
        })
    }

    /// Sessions auflisten; `owner = None` liefert alle (Admin).
    pub fn list_sessions(&self, owner: Option<&str>) -> Result<Vec<Session>, String> {
        let conn = self.lock();
        let mut stmt = conn
            .prepare(
                "SELECT s.id, s.name, s.created_at, COUNT(m.id), s.owner
                 FROM sessions s LEFT JOIN session_messages m ON m.session_id = s.id
                 WHERE ?1 IS NULL OR s.owner = ?1
                 GROUP BY s.id ORDER BY s.created_at DESC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map([owner], |row| {
                Ok(Session {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    created_at: row.get(2)?,
                    message_count: row.get(3)?,
                    owner: row.get(4)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    }

    /// Besitzer einer Session, `None` wenn sie nicht existiert.
    pub fn owner_of(&self, session_id: &str) -> Option<String> {
        let conn = self.lock();
        conn.query_row("SELECT owner FROM sessions WHERE id = ?1", [session_id], |r| r.get(0))
            .ok()
    }

    pub fn add_message(&self, session_id: &str, role: &str, content: &str) -> Result<i64, String> {
        let conn = self.lock();
        conn.execute(
            "INSERT INTO session_messages (session_id, role, content) VALUES (?1, ?2, ?3)",
            rusqlite::params![session_id, role, content],
        )
        .map_err(|e| e.to_string())?;
        Ok(conn.last_insert_rowid())
    }

    /// Speichert Nutzer- und Assistenz-Nachricht atomar in einer Transaktion.
    /// `Ok(false)`, wenn die Session (inzwischen) nicht mehr existiert - dann wird nichts eingefuegt.
    pub fn add_exchange(
        &self,
        session_id: &str,
        user_msg: &str,
        assistant_msg: &str,
    ) -> Result<bool, String> {
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        let exists = tx
            .prepare("SELECT 1 FROM sessions WHERE id = ?1")
            .and_then(|mut st| st.exists([session_id]))
            .map_err(|e| e.to_string())?;
        if !exists {
            return Ok(false); // Drop der Transaktion = Rollback
        }
        for (role, content) in [("user", user_msg), ("assistant", assistant_msg)] {
            tx.execute(
                "INSERT INTO session_messages (session_id, role, content) VALUES (?1, ?2, ?3)",
                rusqlite::params![session_id, role, content],
            )
            .map_err(|e| e.to_string())?;
        }
        tx.commit().map_err(|e| e.to_string())?;
        Ok(true)
    }

    pub fn history(&self, session_id: &str) -> Result<Vec<SessionMessage>, String> {
        let conn = self.lock();
        let mut stmt = conn
            .prepare(
                "SELECT id, role, content, created_at FROM session_messages
                 WHERE session_id = ?1 ORDER BY id ASC",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(rusqlite::params![session_id], |row| {
                Ok(SessionMessage {
                    id: row.get(0)?,
                    role: row.get(1)?,
                    content: row.get(2)?,
                    created_at: row.get(3)?,
                })
            })
            .map_err(|e| e.to_string())?
            .collect::<Result<Vec<_>, _>>()
            .map_err(|e| e.to_string())?;
        Ok(rows)
    }

    pub fn delete_session(&self, session_id: &str) -> Result<bool, String> {
        // Explizit in einer Transaktion: Alt-DBs haben kein ON DELETE CASCADE.
        let mut conn = self.lock();
        let tx = conn.transaction().map_err(|e| e.to_string())?;
        tx.execute("DELETE FROM session_messages WHERE session_id = ?1", rusqlite::params![session_id])
            .map_err(|e| e.to_string())?;
        let deleted = tx
            .execute("DELETE FROM sessions WHERE id = ?1", rusqlite::params![session_id])
            .map_err(|e| e.to_string())?;
        tx.commit().map_err(|e| e.to_string())?;
        Ok(deleted > 0)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn session_lifecycle() {
        let store = SessionStore::open(":memory:").unwrap();
        let session = store.create_session("Test-Chat", "anna").unwrap();
        assert!(!session.id.is_empty());

        store.add_message(&session.id, "user", "Hallo").unwrap();
        store.add_message(&session.id, "assistant", "Hi! Wie kann ich helfen?").unwrap();

        let history = store.history(&session.id).unwrap();
        assert_eq!(history.len(), 2);
        assert_eq!(history[0].role, "user");
        assert_eq!(history[1].content, "Hi! Wie kann ich helfen?");

        let sessions = store.list_sessions(None).unwrap();
        assert_eq!(sessions.len(), 1);
        assert_eq!(sessions[0].message_count, 2);
        assert_eq!(sessions[0].name, "Test-Chat");
        assert_eq!(store.owner_of(&session.id).as_deref(), Some("anna"));
        assert_eq!(store.list_sessions(Some("anna")).unwrap().len(), 1);
        assert!(store.list_sessions(Some("bob")).unwrap().is_empty());

        assert!(store.delete_session(&session.id).unwrap());
        assert!(store.history(&session.id).unwrap().is_empty());
        assert!(store.list_sessions(None).unwrap().is_empty());
        assert!(store.owner_of(&session.id).is_none());
    }

    #[test]
    fn add_exchange_on_deleted_session_inserts_nothing() {
        let store = SessionStore::open(":memory:").unwrap();
        let s = store.create_session("Chat", "anna").unwrap();
        assert!(store.add_exchange(&s.id, "Frage", "Antwort").unwrap());
        let h = store.history(&s.id).unwrap();
        assert_eq!((h[0].role.as_str(), h[1].role.as_str()), ("user", "assistant"));

        assert!(store.delete_session(&s.id).unwrap());
        assert!(!store.add_exchange(&s.id, "Frage", "Antwort").unwrap());
        assert!(!store.add_exchange("gibt-es-nicht", "a", "b").unwrap());
        let n: i64 = store
            .lock()
            .query_row("SELECT COUNT(*) FROM session_messages", [], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
    }

    #[test]
    fn delete_session_removes_messages_only_of_that_session() {
        let store = SessionStore::open(":memory:").unwrap();
        let a = store.create_session("A", "anna").unwrap();
        let b = store.create_session("B", "anna").unwrap();
        store.add_exchange(&a.id, "x", "y").unwrap();
        store.add_exchange(&b.id, "x", "y").unwrap();
        assert!(store.delete_session(&a.id).unwrap());
        assert!(!store.delete_session(&a.id).unwrap());
        let n: i64 = store
            .lock()
            .query_row("SELECT COUNT(*) FROM session_messages WHERE session_id = ?1", [&a.id], |r| r.get(0))
            .unwrap();
        assert_eq!(n, 0);
        assert_eq!(store.history(&b.id).unwrap().len(), 2);
    }

    #[test]
    fn poisoned_mutex_does_not_break_store() {
        let store = std::sync::Arc::new(SessionStore::open(":memory:").unwrap());
        let s2 = store.clone();
        let _ = std::thread::spawn(move || {
            let _guard = s2.conn.lock().unwrap();
            panic!("absichtlich");
        })
        .join();
        assert!(store.conn.is_poisoned());
        let s = store.create_session("nach Panic", "anna").unwrap();
        assert!(store.add_exchange(&s.id, "a", "b").unwrap());
        assert_eq!(store.list_sessions(None).unwrap().len(), 1);
    }

    #[test]
    fn legacy_db_gets_owner_column() {
        let path = std::env::temp_dir().join(format!("b3nbox-sess-{}.db", Uuid::new_v4()));
        let p = path.to_string_lossy().to_string();
        Connection::open(&p)
            .unwrap()
            .execute_batch(
                "CREATE TABLE sessions (id TEXT PRIMARY KEY, name TEXT NOT NULL,
                 created_at TEXT NOT NULL DEFAULT (datetime('now')));
                 INSERT INTO sessions (id, name) VALUES ('alt', 'Alt');",
            )
            .unwrap();
        let store = SessionStore::open(&p).unwrap();
        assert_eq!(store.owner_of("alt").as_deref(), Some(""));
        // zweites Oeffnen darf nicht an der Migration scheitern
        drop(store);
        SessionStore::open(&p).unwrap();
        let _ = std::fs::remove_file(&path);
    }
}
