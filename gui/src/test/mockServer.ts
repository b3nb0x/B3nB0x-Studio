import { vi } from "vitest";

/** Aufrufe ohne passenden Mock; setup.ts laesst den Test daran scheitern. */
export const unmatched: string[] = [];

export type Call = { url: string; method: string; headers: Record<string, string>; body: unknown };
type Reply = { status?: number; body?: unknown } | ((c: Call) => { status?: number; body?: unknown });

/**
 * Ersatz fuer fetch: Antworten pro "METHODE /pfad" (ohne Query), alle Aufrufe werden protokolliert.
 * Unbekannte Pfade antworten mit 404, damit vergessene Endpunkte im Test auffallen.
 */
export function mockServer(routes: Record<string, Reply>) {
  const calls: Call[] = [];
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = (init?.method ?? "GET").toUpperCase();
    const headers = { ...(init?.headers as Record<string, string> | undefined) };
    let body: unknown = undefined;
    if (typeof init?.body === "string") {
      try {
        body = JSON.parse(init.body);
      } catch {
        body = init.body;
      }
    }
    const call = { url, method, headers, body };
    calls.push(call);
    const key = `${method} ${url.split("?")[0]}`;
    const r = routes[key];
    if (r === undefined) unmatched.push(key);
    const reply = typeof r === "function" ? r(call) : r ?? { status: 404, body: { error: `kein Mock: ${key}` } };
    return new Response(reply.body === undefined ? "" : JSON.stringify(reply.body), {
      status: reply.status ?? 200,
      headers: { "Content-Type": "application/json" },
    });
  });
  vi.stubGlobal("fetch", fetchMock);
  return { calls, fetchMock };
}
