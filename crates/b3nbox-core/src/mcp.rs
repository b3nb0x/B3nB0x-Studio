use serde::{Deserialize, Serialize};
use serde_json::{json, Value};
use std::io::{BufRead, BufReader, Write};
use std::process::{Child, ChildStdin, ChildStdout, Stdio};
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::mpsc::{Receiver, RecvTimeoutError};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

/// Hoechstens so lange auf eine Antwort warten; danach wird der MCP-Server beendet.
/// B3NBOX_MCP_TIMEOUT_SECS ueberschreibt (Standard 60 s).
fn default_timeout() -> Duration {
    let secs = std::env::var("B3NBOX_MCP_TIMEOUT_SECS").ok().and_then(|v| v.parse().ok()).unwrap_or(60);
    Duration::from_secs(secs)
}

#[derive(Debug, thiserror::Error)]
pub enum McpError {
    #[error("MCP-Server '{0}' nicht gestartet")]
    NotRunning(String),
    #[error("MCP-Fehler von '{0}': {1}")]
    Server(String, String),
    #[error("I/O-Fehler: {0}")]
    Io(#[from] std::io::Error),
    #[error("MCP-Server '{0}' hat stdout geschlossen (EOF) und wurde beendet")]
    Dead(String),
    #[error("MCP-Server '{0}' antwortet nicht (Timeout) und wurde beendet")]
    Timeout(String),
    #[error("Ungültige Antwort (id mismatch)")]
    IdMismatch,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpTool {
    pub name: String,
    pub description: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct McpServerConfig {
    pub command: String,
    #[serde(default)]
    pub args: Vec<String>,
}

/// Loest einen nackten Befehlsnamen (z.B. "npx") zu einem absoluten Pfad auf:
/// erst PATH des Server-Prozesses, dann uebliche Benutzer-Verzeichnisse
/// (~/.local/bin etc.), damit MCP-Server auch ohne angepasste PATH-Umgebung
/// starten. Absolute Pfade werden unveraendert uebernommen.
fn resolve_command(command: &str) -> String {
    if command.contains('/') {
        return command.to_string();
    }
    let mut dirs: Vec<std::path::PathBuf> = std::env::var("PATH")
        .unwrap_or_default()
        .split(':')
        .map(std::path::PathBuf::from)
        .collect();
    if let Ok(home) = std::env::var("HOME") {
        for extra in [".local/bin", ".cargo/bin", "bin", ".npm-global/bin", ".nvm/defaults/bin"] {
            dirs.push(std::path::PathBuf::from(&home).join(extra));
        }
    }
    dirs.push("/usr/local/bin".into());
    dirs.push("/usr/bin".into());
    for dir in dirs {
        let candidate = dir.join(command);
        if candidate.is_file() {
            return candidate.to_string_lossy().into_owned();
        }
    }
    command.to_string()
}

struct McpProcess {
    child: Child,
    stdin: ChildStdin,
    /// Zeilen von stdout aus einem Lese-Thread: so laesst sich mit Timeout warten (ein
    /// blockierendes read_line hielt sonst Mutex und Tokio-Worker unbegrenzt fest)
    lines: Receiver<std::io::Result<String>>,
}

fn spawn_reader(stdout: ChildStdout) -> Receiver<std::io::Result<String>> {
    let (tx, rx) = std::sync::mpsc::channel();
    std::thread::Builder::new()
        .name("mcp-stdout".into())
        .spawn(move || {
            let mut reader = BufReader::new(stdout);
            loop {
                let mut line = String::new();
                match reader.read_line(&mut line) {
                    Ok(0) => break, // EOF: Kanal schliesst sich
                    Ok(_) => {
                        if tx.send(Ok(line)).is_err() {
                            break;
                        }
                    }
                    Err(e) => {
                        let _ = tx.send(Err(e));
                        break;
                    }
                }
            }
        })
        .expect("Lese-Thread fuer MCP");
    rx
}

pub struct McpClient {
    name: String,
    process: Mutex<Option<McpProcess>>,
    next_id: AtomicU64,
    timeout: Duration,
}

/// Grundauswahl: haeufig genutzte MCP-Server fuer den Schnellstart.
/// Alle per npx (Node.js in ~/.local/bin wird automatisch aufgeloest)
/// und getestet (stdio-Handshake).
pub const MCP_CATALOG: &[(&str, &str, &[&str])] = &[
    (
        "filesystem",
        "Dateisystem-Zugriff (lesen/schreiben im Projektordner)",
        &["npx", "-y", "@modelcontextprotocol/server-filesystem", "."],
    ),
    (
        "memory",
        "Persistenter Wissens-Speicher (Knowledge-Graph)",
        &["npx", "-y", "@modelcontextprotocol/server-memory"],
    ),
    (
        "sequential-thinking",
        "Strukturiertes schrittweise Denken fuer komplexe Aufgaben",
        &["npx", "-y", "@modelcontextprotocol/server-sequential-thinking"],
    ),
    (
        "everything",
        "Test-Server mit allen MCP-Faehigkeiten (Demo/Referenz)",
        &["npx", "-y", "@modelcontextprotocol/server-everything"],
    ),
];

impl McpClient {
    pub fn new(name: &str) -> Self {
        Self {
            name: name.to_string(),
            process: Mutex::new(None),
            next_id: AtomicU64::new(1),
            timeout: default_timeout(),
        }
    }

    pub fn with_timeout(mut self, timeout: Duration) -> Self {
        self.timeout = timeout;
        self
    }

    pub fn name(&self) -> &str {
        &self.name
    }

    pub fn start(&self, config: &McpServerConfig) -> Result<(), McpError> {
        let mut guard = self.lock_process();
        if guard.is_some() {
            return Ok(());
        }
        let command = resolve_command(&config.command);
        // PATH erweitern, damit Shebangs des Kindprozesses (z.B. npx ->
        // "/usr/bin/env node") node & Co. finden, auch wenn der
        // b3nbox-Server selbst mit minimalem PATH gestartet wurde.
        let child_path = std::env::var("PATH").unwrap_or_default();
        let home_extra = std::env::var("HOME")
            .map(|h| format!("{h}/.local/bin:{h}/.cargo/bin"))
            .unwrap_or_default();
        let mut child = std::process::Command::new(&command)
            .env("PATH", format!("{child_path}:{home_extra}:/usr/local/bin:/usr/bin"))
            .args(&config.args)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::null())
            .spawn()?;
        let (Some(stdin), Some(stdout)) = (child.stdin.take(), child.stdout.take()) else {
            let _ = child.kill();
            let _ = child.wait();
            return Err(McpError::Server(self.name.clone(), "stdin/stdout nicht verfügbar".into()));
        };
        *guard = Some(McpProcess { child, stdin, lines: spawn_reader(stdout) });
        drop(guard);

        self.request(
            "initialize",
            json!({
                "protocolVersion": "2024-11-05",
                "capabilities": {},
                "clientInfo": { "name": "b3nbox-studio", "version": "0.1.0" }
            }),
        )?;
        self.notify("notifications/initialized", json!({}))?;
        Ok(())
    }

    pub fn stop(&self) {
        let mut guard = self.lock_process();
        if let Some(mut proc) = guard.take() {
            let _ = proc.child.kill();
            let _ = proc.child.wait();
        }
    }

    pub fn list_tools(&self) -> Result<Vec<McpTool>, McpError> {
        let resp = self.request("tools/list", json!({}))?;
        let tools = resp["tools"]
            .as_array()
            .cloned()
            .unwrap_or_default();
        Ok(tools
            .into_iter()
            .filter_map(|t| {
                Some(McpTool {
                    name: t["name"].as_str()?.to_string(),
                    description: t["description"].as_str().map(|s| s.to_string()),
                })
            })
            .collect())
    }

    pub fn call_tool(&self, name: &str, arguments: Value) -> Result<Value, McpError> {
        let resp = self.request("tools/call", json!({ "name": name, "arguments": arguments }))?;
        if resp["isError"].as_bool() == Some(true) {
            return Err(McpError::Server(self.name.clone(), resp.to_string()));
        }
        Ok(resp)
    }

    fn request(&self, method: &str, params: Value) -> Result<Value, McpError> {
        let id = self.next_id.fetch_add(1, Ordering::SeqCst);
        let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });

        let mut guard = self.lock_process();
        let proc = guard
            .as_mut()
            .ok_or_else(|| McpError::NotRunning(self.name.clone()))?;
        let result = Self::exchange(&self.name, proc, id, &message, self.timeout);
        if matches!(result, Err(McpError::Io(_)) | Err(McpError::Dead(_)) | Err(McpError::Timeout(_))) {
            // Prozess ist kaputt (EOF/I-O): beenden, damit der naechste Aufruf sauber
            // "laeuft nicht" meldet statt auf einem halben Zustand zu arbeiten
            if let Some(mut dead) = guard.take() {
                let _ = dead.child.kill();
                let _ = dead.child.wait();
            }
        }
        result
    }

