import { useEffect, useState } from "react";
import { api } from "../api";

type UserEntry = { name: string; role: string; active: boolean; has_key: boolean; source: string };

export default function Users() {
  const [users, setUsers] = useState<UserEntry[]>([]);
  const [msg, setMsg] = useState<string | null>(null);
  const [newKey, setNewKey] = useState<{ name: string; key: string } | null>(null);

  const load = () =>
    api
      .users()
      .then((r) => setUsers(r.users ?? []))
      .catch((e) => setUsers([]));
  useEffect(() => {
    load();
  }, []);

  const activate = async (name: string, role: string) => {
    try {
      const r = await api.activateUser(name, role);
      if (r.error) {
        setMsg(r.error);
        setNewKey(null);
      } else {
        setNewKey({ name: r.name, key: r.key });
        setMsg(null);
      }
    } catch (e) {
      setMsg(`Fehler: ${e}`);
      setNewKey(null);
    }
    load();
  };

  const deactivate = async (name: string) => {
    try {
      const r = await api.deactivateUser(name);
      setMsg(r.error ?? null);
    } catch (e) {
      setMsg(`Fehler: ${e}`);
    }
    load();
  };

  return (
    <section>
      <h2>Nutzer-Verwaltung</h2>
      <p>
        Kandidaten kommen von diesem PC (<code>/etc/passwd</code>, UID ≥ 1000, Home unter
        <code> /home</code>). Aktivieren, Rolle setzen — der API-Key wird <strong>nur einmal</strong>{" "}
        angezeigt. Authentifizierung läuft über dieselbe Session-Prüfung wie der Admin-Key.
      </p>
      {msg && <p><strong>{msg}</strong></p>}
      {newKey && (
        <p style={{ background: "#0f172a", border: "1px solid #8b5cf6", padding: 8 }}>
          <strong>Key für {newKey.name} (NUR JETZT sichtbar):</strong>
          <br />
          <code>{newKey.key}</code>
        </p>
      )}
      {users.length === 0 && <p>Keine Nutzer-Kandidaten gefunden.</p>}
      {users.map((u) => (
        <div key={u.name} style={{ display: "flex", gap: "0.5rem", alignItems: "center", margin: "0.3rem 0" }}>
          <code>{u.name}</code>
          <span style={{ opacity: 0.7 }}>
            {u.role} · {u.active ? "aktiv" : "inaktiv"} · {u.source === "pc" ? "PC-User" : "lokal"}
            {u.has_key ? " · Key vorhanden" : ""}
          </span>
          {u.active ? (
            <button onClick={() => deactivate(u.name)}>Deaktivieren</button>
          ) : (
            <>
              <button onClick={() => activate(u.name, "user")}>Aktivieren (user)</button>
              <button onClick={() => activate(u.name, "admin")}>Aktivieren (admin)</button>
            </>
          )}
        </div>
      ))}
    </section>
  );
}
