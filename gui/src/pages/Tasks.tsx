import { useState } from "react";
import { api } from "../api";
import { ErrorText, Loading, useAction, useLoad } from "../useLoad";

const PRESETS = [
  { name: "Reboot-Scheduler", prompt: "Bestätige den geplanten Reboot (Wartungsfenster prüfen).", route: "scheduler" },
  { name: "System-Check", prompt: "Prüfe Systemstatus: Speicher, Disk, kritische Services.", route: "default" },
  { name: "Log-Analyse", prompt: "Analysiere die letzten Fehler-Logs und fasse zusammen.", route: "analyse" },
];

export default function Tasks() {
  const { data, error, loading, reload } = useLoad(api.listTasks);
  const tasks: any[] = data?.tasks ?? [];
  const action = useAction();
  const [result, setResult] = useState<string | null>(null);

  const addPreset = async (p: { name: string; prompt: string; route: string }) => {
    await action.run(() => api.createTask({ name: p.name, prompt: p.prompt, route: p.route }));
    reload();
  };

  const run = async (id: string) => {
    const r = await action.run(() => api.runTask(id));
    if (r) setResult(JSON.stringify(r, null, 2));
  };

  return (
    <section>
      <h2>Express-Tasks</h2>
      <ErrorText error={error} />
      <ErrorText error={action.error} />
      <Loading loading={loading} />
      <h3>Standard-Presets</h3>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        {PRESETS.map((p) => (
          <button key={p.name} onClick={() => addPreset(p)}>
            + {p.name}
          </button>
        ))}
      </div>
      <h3>Registrierte Tasks ({tasks.length})</h3>
      <ul>
        {tasks.map((t, i) => (
          <li key={i}>
            <strong>{t.name}</strong> (Route: {t.route}){" "}
            <button onClick={() => run(t.id)}>Ausführen</button>
          </li>
        ))}
      </ul>
      {result && (
        <details>
          <summary>Letztes Ergebnis</summary>
          <pre style={{ whiteSpace: "pre-wrap", background: "#0f172a", padding: 8 }}>{result}</pre>
        </details>
      )}
    </section>
  );
}