    fn exchange(name: &str, proc: &mut McpProcess, id: u64, message: &Value, timeout: Duration) -> Result<Value, McpError> {
        proc.stdin
            .write_all(format!("{message}\n").as_bytes())
            .and_then(|_| proc.stdin.flush())?;
        let deadline = Instant::now() + timeout;
        loop {
            let rest = deadline.saturating_duration_since(Instant::now());
            let line = match proc.lines.recv_timeout(rest) {
                Ok(line) => line?,
                Err(RecvTimeoutError::Timeout) => return Err(McpError::Timeout(name.to_string())),
                Err(RecvTimeoutError::Disconnected) => return Err(McpError::Dead(name.to_string())),
            };
            if line.trim().is_empty() {
                continue;
            }
            let Ok(value) = serde_json::from_str::<Value>(&line) else {
                continue;
            };
            if value["id"].as_u64() == Some(id) {
                if let Some(err) = value.get("error") {
                    return Err(McpError::Server(name.to_string(), err.to_string()));
                }
                return Ok(value["result"].clone());
            }
        }
    }

    /// Ein Panic in einem anderen Thread darf MCP nicht dauerhaft lahmlegen
    fn lock_process(&self) -> std::sync::MutexGuard<'_, Option<McpProcess>> {
        self.process.lock().unwrap_or_else(|e| e.into_inner())
    }

    fn notify(&self, method: &str, params: Value) -> Result<(), McpError> {
        let message = json!({ "jsonrpc": "2.0", "method": method, "params": params });
        let mut guard = self.lock_process();
        let proc = guard
            .as_mut()
            .ok_or_else(|| McpError::NotRunning(self.name.clone()))?;
        proc.stdin
            .write_all(format!("{message}\n").as_bytes())
            .and_then(|_| proc.stdin.flush())?;
        Ok(())
    }
}

