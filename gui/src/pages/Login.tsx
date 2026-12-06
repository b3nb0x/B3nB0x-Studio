import { useState } from "react";
import { api, ApiError, errorText, setToken } from "../api";
import { ErrorText } from "../useLoad";

export default function Login({ onLogin }: { onLogin: (me: { name: string; role: string }) => void }) {
  const [key, setKey] = useState("");
  const [error, setError] = useState<string | null>(null);

  const login = async () => {
    if (!key) return;
    setError(null);
    try {
      const r = await api.login(key);
      if (typeof r?.token !== "string" || !r.token) {
        setError("Ungültige Antwort vom Server, bitte erneut versuchen.");
        return;
      }
      setToken(r.token);
      onLogin({ name: r.name, role: r.role });
    } catch (e) {
      const status = e instanceof ApiError ? e.status : -1;
      if (status === 401) setError("Ungültiger API-Key");
      else if (status === 429) setError("Zu viele Versuche, bitte kurz warten");
      else if (status === 0) setError("Server nicht erreichbar.");
      else setError(errorText(e));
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
      <form
        style={{ display: "flex", gap: "0.5rem" }}
        onSubmit={(e) => {
          e.preventDefault();
          login();
        }}
      >
        <input
          style={{ flex: 1 }}
          type="password"
          aria-label="API-Key"
          placeholder="API-Key"
          autoFocus
          value={key}
          autoComplete="current-password"
          onChange={(e) => setKey(e.target.value)}
        />
        <button type="submit">Anmelden</button>
      </form>
      <ErrorText error={error} />
    </section>
  );
}
