const BASE = "";

export function getToken(): string | null {
  return localStorage.getItem("b3nbox_token");
}

export function setToken(token: string) {
  localStorage.setItem("b3nbox_token", token);
}

export function clearToken() {
  localStorage.removeItem("b3nbox_token");
}

export class ApiError extends Error {
  // 0 = Netzwerkfehler/Timeout (keine HTTP-Antwort)
  constructor(message: string, public status: number) {
    super(message);
    this.name = "ApiError";
  }
}

const seg = encodeURIComponent;

async function req(path: string, init?: RequestInit): Promise<any> {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  const token = getToken();
  if (token) headers["Authorization"] = `Bearer ${token}`;
  let resp: Response;
  try {
    resp = await fetch(`${BASE}${path}`, {
      headers,
      ...init,
      signal: AbortSignal.timeout(30000),
    });
  } catch {
    throw new ApiError("Server nicht erreichbar", 0);
  }
  if (resp.status === 401 && token) {
    // Session abgelaufen oder Server neu gestartet: zurueck zum Login
    clearToken();
    window.dispatchEvent(new Event("b3nbox-logout"));
  }
  // Nur das error-Feld des Servers weitergeben, nie den rohen Body
  const data = await resp.json().catch(() => null);
  const serverError = data && typeof data === "object" && typeof data.error === "string" ? data.error : null;
  if (!resp.ok) throw new ApiError(serverError ?? `HTTP ${resp.status}`, resp.status);
  // Server liefert manche Fehler als 200 mit {"error": ...}
  if (serverError) throw new ApiError(serverError, resp.status);
  if (data === null) throw new ApiError("Ungültige Server-Antwort", resp.status);
  return data;
}

/** Benutzerfreundliche Fehlermeldung fuer die Anzeige. */
export function errorText(e: unknown): string {
  if (e instanceof ApiError) {
    // 403 ohne eigene Meldung (Rollen-Sperre, Klartext-Antwort): Admin-Rolle fehlt.
    // Eigene Meldungen des Servers (Guard, Permissions) unveraendert zeigen.
    if (e.status === 403) return e.message.startsWith("HTTP ") ? "Admin-Rolle erforderlich" : e.message;
    if (e.status === 429) return "Zu viele Anfragen, bitte kurz warten";
    return e.message;
  }
  return e instanceof Error ? e.message : String(e);
}