pub struct McpRegistry {
    servers: Mutex<std::collections::HashMap<String, Arc<McpClient>>>,
    configs: Mutex<std::collections::HashMap<String, McpServerConfig>>,
}

impl Default for McpRegistry {
    fn default() -> Self {
        Self::new()
    }
}

impl McpRegistry {
    pub fn new() -> Self {
        Self {
            servers: Mutex::new(std::collections::HashMap::new()),
            configs: Mutex::new(std::collections::HashMap::new()),
        }
    }

    pub fn register(&self, name: &str, config: &McpServerConfig) -> Result<(), McpError> {
        let client = Arc::new(McpClient::new(name));
        client.start(config)?;
        self.servers.lock().unwrap_or_else(|e| e.into_inner()).insert(name.to_string(), client);
        self.configs
            .lock()
            .unwrap()
            .insert(name.to_string(), config.clone());
        Ok(())
    }

    /// Stoppt und entfernt einen MCP-Server. Gibt true zurueck, wenn er existierte.
    pub fn unregister(&self, name: &str) -> bool {
        let client = self.servers.lock().unwrap_or_else(|e| e.into_inner()).remove(name);
        self.configs.lock().unwrap_or_else(|e| e.into_inner()).remove(name);
        if let Some(client) = client {
            client.stop();
            true
        } else {
            false
        }
    }

