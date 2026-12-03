import { useEffect, useRef, useState } from "react";
import { api, errorText } from "../api";
import { ErrorText, Loading, useLoad } from "../useLoad";

export default function RateLimit() {
  const { data: status, error: loadError, loading, reload } = useLoad<{
    enabled: boolean;
    requests_per_minute: number;
    llm_requests_per_minute: number;
  }>(api.rateLimit, 10000);
  const formFilled = useRef(false);
  const [rpm, setRpm] = useState("150");
  const [llmRpm, setLlmRpm] = useState("30");
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  // Formular nur beim ersten Laden befuellen, damit Polling keine Eingaben ueberschreibt
  useEffect(() => {
    if (!status || formFilled.current) return;
    formFilled.current = true;
    setRpm(String(status.requests_per_minute));
    setLlmRpm(String(status.llm_requests_per_minute));
  }, [status]);

  const save = async () => {
    setError(null);
    setMessage(null);
    try {
      const r = await api.updateRateLimit(Number(rpm), Number(llmRpm));
      setRpm(String(r.requests_per_minute));
      setLlmRpm(String(r.llm_requests_per_minute));
      reload();
      setMessage(
        `Gespeichert: ${r.requests_per_minute} Requests/min, ${r.llm_requests_per_minute} LLM-Requests/min`
      );
    } catch (e) {
      setError(errorText(e));
    }
  };

  return (
    <section>
      <h2>Rate-Limiting</h2>
      <p>
        Token-Bucket pro Client. LLM-Endpunkte (Chat, Pipeline, Agent, Sessions) haben ein eigenes,
        niedrigeres Limit. Änderungen greifen sofort (nur Admin).
      </p>

      <ErrorText error={loadError} />
      <Loading loading={loading} />
      {status && (
        <div
          style={{
            background: status.enabled ? "#052e16" : "#422006",
            border: `1px solid ${status.enabled ? "#16a34a" : "#f59e0b"}`,
            borderRadius: 6,
            padding: 12,
            marginBottom: "1rem",
          }}
        >
          <strong>Guard-Status:</strong>{" "}
          {status.enabled ? (
            <span style={{ color: "green" }}>aktiv</span>
          ) : (
            <span style={{ color: "#fbbf24" }}>deaktiviert</span>
          )}{" "}
          — {status.requests_per_minute} Requests/min · {status.llm_requests_per_minute} LLM-Requests/min
        </div>
      )}

      <h3>Limits anpassen</h3>
      <div style={{ display: "flex", gap: "1rem", alignItems: "center" }}>
        <label>
          Requests/min:{" "}
          <input
            type="number"
            min={1}
            value={rpm}
            onChange={(e) => setRpm(e.target.value)}
            style={{ width: 100 }}
          />
        </label>
        <label>
          LLM-Requests/min:{" "}
          <input
            type="number"
            min={1}
            value={llmRpm}
            onChange={(e) => setLlmRpm(e.target.value)}
            style={{ width: 100 }}
          />
        </label>
        <button onClick={save}>Speichern</button>
      </div>
      {message && <p style={{ color: "green" }}>{message}</p>}
      <ErrorText error={error} />
    </section>
  );
}
