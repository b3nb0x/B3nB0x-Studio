import { useState } from "react";
import { api } from "../api";
import { ErrorText, Loading, useAction, useLoad } from "../useLoad";

export default function Scripts({ admin }: { admin: boolean }) {
  const sc = useLoad(api.listScripts);
  const sched = useLoad(api.listSchedule);
  const scripts: any[] = sc.data?.scripts ?? [];
  const schedule: any[] = sched.data?.schedule ?? [];
  const action = useAction();
  const [name, setName] = useState("");
  const [command, setCommand] = useState("");
  const [args, setArgs] = useState("");
  const [interval, setIntervalSec] = useState(60);
  const [result, setResult] = useState<string | null>(null);
  const [waiting, setWaiting] = useState<string | null>(null);

  const load = () => {
    sc.reload();
    sched.reload();
  };

  const register = async () => {
    if (!name || !command) return;
    const r = await action.run(() =>
      api.registerScript({
        name,
        command,
        args: args.split(/\s+/).filter(Boolean),
        description: "",
      })
    );
    if (!r) return;
    setResult(JSON.stringify(r));
    setName("");
    setCommand("");
    setArgs("");
    load();
  };

  const run = async (scriptName: string, approval: boolean) => {
    setWaiting(null);
    const r = await action.run(() => api.runScript(scriptName, approval));
    if (!r) return;
    // Server verlangt eine Freigabe: deutlich zeigen, nicht nur im eingeklappten Ergebnis
    if (r.status === "awaiting-approval") setWaiting(scriptName);
    setResult(JSON.stringify(r, null, 2));
  };

  const addSchedule = async (scriptName: string) => {
    const r = await action.run(() =>
      api.addSchedule({
        name: `schedule-${scriptName}-${Date.now() % 10000}`,
        script: scriptName,
        args: [],
        every_seconds: interval,
        approval_required: true,
      })
    );
    if (r) setResult(JSON.stringify(r));
    load();
  };

  const removeSchedule = async (scheduleName: string) => {
    await action.run(() => api.removeSchedule(scheduleName));
    load();
  };

  return (
    <section>
      <h2>Skripte &amp; Scheduler</h2>
      <ErrorText error={sc.error} />
      <ErrorText error={sched.error} />
      <ErrorText error={action.error} />
      <Loading loading={sc.loading || sched.loading} />
      {waiting && (
        <p role="status" className="warning">
          „{waiting}“ wurde nicht ausgeführt: Das Skript braucht eine Freigabe. Mit „Mit Freigabe“
          bestätigen.
        </p>
      )}

      {admin && (
        <>
          <h3>Skript registrieren</h3>
          <div style={{ display: "flex", gap: "0.5rem" }}>
            <input aria-label="Name" placeholder="name" value={name} onChange={(e) => setName(e.target.value)} />
            <input aria-label="Befehl" placeholder="command (z.B. scripts/backup.sh)" value={command} onChange={(e) => setCommand(e.target.value)} />
            <input aria-label="Argumente" placeholder="args (leerzeichen-getrennt)" value={args} onChange={(e) => setArgs(e.target.value)} />
            <button onClick={register}>Registrieren</button>
          </div>
        </>
      )}

      <h3>Registrierte Skripte ({scripts.length})</h3>
      <table cellPadding={6} style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th align="left">Name</th>
            <th align="left">Command</th>
            <th align="left">Aktionen</th>
          </tr>
        </thead>
        <tbody>
          {scripts.map((s) => (
            <tr key={s.name}>
              <td>
                <code>{s.name}</code>
              </td>
              <td>
                {s.command} {s.args?.join(" ")}
              </td>
              <td>
                {/* Ausfuehren ist serverseitig Admin-Sache (ADMIN_WRITE_PATHS) */}
                {admin && (
                  <>
                    <button onClick={() => run(s.name, false)}>Ausführen</button>{" "}
                    <button onClick={() => run(s.name, true)}>Mit Freigabe</button>{" "}
                  </>
                )}
                {admin && (
                  <>
                    <label>
                      alle {interval}s planen:{" "}
                      <input
                        type="number"
                        min={5}
                        value={interval}
                        onChange={(e) => setIntervalSec(Number(e.target.value))}
                        style={{ width: 70 }}
                      />
                    </label>{" "}
                    <button onClick={() => addSchedule(s.name)}>Schedule</button>
                  </>
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>Schedules ({schedule.length})</h3>
      <ul>
        {schedule.map((s) => (
          <li key={s.name}>
            <strong>{s.script}</strong> alle {s.every_seconds}s
            {s.approval_required && <em> (Freigabe erforderlich)</em>}
            {s.next_run_in_seconds != null && <> — nächster Lauf in {s.next_run_in_seconds}s</>}{" "}
            {admin && <button onClick={() => removeSchedule(s.name)}>Entfernen</button>}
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