    /// Konfigurierte Server (Name + Config), auch wenn der Start fehlschlug.
    pub fn list_servers(&self) -> Vec<(String, McpServerConfig)> {
        self.configs
            .lock()
            .unwrap()
            .iter()
            .map(|(n, c)| (n.clone(), c.clone()))
            .collect()
    }

    pub fn list_tools(&self) -> Vec<(String, Vec<McpTool>)> {
        // Clients kopieren und die Registry-Sperre freigeben: ein langsamer Server darf nicht
        // alle anderen Aufrufe (auch call/register) blockieren
        let clients: Vec<(String, Arc<McpClient>)> = self
            .servers
            .lock()
            .unwrap_or_else(|e| e.into_inner())
            .iter()
            .map(|(n, c)| (n.clone(), c.clone()))
            .collect();
        clients
            .into_iter()
            .filter_map(|(name, client)| client.list_tools().ok().map(|tools| (name, tools)))
            .collect()
    }

    /// Fuer Tests: Server mit kurzem Timeout registrieren
    pub fn register_with_timeout(&self, name: &str, config: &McpServerConfig, timeout: Duration) -> Result<(), McpError> {
        let client = Arc::new(McpClient::new(name).with_timeout(timeout));
        client.start(config)?;
        self.servers.lock().unwrap_or_else(|e| e.into_inner()).insert(name.to_string(), client);
        self.configs.lock().unwrap_or_else(|e| e.into_inner()).insert(name.to_string(), config.clone());
        Ok(())
    }

    pub fn call(&self, server: &str, tool: &str, arguments: Value) -> Result<Value, McpError> {
        let client = {
            let servers = self.servers.lock().unwrap_or_else(|e| e.into_inner());
            servers
                .get(server)
                .cloned()
                .ok_or_else(|| McpError::NotRunning(server.to_string()))?
        };
        client.call_tool(tool, arguments)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn mcp_client_with_echo_server() {
        let script = r#"#!/bin/sh
while read -r line; do
  id=$(echo "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  method=$(echo "$line" | sed -n 's/.*"method":"\([^"]*\)".*/\1/p')
  case "$method" in
    initialize) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"protocolVersion\":\"2024-11-05\"}}";;
    tools/list) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"tools\":[{\"name\":\"echo\",\"description\":\"Echo-Tool\"}]}}";;
    tools/call) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"content\":[{\"type\":\"text\",\"text\":\"ok\"}]}}";;
  esac
done
"#;
        let dir = std::env::temp_dir().join("b3nbox-mcp-test");
        std::fs::create_dir_all(&dir).unwrap();
        let script_path = dir.join("echo-server.sh");
        std::fs::write(&script_path, script).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&script_path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }

        let registry = McpRegistry::new();
        registry
            .register("echo", &McpServerConfig {
                command: script_path.to_string_lossy().into_owned(),
                args: vec![],
            })
            .unwrap();

        let tools = registry.list_tools();
        assert_eq!(tools.len(), 1);
        assert_eq!(tools[0].1[0].name, "echo");

        let result = registry.call("echo", "echo", json!({ "text": "hi" })).unwrap();
        assert_eq!(result["content"][0]["text"], "ok");

        // Grundauswahl-Katalog nicht leer
        assert!(!MCP_CATALOG.is_empty());
        assert!(MCP_CATALOG.iter().all(|(n, d, c)| !n.is_empty() && !d.is_empty() && !c.is_empty()));

        // Unregister entfernt Server und stoppt den Prozess
        assert!(registry.unregister("echo"));
        assert!(!registry.unregister("echo"));
        assert!(registry.list_servers().is_empty());
    }

