import { useState } from "react";
import { api } from "../api";
import { ErrorText, Loading, useAction, useLoad } from "../useLoad";

const PHASES = ["analyse", "plan", "implement", "control"];

export default function Pipeline({ admin }: { admin: boolean }) {
  const { data, error, loading, reload } = useLoad(api.listRuns);
  const runs: any[] = data?.runs ?? [];
  const action = useAction();
  const [switched, setSwitched] = useState<string | null>(null);
  const [task, setTask] = useState("");
  const [run, setRun] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  const [phase, setPhase] = useState("analyse");
  const [backend, setBackend] = useState("");
  const [model, setModel] = useState("");

  const start = async () => {
    if (!task) return;
    setBusy(true);
    const result = await action.run(() => api.startRun(task));
    if (result) setRun(result);
    setBusy(false);
    reload();
  };

  const switchModel = async () => {
    if (!backend || !model) return;
    setSwitched(null);
    if (await action.run(() => api.switchPhase(phase, backend, model))) {
      setSwitched(`Phase ${phase} → ${backend} / ${model}`);
    }
  };

  return (
    <section>
      <h2>REA/ECC Pipeline</h2>
      <p>
        Softwareentwicklung in Phasen: <strong>Analyse → Plan → Implementieren → Kontrolle</strong>. Jede Phase kann
        live auf ein anderes lokales Modell geschaltet werden.
      </p>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <input
          style={{ flex: 1 }}
          aria-label="Aufgabe"
          placeholder="Aufgabe beschreiben (z.B. 'CLI-Tool für Log-Analyse in Rust')"
          value={task}
          onChange={(e) => setTask(e.target.value)}
        />
        <button onClick={start} disabled={busy}>
          {busy ? "Läuft..." : "Pipeline starten"}
        </button>
      </div>

      <ErrorText error={action.error} />

      {admin && (
        <>
          <h3>Phase live umschalten</h3>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <select aria-label="Phase" value={phase} onChange={(e) => setPhase(e.target.value)}>
              {PHASES.map((p) => (
                <option key={p}>{p}</option>
              ))}
            </select>
            <input aria-label="Backend" placeholder="backend" value={backend} onChange={(e) => setBackend(e.target.value)} />
            <input aria-label="Modell" placeholder="modell" value={model} onChange={(e) => setModel(e.target.value)} />
            <button onClick={switchModel}>Umschalten</button>
          </div>
          {switched && <p style={{ color: "green" }}>Umgeschaltet: {switched}</p>}
        </>
      )}

      {run && (
        <div>
          <h3>Letzter Run: {run.id.slice(0, 8)} ({run.status})</h3>
          {run.error && <p style={{ color: "crimson" }}>{run.error}</p>}
          {run.results?.map((r: any, i: number) => (
            <details key={i} style={{ marginBottom: 8 }}>
              <summary>
                <strong>{r.phase}</strong> — {r.backend} / {r.model} ({r.duration_ms} ms)
              </summary>
              <pre style={{ whiteSpace: "pre-wrap", background: "#0f172a", padding: 8 }}>{r.output}</pre>
            </details>
          ))}
        </div>
      )}

      <h3>Runs ({runs.length})</h3>
      <ErrorText error={error} />
      <Loading loading={loading} />
      <ul>
        {runs.map((r) => (
          <li key={r.id}>
            <code>{r.id.slice(0, 8)}</code> — {r.status} — {r.task.slice(0, 60)}
          </li>
        ))}
      </ul>
    </section>
  );
}
