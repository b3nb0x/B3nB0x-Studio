import { useState } from "react";
import { api } from "../api";
import { ErrorText, Loading, useAction, useLoad } from "../useLoad";

export default function Routing({ admin }: { admin: boolean }) {
  const { data, error, loading, reload } = useLoad(api.routing);
  const routing: Record<string, { backend: string; model: string }> = data?.routing ?? {};
  const action = useAction();
  const [key, setKey] = useState("");
  const [backend, setBackend] = useState("");
  const [model, setModel] = useState("");

  const save = async () => {
    if (!key || !backend || !model) return;
    if (!(await action.run(() => api.setRoute(key, backend, model)))) return;
    setKey("");
    setBackend("");
    setModel("");
    reload();
  };

  return (
    <section>
      <h2>Modell-Routing</h2>
      <p>Jeder Route (Task-Typ oder Pipeline-Phase) kann ein Backend + Modell zugewiesen werden.</p>
      <ErrorText error={error} />
      <Loading loading={loading} />
      <table cellPadding={6} style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th align="left">Route</th>
            <th align="left">Backend</th>
            <th align="left">Modell</th>
          </tr>
        </thead>
        <tbody>
          {Object.entries(routing).map(([k, v]) => (
            <tr key={k}>
              <td>
                <code>{k}</code>
              </td>
              <td>{v.backend}</td>
              <td>
                <code>{v.model}</code>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {admin && (
        <>
          <h3>Route setzen / ändern (Live-Switch)</h3>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <input aria-label="Route" placeholder="route (z.B. analyse)" value={key} onChange={(e) => setKey(e.target.value)} />
            <input aria-label="Backend" placeholder="backend (z.B. ollama)" value={backend} onChange={(e) => setBackend(e.target.value)} />
            <input aria-label="Modell" placeholder="modell" value={model} onChange={(e) => setModel(e.target.value)} />
            <button onClick={save}>Speichern</button>
          </div>
          <ErrorText error={action.error} />
        </>
      )}
    </section>
  );
}
