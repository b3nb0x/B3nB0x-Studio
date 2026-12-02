import { useState } from "react";
import { api, setToken } from "../api";

export default function Login({ onLogin }: { onLogin: (me: { name: string; role: string }) => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  const login = async () => {
    if (!key) return;
    setError(null);
    try {
      const r = await api.login(key);
      setToken(r.token);
      onLogin({ name: r.name, role: r.role });
    } catch (e) {
      const msg = String(e);
      if (msg.includes("401")) setError("Ungültiger API-Key");
      else if (msg.includes("Failed to fetch")) setError("Server nicht erreichbar.");
      else setError(msg);
    }
  };

  return (
    <section style={{ maxWidth: 480 }}>
      <h2>
        <span className="brand-glow">B3nB0x</span> Studio — Login
      </h2>
      <p>
        Gib deinen API-Key ein (<code>bxk-…</code> vom Admin-Setup oder <code>bxu-…</code> aus der
        Nutzer-Verwaltung). Der Browser speichert nur das Session-Token, der Server nur den Hash.
      </p>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <input
          style={{ flex: 1 }}
          type="password"
          aria-label="API-Key"
          placeholder="API-Key"
          autoFocus
          value={key}
          onChange={(e) => setKey(e.target.value)}
          onKeyDown={(e) => e.key === "Enter" && login()}
        />
        <button onClick={login}>Anmelden</button>
      </div>
      {error && <p role="alert" style={{ color: "crimson" }}>{error}</p>}
    </section>
  );
}