export const api = {
  health: () => req("/health"),
  models: () => req("/v1/models"),
  routing: () => req("/v1/routing"),
  setRoute: (key: string, backend: string, model: string) =>
    req(`/v1/routing/${seg(key)}`, { method: "PUT", body: JSON.stringify({ backend, model }) }),
  chat: (route: string, messages: { role: string; content: string }[]) =>
    req("/v1/chat", { method: "POST", body: JSON.stringify({ route, messages }) }),
  startRun: (task: string) =>
    req("/v1/pipeline/runs", { method: "POST", body: JSON.stringify({ task }) }),
  listRuns: () => req("/v1/pipeline/runs"),
  switchPhase: (phase: string, backend: string, model: string) =>
    req("/v1/pipeline/switch", { method: "POST", body: JSON.stringify({ phase, backend, model }) }),
  listTasks: () => req("/v1/tasks"),
  createTask: (task: Record<string, unknown>) =>
    req("/v1/tasks", { method: "POST", body: JSON.stringify(task) }),
  runTask: (id: string) => req(`/v1/tasks/${seg(id)}/run`, { method: "POST", body: "{}" }),
  searchMemory: (q: string) => req(`/v1/memory?q=${encodeURIComponent(q)}`),
  recentMemory: (limit = 10) => req(`/v1/memory/recent?limit=${limit}`),
  addMemory: (kind: string, key: string, content: string) =>
    req("/v1/memory", { method: "POST", body: JSON.stringify({ kind, key, content }) }),
  permissions: () => req("/v1/permissions"),
  addPermission: (rule: { effect: string; action: string; scope?: string }) =>
    req("/v1/permissions", { method: "POST", body: JSON.stringify(rule) }),
  checkPermission: (action: string, scope?: string) =>
    req("/v1/permissions/check", { method: "POST", body: JSON.stringify({ action, scope }) }),
  mcpTools: () => req("/v1/mcp/tools"),
  mcpCall: (server: string, tool: string, args: unknown) =>
    req("/v1/mcp/call", { method: "POST", body: JSON.stringify({ server, tool, arguments: args }) }),
  mcpServers: () => req("/v1/mcp/servers"),
  mcpAddServer: (name: string, command: string, args: string[]) =>
    req("/v1/mcp/servers", { method: "POST", body: JSON.stringify({ name, command, args }) }),
  mcpRemoveServer: (name: string) =>
    req(`/v1/mcp/servers/${encodeURIComponent(name)}`, { method: "DELETE" }),
  mcpCatalog: () => req("/v1/mcp/catalog"),
  agentRun: (task: string, route: string, maxIterations: number) =>
    req("/v1/agent/run", {
      method: "POST",
      body: JSON.stringify({ task, route, max_iterations: maxIterations }),
    }),
  listScripts: () => req("/v1/scripts"),
  registerScript: (spec: { name: string; command: string; args: string[]; description: string }) =>
    req("/v1/scripts", { method: "POST", body: JSON.stringify(spec) }),
  runScript: (name: string, approval: boolean) =>
    req(`/v1/scripts/${seg(name)}/run`, { method: "POST", body: JSON.stringify({ approval }) }),
  listSchedule: () => req("/v1/schedule"),
  addSchedule: (entry: { name: string; script: string; args: string[]; every_seconds: number; approval_required: boolean }) =>
    req("/v1/schedule", { method: "POST", body: JSON.stringify(entry) }),
  removeSchedule: (name: string) =>
    req(`/v1/schedule?name=${encodeURIComponent(name)}`, { method: "DELETE" }),
  searchSemantic: (q: string) =>
    req(`/v1/memory/search-semantic?q=${encodeURIComponent(q)}`, { method: "POST" }),
  listSessions: () => req("/v1/sessions"),
  createSession: (name: string) =>
    req("/v1/sessions", { method: "POST", body: JSON.stringify({ name }) }),
  getSession: (id: string) => req(`/v1/sessions/${seg(id)}`),
  deleteSession: (id: string) => req(`/v1/sessions/${seg(id)}`, { method: "DELETE" }),
  sessionChat: (id: string, message: string) =>
    req(`/v1/sessions/${seg(id)}/chat`, { method: "POST", body: JSON.stringify({ message }) }),
  recentAudit: (limit: number) => req(`/v1/audit?limit=${limit}`),
  guardBlocked: () => req("/v1/guard/blocked"),
  rateLimit: () => req("/v1/rate-limit"),
  updateRateLimit: (requestsPerMinute: number, llmRequestsPerMinute: number) =>
    req("/v1/rate-limit", {
      method: "POST",
      body: JSON.stringify({
        requests_per_minute: requestsPerMinute,
        llm_requests_per_minute: llmRequestsPerMinute,
      }),
    }),
  login: (key: string) =>
    req("/v1/auth/login", { method: "POST", body: JSON.stringify({ key }) }),
  // Token sofort lokal loeschen, Server-Session danach mit dem alten Token beenden
  logout: () => {
    const token = getToken();
    clearToken();
    return req("/v1/auth/logout", {
      method: "POST",
      body: "{}",
      headers: { "Content-Type": "application/json", ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    });
  },
  me: () => req("/v1/auth/me"),
  users: () => req("/v1/users"),
  activateUser: (name: string, role: string) =>
    req("/v1/users", { method: "POST", body: JSON.stringify({ name, role }) }),
  deactivateUser: (name: string) =>
    req(`/v1/users/${encodeURIComponent(name)}`, { method: "DELETE" }),
};
