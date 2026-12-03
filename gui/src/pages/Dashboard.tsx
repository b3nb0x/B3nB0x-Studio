import { api } from "../api";
import { ErrorText, Loading, useLoad } from "../useLoad";

export default function Dashboard() {
  const h = useLoad(api.health);
  const m = useLoad(api.models);
  const health = h.data;
  const models: any[] = m.data?.models ?? [];

  return (
    <section>
      <h2>Dashboard</h2>
      <ErrorText error={h.error && `LLM Manager nicht erreichbar: ${h.error}`} />
      <Loading loading={h.loading || m.loading} />
      {health && (
        <p>
          Status: <strong>{health.status}</strong> — Service: {health.service}
        </p>
      )}
      <h3>Verfügbare Modelle ({models.length})</h3>
      <ErrorText error={m.error && `Modelle konnten nicht geladen werden: ${m.error}`} />
      <ul>
        {models.map((m, i) => (
          <li key={i}>
            <code>{m.id}</code> @ {m.backend}
          </li>
        ))}
      </ul>
      {models.length === 0 && !m.loading && !m.error && <p>Keine Modelle gefunden — Backends in config/b3nbox.toml konfigurieren.</p>}
    </section>
  );
}
