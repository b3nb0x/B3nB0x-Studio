import { useState } from "react";
import { api, errorText } from "../api";
import { ErrorText } from "../useLoad";

export default function Agent() {
  const [task, setTask] = useState("");
  const [route, setRoute] = useState("agent");
  // als String, damit ein leeres Feld nicht still zu 0 wird
  const [maxIterations, setMaxIterations] = useState("8");
  const [busy, setBusy] = useState(false);
  const [run, setRun] = useState<any>(null);
  const [error, setError] = useState<string | null>(null);

  const start = async () => {
    if (!task || busy) return;
    const n = Number(maxIterations);
    if (!Number.isInteger(n) || n < 1 || n > 32) {
      setError("Max. Iterationen: ganze Zahl von 1 bis 32");
      return;
    }
    setBusy(true);
    setError(null);
    setRun(null);
    try {
      setRun(await api.agentRun(task, route, n));
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <section>
      <h2>Agent</h2>
      <p>
        Der Agent löst Aufgaben selbstständig mit Tools (MCP) — Schritt für Schritt, mit Zwischenschritten und Tool-Aufrufen.
      </p>
      <form
        style={{ display: "flex", gap: "0.5rem" }}
        onSubmit={(e) => {
          e.preventDefault();
          start();
        }}
      >
        <input
          style={{ flex: 1 }}
          aria-label="Aufgabe"
          placeholder="Aufgabe (z.B. 'Lies die Projektdateien und fasse die Struktur zusammen')"
          value={task}
          onChange={(e) => setTask(e.target.value)}
        />
        <input aria-label="Route" placeholder="route" value={route} onChange={(e) => setRoute(e.target.value)} style={{ width: 100 }} />
        <input
          type="number"
          min={1}
          max={32}
          value={maxIterations}
          onChange={(e) => setMaxIterations(e.target.value)}
          style={{ width: 70 }}
          title="Max. Iterationen"
          aria-label="Max. Iterationen"
        />
        <button type="submit" disabled={busy}>
          {busy ? "Agent läuft..." : "Starten"}
        </button>
      </form>

      <ErrorText error={error} />

      {run && (
        <div>
          <h3>
            Status: <strong style={{ color: run.status === "completed" ? "green" : "orange" }}>{run.status}</strong>{" "}
            ({run.iterations_used} Iterationen)
          </h3>
          {run.answer && (
            <div style={{ background: "#052e16", border: "1px solid #16a34a", padding: 12, borderRadius: 6 }}>
              <strong>Antwort:</strong>
              <p style={{ whiteSpace: "pre-wrap", margin: "8px 0 0" }}>{run.answer}</p>
            </div>
          )}
          <h4>Schritte</h4>
          <ol>
            {run.steps.map((s: any, i: number) => (
              <li key={i}>
                {s.tool ? (
                  <>
                    <code>{s.tool}</code> → <span style={{ color: "#94a3b8" }}>{s.tool_result?.slice(0, 120)}</span>
                  </>
                ) : (
                  s.thought
                )}
              </li>
            ))}
          </ol>
        </div>
      )}
    </section>
  );
}
