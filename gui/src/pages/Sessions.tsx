import { useRef, useState } from "react";
import { api, errorText } from "../api";
import { ErrorText, Loading, useLoad } from "../useLoad";

export default function Sessions() {
  const { data, error: loadError, loading, reload: load } = useLoad(api.listSessions);
  const sessions: any[] = data?.sessions ?? [];
  const [activeId, setActiveId] = useState<string | null>(null);
  // Aktive Session fuer Antworten, die erst nach einem Wechsel eintreffen
  const activeRef = useRef<string | null>(null);
  const [messages, setMessages] = useState<any[]>([]);
  const [message, setMessage] = useState("");
  const [name, setName] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const select = (id: string | null) => {
    activeRef.current = id;
    setActiveId(id);
    setMessages([]);
    setError(null);
  };

  const openSession = async (id: string) => {
    select(id);
    try {
      const r = await api.getSession(id);
      if (activeRef.current === id) setMessages(r.messages ?? []);
    } catch (e) {
      if (activeRef.current === id) setError(errorText(e));
    }
  };

  const create = async () => {
    if (!name) return;
    setError(null);
    try {
      const s = await api.createSession(name);
      setName("");
      load();
      openSession(s.id);
    } catch (e) {
      setError(errorText(e));
    }
  };

  const send = async () => {
    const id = activeId;
    const text = message;
    if (!text || !id || busy) return;
    setBusy(true);
    setError(null);
    try {
      const r = await api.sessionChat(id, text);
      if (activeRef.current === id) {
        setMessages((prev) => [...prev, { role: "user", content: text }, { role: "assistant", content: r.content }]);
        setMessage("");
      }
      load();
    } catch (e) {
      if (activeRef.current === id) setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  const remove = async (id: string, sessionName: string) => {
    if (!confirm(`Session "${sessionName}" wirklich löschen?`)) return;
    setError(null);
    try {
      await api.deleteSession(id);
      if (activeRef.current === id) select(null);
    } catch (e) {
      setError(errorText(e));
    }
    load();
  };

  return (
    <section>
      <h2>Sessions</h2>
      <p>Persistente Konversationen — die volle Historie wird als Kontext mitgesendet.</p>

      <form
        style={{ display: "flex", gap: "0.5rem", marginBottom: "1rem" }}
        onSubmit={(e) => {
          e.preventDefault();
          create();
        }}
      >
        <input aria-label="Session-Name" placeholder="Session-Name" value={name} onChange={(e) => setName(e.target.value)} />
        <button type="submit">Neue Session</button>
      </form>
      <ErrorText error={loadError} />
      <ErrorText error={error} />

      <div style={{ display: "grid", gridTemplateColumns: "240px 1fr", gap: "1rem" }}>
        <div>
          <h4>Sessions ({sessions.length})</h4>
          <Loading loading={loading} />
          <ul style={{ listStyle: "none", padding: 0 }}>
            {sessions.map((s) => (
              <li key={s.id} style={{ marginBottom: 6 }}>
                <button
                  onClick={() => openSession(s.id)}
                  aria-current={activeId === s.id ? "true" : undefined}
                  style={{
                    cursor: "pointer",
                    background: activeId === s.id ? "#8b5cf6" : "#0f172a",
                    color: activeId === s.id ? "#fff" : "#e2e8f0",
                    border: "1px solid #ccc",
                    borderRadius: 6,
                    padding: "0.4rem 0.6rem",
                    width: "100%",
                    textAlign: "left",
                  }}
                >
                  {s.name} ({s.message_count})
                </button>{" "}
                <button onClick={() => remove(s.id, s.name)} title="Löschen" aria-label={`Session ${s.name} löschen`}>
                  ×
                </button>
              </li>
            ))}
          </ul>
        </div>

        <div>
          {activeId ? (
            <>
              <div
                style={{
                  border: "1px solid #ccc",
                  borderRadius: 6,
                  padding: 12,
                  minHeight: 200,
                  maxHeight: 400,
                  overflowY: "auto",
                }}
              >
                {messages.length === 0 && <p style={{ color: "#94a3b8" }}>Noch keine Nachrichten.</p>}
                {messages.map((m, i) => (
                  <div key={i} style={{ marginBottom: 8 }}>
                    <strong style={{ color: m.role === "assistant" ? "#a78bfa" : "#cbd5e1" }}>
                      {m.role}:
                    </strong>{" "}
                    <span style={{ whiteSpace: "pre-wrap" }}>{m.content}</span>
                  </div>
                ))}
              </div>
              <form
                style={{ display: "flex", gap: "0.5rem", marginTop: "0.5rem" }}
                onSubmit={(e) => {
                  e.preventDefault();
                  send();
                }}
              >
                <input
                  style={{ flex: 1 }}
                  aria-label="Nachricht"
                  placeholder="Nachricht..."
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                />
                <button type="submit" disabled={busy}>
                  {busy ? "..." : "Senden"}
                </button>
              </form>
            </>
          ) : (
            <p>Session auswählen oder neue erstellen.</p>
          )}
        </div>
      </div>
    </section>
  );
}
