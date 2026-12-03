//! Nutzer-Verwaltung auf Basis der PC-Benutzer (SQLite).
//!
//! Kandidaten kommen aus /etc/passwd (UID >= 1000, Home unter /home,
//! Login-Shell). Der Admin aktiviert sie in der Web-GUI, setzt die Rolle
//! und erhaelt den API-Key (Klartext nur einmal, gespeichert wird der
//! SHA-512-Hash). Ungesalzen ist hier ok: Keys sind zufaellige UUIDv4
//! (122 Bit), und der Hash dient direkt als Lookup-Spalte.
use rusqlite::Connection;
use sha2::{Digest, Sha512};
use std::sync::Mutex;

pub struct UserStore {
    conn: Mutex<Connection>,
}

#[derive(Debug, Clone, serde::Serialize)]
pub struct UserEntry {
    pub name: String,
    pub role: String,
    pub active: bool,
    pub has_key: bool,
    pub source: String, // "pc" = aus /etc/passwd, "lokal" = vom Admin angelegt
}

fn hash_token(token: &str) -> String {
    let digest = Sha512::digest(token.as_bytes());
    format!("{digest:x}")
}

/// PC-Benutzer als Kandidaten: UID >= 1000, Home unter /home, Login-Shell.
pub fn pc_users() -> Vec<String> {
    let Ok(passwd) = std::fs::read_to_string("/etc/passwd") else {
        return vec![];
    };
    passwd
        .lines()
        .filter_map(|line| {
            let f: Vec<&str> = line.split(':').collect();
            if f.len() != 7 {
                return None;
            }
            let uid: u32 = f[2].parse().ok()?;
            let home = f[5];
            let shell = f[6];
            if uid >= 1000
                && home.starts_with("/home/")
                && !shell.ends_with("nologin")
                && !shell.ends_with("false")
            {
                Some(f[0].to_string())
            } else {
                None
            }
        })
        .collect()
}

impl UserStore {
    pub fn open(db_path: &str) -> Result<Self, String> {
        let conn = Connection::open(db_path).map_err(|e| e.to_string())?;
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS users (
                name TEXT PRIMARY KEY,
                role TEXT NOT NULL DEFAULT 'user',
                key_hash TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL DEFAULT (datetime('now')),
                active INTEGER NOT NULL DEFAULT 0,
                source TEXT NOT NULL DEFAULT 'lokal'
            );",
        )
        .map_err(|e| e.to_string())?;
        Ok(Self {
            conn: Mutex::new(conn),
        })
    }

    /// PC-Benutzer als inaktive Kandidaten eintragen (idempotent).
    pub fn seed_pc_users(&self) -> Result<usize, String> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        let mut added = 0;
        for name in pc_users() {
            added += conn
                .execute(
                    "INSERT OR IGNORE INTO users (name, source) VALUES (?1, 'pc')",
                    [&name],
                )
                .map_err(|e| e.to_string())?;
        }
        Ok(added)
    }

    /// Alle Nutzer. Panikfrei: DB-Fehler werden geloggt, es wird geliefert was lesbar ist.
    pub fn list(&self) -> Vec<UserEntry> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        let mut stmt = match conn
            .prepare("SELECT name, role, active, key_hash != '', source FROM users ORDER BY name")
        {
            Ok(stmt) => stmt,
            Err(e) => {
                tracing::warn!("users-Query vorbereiten fehlgeschlagen: {e}");
                return vec![];
            }
        };
        let rows = match stmt.query_map([], |row| {
            Ok(UserEntry {
                name: row.get(0)?,
                role: row.get(1)?,
                active: row.get::<_, i64>(2)? != 0,
                has_key: row.get(3)?,
                source: row.get(4)?,
            })
        }) {
            Ok(rows) => rows,
            Err(e) => {
                tracing::warn!("users-Query fehlgeschlagen: {e}");
                return vec![];
            }
        };
        rows.filter_map(|r| {
            r.map_err(|e| tracing::warn!("users-Zeile nicht lesbar, uebersprungen: {e}"))
                .ok()
        })
        .collect()
    }

    /// Aktiviert (oder legt an) einen Nutzer mit Rolle und erzeugt einen
    /// API-Key. Klartext nur hier, gespeichert wird der SHA-512-Hash.
    pub fn activate(&self, name: &str, role: &str) -> Result<String, String> {
        let key = format!("bxu-{}", uuid::Uuid::new_v4());
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        conn.execute(
            "INSERT INTO users (name, role, key_hash, active, source)
             VALUES (?1, ?2, ?3, 1,
                COALESCE((SELECT source FROM users WHERE name = ?1), 'lokal'))
             ON CONFLICT(name) DO UPDATE SET role = ?2, key_hash = ?3, active = 1",
            rusqlite::params![name, role, hash_token(&key)],
        )
        .map_err(|e| e.to_string())?;
        Ok(key)
    }

    /// Deaktiviert einen Nutzer und loescht seinen Key-Hash.
    pub fn deactivate(&self, name: &str) -> Result<bool, String> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        let changed = conn
            .execute(
                "UPDATE users SET active = 0, key_hash = '' WHERE name = ?1",
                [&name],
            )
            .map_err(|e| e.to_string())?;
        Ok(changed > 0)
    }

    /// Prueft einen Bearer-Token gegen aktive Nutzer-Keys.
    /// Liefert AuthInfo (name, role) - kompatibel zu auth::AuthInfo.
    pub fn verify_key(&self, token: &str) -> Option<(String, String)> {
        let conn = self.conn.lock().unwrap_or_else(|e| e.into_inner());
        conn.query_row(
            "SELECT name, role FROM users WHERE key_hash = ?1 AND active = 1",
            [hash_token(token)],
            |row| Ok((row.get::<_, String>(0)?, row.get::<_, String>(1)?)),
        )
        .ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn temp_store() -> UserStore {
        let dir = std::env::temp_dir().join(format!("b3nbox-users-test-{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        UserStore::open(&dir.join("users.db").to_string_lossy()).unwrap()
    }

    #[test]
    fn activate_verify_deactivate_roundtrip() {
        let store = temp_store();
        let key = store.activate("anna", "admin").unwrap();
        assert!(key.starts_with("bxu-"));
        // Klartext-Key gilt, falscher nicht
        assert_eq!(store.verify_key(&key).unwrap().0, "anna");
        assert_eq!(store.verify_key(&key).unwrap().1, "admin");
        assert!(store.verify_key("bxu-falsch").is_none());
        // Klartext-Key wird nie gespeichert - nur der Hash
        let stored_hash = || -> String {
            let conn = store.conn.lock().unwrap_or_else(|e| e.into_inner());
            conn.query_row("SELECT key_hash FROM users WHERE name = 'anna'", [], |r| r.get(0))
                .unwrap()
        };
        assert_ne!(stored_hash(), key);
        assert_eq!(stored_hash(), hash_token(&key));
        // Deaktiviert -> Key ungültig, Hash geloescht
        assert!(store.deactivate("anna").unwrap());
        assert!(store.verify_key(&key).is_none());
        assert_eq!(stored_hash(), "");
    }

    #[test]
    fn pc_users_are_seeded_inactive() {
        let store = temp_store();
        store.seed_pc_users().unwrap();
        let users = store.list();
        for u in &users {
            if u.source == "pc" {
                assert!(!u.active, "PC-User '{}' darf nicht aktiv sein", u.name);
                assert!(!u.has_key, "PC-User '{}' darf keinen Key haben", u.name);
            }
        }
    }
}
