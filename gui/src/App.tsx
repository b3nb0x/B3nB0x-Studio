import { useEffect, useState } from "react";
import { api, clearToken } from "./api";
import Dashboard from "./pages/Dashboard";
import Routing from "./pages/Routing";
import Pipeline from "./pages/Pipeline";
import Tasks from "./pages/Tasks";
import Memory from "./pages/Memory";
import Permissions from "./pages/Permissions";
import Mcp from "./pages/Mcp";
import Agent from "./pages/Agent";
import Scripts from "./pages/Scripts";
import Sessions from "./pages/Sessions";
import Audit from "./pages/Audit";
import Guard from "./pages/Guard";
import Login from "./pages/Login";
import RateLimit from "./pages/RateLimit";
import Users from "./pages/Users";

type Page =
  | "dashboard"
  | "routing"
  | "pipeline"
  | "tasks"
  | "memory"
  | "permissions"
  | "mcp"
  | "agent"
  | "scripts"
  | "sessions"
  | "audit"
  | "guard"
  | "ratelimit"
  | "users";

const nav: { key: Page; label: string; hint: string }[] = [
  { key: "dashboard", label: "Dashboard", hint: "Übersicht: Backends, Modelle, Status" },
  { key: "routing", label: "Modell-Routing", hint: "Route-Key → Backend + Modell, live umschaltbar" },
  { key: "pipeline", label: "REA/ECC Pipeline", hint: "Analyse → Plan → Implementieren → Kontrolle, pro Phase eigenes Modell" },
  { key: "tasks", label: "Express-Tasks", hint: "Einmal-Aufgaben an ein Modell" },
  { key: "memory", label: "Memory", hint: "Projektwissen dauerhaft speichern und durchsuchen" },
  { key: "permissions", label: "Permissions", hint: "Erlauben/Verbieten pro Aktion" },
  { key: "mcp", label: "MCP-Tools", hint: "Externe MCP-Server verbinden und Tools aufrufen" },
  { key: "agent", label: "Agent", hint: "Autonomer Loop mit Tool-Nutzung" },
  { key: "scripts", label: "Skripte", hint: "Eigene Skripte registrieren und ausführen" },
  { key: "sessions", label: "Sessions", hint: "Gespräche mit Verlauf" },
  { key: "audit", label: "Audit", hint: "Protokoll aller LLM-Interaktionen" },
  { key: "guard", label: "Guard", hint: "Injection-Schutz-Protokoll" },
  { key: "ratelimit", label: "Rate-Limit", hint: "Limits ansehen und anpassen (Admin)" },
  { key: "users", label: "Nutzer", hint: "PC-Benutzer aktivieren, Rollen setzen, API-Key erzeugen (Admin)" },
];

const HINTS: Partial<Record<Page, string>> = {
  dashboard: "Startpunkt: Backends, Modelle und Systemstatus auf einen Blick.",
  routing: "Jeder Route-Key zeigt auf ein Backend + Modell. Umschalten wirkt sofort, ohne Neustart.",
  pipeline: "Vier Phasen, vier Modelle: Analyse, Plan, Implementieren, Kontrolle — jede Phase live umschaltbar.",
  mcp: "Server aus der Grundauswahl per Klick hinzufügen — keine TOML-Datei nötig.",
  sessions: "Gespräche bleiben mit Verlauf gespeichert. Token nach dem Login wird lokal gespeichert.",
  ratelimit: "Admin darf Limits zur Laufzeit ändern; LLM-Endpunkte haben ein eigenes, niedrigeres Limit.",
};

type Me = { name: string; role: string; auth_enabled?: boolean };
const ADMIN_ONLY: Page[] = ["users"];

export default function App() {
  const [page, setPage] = useState<Page>("dashboard");
  // undefined = wird noch geprueft, null = nicht angemeldet
  const [me, setMe] = useState<Me | null | undefined>(undefined);

  useEffect(() => {
    api.me().then(setMe).catch(() => setMe(null));
    const onLogout = () => setMe(null);
    window.addEventListener("b3nbox-logout", onLogout);
    return () => window.removeEventListener("b3nbox-logout", onLogout);
  }, []);

  const logout = async () => {
    await api.logout().catch(() => {});
    clearToken();
    setMe(null);
  };

  if (me === undefined) return null;
  if (me === null) {
    return (
      <div className="app-shell">
        <main className="content">
          <Login onLogin={setMe} />
        </main>
      </div>
    );
  }
  const visibleNav = nav.filter((n) => me.role === "admin" || !ADMIN_ONLY.includes(n.key));

  return (
    <div className="app-shell">
      <aside className="sidebar">
        <div className="brand">
          <span className="brand-glow">B3nB0x</span> Studio
          <div className="brand-sub">LLM Manager</div>
        </div>
        <div className="brand-sub">
          {me.name} · {me.role}
          {me.auth_enabled !== false && (
            <button className="nav-item" onClick={logout}>Abmelden</button>
          )}
        </div>
        <nav className="sidebar-nav">
          {visibleNav.map((n) => (
            <button
              key={n.key}
              onClick={() => setPage(n.key)}
              title={n.hint}
              className={page === n.key ? "nav-item active" : "nav-item"}
            >
              {n.label}
            </button>
          ))}
        </nav>
      </aside>
      <main className="content">
        {page === "dashboard" && <Dashboard />}
        {page === "routing" && <Routing />}
        {page === "pipeline" && <Pipeline />}
        {page === "tasks" && <Tasks />}
        {page === "memory" && <Memory />}
        {page === "permissions" && <Permissions />}
        {page === "mcp" && <Mcp />}
        {page === "agent" && <Agent />}
        {page === "scripts" && <Scripts />}
        {page === "sessions" && <Sessions />}
        {page === "audit" && <Audit />}
        {page === "guard" && <Guard />}
        {page === "ratelimit" && <RateLimit />}
        {page === "users" && me.role === "admin" && <Users />}
      </main>
      <aside className="hint-panel">
        <h3>Kurzhilfe</h3>
        <p>{HINTS[page] ?? "Wähle links einen Bereich."}</p>
        <p className="hint-foot">
          Bei Fragen hilft der Dashboard-Status: Zeigt, ob Backends und Modelle erreichbar sind.
        </p>
      </aside>
    </div>
  );
}