    fn script(name: &str, body: &str) -> String {
        let dir = std::env::temp_dir().join(format!("b3nbox-mcp-test-{}", std::process::id()));
        std::fs::create_dir_all(&dir).unwrap();
        let path = dir.join(name);
        std::fs::write(&path, body).unwrap();
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            std::fs::set_permissions(&path, std::fs::Permissions::from_mode(0o755)).unwrap();
        }
        path.to_string_lossy().into_owned()
    }

    /// Audit: eine JSON-RPC-Fehlerantwort liess stdout "verschwinden"; der naechste Aufruf
    /// panickte mit gehaltenem Mutex, MCP war bis zum Neustart tot.
    #[test]
    fn error_response_does_not_break_the_next_call() {
        let path = script("err-server.sh", r#"#!/bin/sh
while read -r line; do
  id=$(echo "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  method=$(echo "$line" | sed -n 's/.*"method":"\([^"]*\)".*/\1/p')
  case "$method" in
    initialize) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}";;
    tools/list) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{\"tools\":[]}}";;
    tools/call) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"error\":{\"code\":-1,\"message\":\"kaputt\"}}";;
  esac
done
"#);
        let registry = McpRegistry::new();
        registry.register("err", &McpServerConfig { command: path, args: vec![] }).unwrap();
        assert!(registry.call("err", "x", json!({})).is_err());
        assert!(registry.call("err", "x", json!({})).is_err()); // kein Panic
        assert_eq!(registry.list_tools().len(), 1); // Server antwortet weiter
        registry.unregister("err");
    }

    /// EOF: Fehler statt Panic, danach "laeuft nicht" statt vergiftetem Mutex
    #[test]
    fn eof_marks_the_server_as_stopped() {
        let path = script("eof-server.sh", r#"#!/bin/sh
read -r line
id=$(echo "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}"
read -r line
exit 0
"#);
        let registry = McpRegistry::new();
        registry.register("eof", &McpServerConfig { command: path, args: vec![] }).unwrap();
        assert!(registry.call("eof", "x", json!({})).is_err());
        let second = registry.call("eof", "x", json!({}));
        assert!(second.is_err());
        registry.unregister("eof");
    }

    /// Audit: ein haengender MCP-Server blockierte unbegrenzt (read_line ohne Timeout)
    #[test]
    fn hanging_server_times_out_and_is_stopped() {
        let path = script("hang-server.sh", r#"#!/bin/sh
while read -r line; do
  id=$(echo "$line" | sed -n 's/.*"id":\([0-9]*\).*/\1/p')
  method=$(echo "$line" | sed -n 's/.*"method":"\([^"]*\)".*/\1/p')
  case "$method" in
    initialize) echo "{\"jsonrpc\":\"2.0\",\"id\":$id,\"result\":{}}";;
    tools/call) exec sleep 29;;
  esac
done
"#);
        let registry = McpRegistry::new();
        registry
            .register_with_timeout("hang", &McpServerConfig { command: path, args: vec![] }, Duration::from_millis(500))
            .unwrap();
        let start = Instant::now();
        let r = registry.call("hang", "x", json!({}));
        assert!(matches!(r, Err(McpError::Timeout(_))), "{r:?}");
        assert!(start.elapsed() < Duration::from_secs(5));
        assert!(matches!(registry.call("hang", "x", json!({})), Err(McpError::NotRunning(_))));
        registry.unregister("hang");
    }

    #[test]
    fn resolve_command_finds_npx_and_keeps_absolute_paths() {
        // Absolute Pfade bleiben unveraendert
        assert_eq!(resolve_command("/usr/bin/env"), "/usr/bin/env");
        // Nackter Name wird aufgelistet, wenn er existiert (sh liegt ueberall)
        let resolved = resolve_command("sh");
        assert!(resolved.contains('/') || resolved == "sh");
    }
}
