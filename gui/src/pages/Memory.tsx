import { useState } from "react";
import { api } from "../api";
import { ErrorText, Loading, useAction, useLoad } from "../useLoad";

export default function Memory() {
  const { data, error, loading, reload } = useLoad(() => api.recentMemory(15));
  const recent: any[] = data?.results ?? [];
  const action = useAction();
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<any[] | null>(null);
  const [kind, setKind] = useState("project");
  const [key, setKey] = useState("");
  const [content, setContent] = useState("");

  const search = async () => {
    if (!query) return;
    const r = await action.run(() => api.searchMemory(query));
    if (r) setResults(r.results ?? []);
  };

  const semanticSearch = async () => {
    if (!query) return;
    const r = await action.run(() => api.searchSemantic(query));
    if (r) setResults(r.results ?? []);
  };

  const add = async () => {
    if (!key || !content) return;
    if (!(await action.run(() => api.addMemory(kind, key, content)))) return;
    setKey("");
    setContent("");
    reload();
  };

  return (
    <section>
      <h2>Memory-Layer</h2>
      <p>Projektkontext und Task-Historie — die Pipeline injiziert relevante Einträge automatisch in die Analyse-Phase.</p>

      <h3>Suchen</h3>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <input style={{ flex: 1 }} aria-label="Suchbegriff" placeholder="Suchbegriff" value={query} onChange={(e) => setQuery(e.target.value)} />
        <button onClick={search}>Suchen</button>
        <button onClick={semanticSearch} title="Benötigt Route 'embeddings' (z.B. nomic-embed-text)">
          Semantisch
        </button>
      </div>
      <ErrorText error={action.error} />
      {results && (
        <ul>
          {results.length === 0 && <li>Keine Treffer</li>}
          {results.map((m) => (
            <li key={m.id}>
              <strong>[{m.kind}]</strong> {m.key}: {m.content.slice(0, 100)}
            </li>
          ))}
        </ul>
      )}

      <h3>Eintrag hinzufügen</h3>
      <div style={{ display: "flex", gap: "0.5rem" }}>
        <select aria-label="Art" value={kind} onChange={(e) => setKind(e.target.value)}>
          <option value="project">project</option>
          <option value="task">task</option>
          <option value="note">note</option>
        </select>
        <input aria-label="Schlüssel" placeholder="key" value={key} onChange={(e) => setKey(e.target.value)} />
        <input style={{ flex: 1 }} aria-label="Inhalt" placeholder="inhalt" value={content} onChange={(e) => setContent(e.target.value)} />
        <button onClick={add}>Hinzufügen</button>
      </div>

      <h3>Letzte Einträge</h3>
      <ErrorText error={error} />
      <Loading loading={loading} />
      <ul>
        {recent.map((m) => (
          <li key={m.id}>
            <strong>[{m.kind}]</strong> {m.key} <em>({m.created_at})</em>
          </li>
        ))}
      </ul>
    </section>
  );
}
