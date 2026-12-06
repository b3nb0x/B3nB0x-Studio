import { describe, expect, it, vi } from "vitest";
import { api, ApiError, errorText, getToken, setToken } from "../api";
import { mockServer } from "./mockServer";

describe("api", () => {
  it("schickt das Token als Bearer-Header", async () => {
    setToken("tok-1");
    const { calls } = mockServer({ "GET /v1/auth/me": { body: { name: "b3n", role: "admin" } } });
    await api.me();
    expect(calls[0].headers.Authorization).toBe("Bearer tok-1");
  });

  it("ohne Token kein Authorization-Header", async () => {
    const { calls } = mockServer({ "GET /health": { body: { status: "ok" } } });
    await api.health();
    expect(calls[0].headers.Authorization).toBeUndefined();
  });

  it("401 mit Token: Token weg und Logout-Ereignis", async () => {
    setToken("alt");
    mockServer({ "GET /v1/routing": { status: 401, body: { error: "abgelaufen" } } });
    const onLogout = vi.fn();
    window.addEventListener("b3nbox-logout", onLogout);
    await expect(api.routing()).rejects.toMatchObject({ status: 401, message: "abgelaufen" });
    window.removeEventListener("b3nbox-logout", onLogout);
    expect(getToken()).toBeNull();
    expect(onLogout).toHaveBeenCalledOnce();
  });

  it("gibt nur das error-Feld weiter, nie den rohen Body", async () => {
    mockServer({ "GET /v1/models": { status: 500, body: { error: "kaputt", detail: "geheimer Stacktrace" } } });
    const e = await api.models().catch((x) => x);
    expect(e).toBeInstanceOf(ApiError);
    expect(e.message).toBe("kaputt");
    expect(e.message).not.toContain("Stacktrace");
  });

  it("Fehler ohne error-Feld: nur HTTP-Status", async () => {
    mockServer({ "GET /v1/models": { status: 502, body: { detail: "upstream body" } } });
    await expect(api.models()).rejects.toMatchObject({ message: "HTTP 502", status: 502 });
  });

  it("200 mit error-Feld gilt als Fehler", async () => {
    mockServer({ "POST /v1/chat": { status: 200, body: { error: "Backend down" } } });
    await expect(api.chat("default", [])).rejects.toMatchObject({ message: "Backend down", status: 200 });
  });

  it("leere/ungueltige Antwort ist ein Fehler", async () => {
    mockServer({ "GET /health": { status: 200 } });
    await expect(api.health()).rejects.toMatchObject({ message: "Ungültige Server-Antwort" });
  });

  it("Netzwerkfehler wird zu Status 0", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await expect(api.health()).rejects.toMatchObject({ status: 0, message: "Server nicht erreichbar" });
  });

  it("Pfadsegmente werden kodiert (kein Ausbruch aus dem Pfad)", async () => {
    const { calls } = mockServer({
      "PUT /v1/routing/a%2F..%2Fusers": { body: { ok: true } },
      "POST /v1/scripts/x%3Fapproval%3Dtrue/run": { body: { ok: true } },
      "DELETE /v1/users/eve%2Fadmin": { body: { ok: true } },
    });
    await api.setRoute("a/../users", "ollama", "m");
    await api.runScript("x?approval=true", false);
    await api.deactivateUser("eve/admin");
    expect(calls.map((c) => c.url)).toEqual([
      "/v1/routing/a%2F..%2Fusers",
      "/v1/scripts/x%3Fapproval%3Dtrue/run",
      "/v1/users/eve%2Fadmin",
    ]);
    expect(calls[1].body).toEqual({ approval: false });
  });

  it("Logout loescht das Token sofort und meldet die alte Session ab", async () => {
    setToken("sitzung-9");
    const { calls } = mockServer({
      "POST /v1/auth/logout": () => {
        expect(getToken()).toBeNull(); // schon vor der Server-Antwort weg
        return { body: { ok: true } };
      },
    });
    await api.logout();
    expect(calls[0].headers.Authorization).toBe("Bearer sitzung-9");
  });

  it("errorText: verstaendliche Texte fuer 403 und 429", () => {
    expect(errorText(new ApiError("HTTP 403", 403))).toBe("Admin-Rolle erforderlich");
    expect(errorText(new ApiError("Guard: Injection erkannt", 403))).toBe("Guard: Injection erkannt");
    expect(errorText(new ApiError("x", 429))).toBe("Zu viele Anfragen, bitte kurz warten");
    expect(errorText(new Error("roh"))).toBe("roh");
    expect(errorText("text")).toBe("text");
  });
});
