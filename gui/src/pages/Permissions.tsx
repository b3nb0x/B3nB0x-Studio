import { useState } from "react";
import { api } from "../api";
import { ErrorText, Loading, useAction, useLoad } from "../useLoad";

export default function Permissions({ admin }: { admin: boolean }) {
  const { data, error, loading, reload } = useLoad(api.permissions);
  const mode: string = data?.mode ?? "";
  const rules: any[] = data?.rules ?? [];
  const action = useAction();
  const [effect, setEffect] = useState("deny");
  const [act, setAct] = useState("script");
  const [scope, setScope] = useState("");
  const [checkResult, setCheckResult] = useState<string | null>(null);

  const add = async () => {
    if (!(await action.run(() => api.addPermission({ effect, action: act, scope: scope || undefined })))) return;
    setScope("");
    reload();
  };

  const check = async () => {
    const r = await action.run(() => api.checkPermission(act, scope || undefined));
    if (r) setCheckResult(JSON.stringify(r, null, 2));
  };

  return (
    <section>
      <h2>Permission-System</h2>
      <p>
        Modus: <strong>{mode}</strong> — letzte passende Regel gewinnt. Aktionen: <code>chat</code>, <code>pipeline</code>,{" "}
        <code>task</code>, <code>script</code>, <code>mcp_tool</code>. Wildcard: <code>*</code>.
      </p>

      <ErrorText error={error} />
      <Loading loading={loading} />
      <h3>Regeln ({rules.length})</h3>
      <table cellPadding={6} style={{ borderCollapse: "collapse" }}>
        <thead>
          <tr>
            <th align="left">Effekt</th>
            <th align="left">Aktion</th>
            <th align="left">Scope</th>
          </tr>
        </thead>
        <tbody>
          {rules.map((r, i) => (
            <tr key={i}>
              <td style={{ color: r.effect === "deny" ? "crimson" : "green" }}>{r.effect}</td>
              <td>
                <code>{r.action}</code>
              </td>
              <td>{r.scope ?? "—"}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <h3>{admin ? "Regel hinzufügen / prüfen" : "Aktion prüfen"}</h3>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        {admin && (
          <select aria-label="Effekt" value={effect} onChange={(e) => setEffect(e.target.value)}>
            <option value="allow">allow</option>
            <option value="deny">deny</option>
          </select>
        )}
        <input aria-label="Aktion" placeholder="action" value={act} onChange={(e) => setAct(e.target.value)} />
        <input aria-label="Scope" placeholder="scope (optional)" value={scope} onChange={(e) => setScope(e.target.value)} />
        {admin && <button onClick={add}>Regel speichern</button>}
        <button onClick={check}>Aktion prüfen</button>
      </div>
      <ErrorText error={action.error} />
      {checkResult && (
        <pre style={{ background: "#0f172a", padding: 8 }}>{checkResult}</pre>
      )}
    </section>
  );
}
