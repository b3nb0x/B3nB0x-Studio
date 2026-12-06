import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import App from "../App";
import { getToken, setToken } from "../api";
import { mockServer } from "./mockServer";

const leer = {
  "GET /health": { body: { status: "ok", backends: [] } },
  "GET /v1/models": { body: { models: [] } },
  "GET /v1/routing": { body: { routes: {} } },
};

describe("App", () => {
  it("ohne Session: Login-Seite", async () => {
    mockServer({ "GET /v1/auth/me": { status: 401, body: { error: "nicht angemeldet" } } });
    render(<App />);
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
  });

  it("403 auf /me fuehrt ebenfalls zum Login", async () => {
    mockServer({ "GET /v1/auth/me": { status: 403, body: { error: "gesperrt" } } });
    render(<App />);
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
  });

  it("Serverfehler: Fehler mit Wiederholen statt Login", async () => {
    mockServer({ "GET /v1/auth/me": { status: 503 } });
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 503");
    expect(screen.queryByLabelText("API-Key")).not.toBeInTheDocument();
  });

  it("Server nicht erreichbar, 'Erneut versuchen' laedt neu", async () => {
    let erreichbar = false;
    const fetchMock = vi.fn(async (url: RequestInfo | URL) => {
      if (!erreichbar) throw new TypeError("Failed to fetch");
      const status = String(url) === "/v1/auth/me" ? 401 : 404;
      return new Response(JSON.stringify({ error: "x" }), { status });
    });
    vi.stubGlobal("fetch", fetchMock);
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Server nicht erreichbar");
    erreichbar = true;
    await userEvent.click(screen.getByRole("button", { name: "Erneut versuchen" }));
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
  });

  it("Rolle user sieht keine Admin-Bereiche", async () => {
    setToken("t");
    mockServer({ ...leer, "GET /v1/auth/me": { body: { name: "eve", role: "user" } } });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Skripte" })).toBeInTheDocument();
    for (const label of ["Nutzer", "Audit", "Guard", "Rate-Limit", "Memory", "Express-Tasks"]) {
      expect(screen.queryByRole("button", { name: label })).not.toBeInTheDocument();
    }
  });

  it("Admin sieht alle Bereiche", async () => {
    setToken("t");
    mockServer({ ...leer, "GET /v1/auth/me": { body: { name: "b3n", role: "admin" } } });
    render(<App />);
    expect(await screen.findByRole("button", { name: "Nutzer" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Audit" })).toBeInTheDocument();
  });

  it("Login speichert das Token und zeigt die Oberflaeche", async () => {
    const { calls } = mockServer({
      ...leer,
      "GET /v1/auth/me": { status: 401, body: { error: "nein" } },
      "POST /v1/auth/login": { body: { token: "neu-1", name: "b3n", role: "admin" } },
    });
    render(<App />);
    await userEvent.type(await screen.findByLabelText("API-Key"), "bxk-geheim");
    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByText(/b3n · admin/)).toBeInTheDocument();
    expect(getToken()).toBe("neu-1");
    expect(calls.find((c) => c.url === "/v1/auth/login")?.body).toEqual({ key: "bxk-geheim" });
  });

  it.each([
    [401, { error: "invalid" }, "Ungültiger API-Key"],
    [429, { error: "slow down" }, "Zu viele Versuche"],
    [200, { name: "b3n", role: "admin" }, "Ungültige Antwort vom Server"], // Token fehlt
  ])("Login %i: Meldung, kein Token", async (status, body, text) => {
    mockServer({
      "GET /v1/auth/me": { status: 401, body: { error: "nein" } },
      "POST /v1/auth/login": { status, body },
    });
    render(<App />);
    await userEvent.type(await screen.findByLabelText("API-Key"), "x");
    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByRole("alert")).toHaveTextContent(text);
    expect(getToken()).toBeNull();
  });

  it("Login ohne Netz: 'Server nicht erreichbar.'", async () => {
    mockServer({ "GET /v1/auth/me": { status: 401, body: { error: "nein" } } });
    render(<App />);
    const feld = await screen.findByLabelText("API-Key");
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("Failed to fetch")));
    await userEvent.type(feld, "x");
    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Server nicht erreichbar.");
  });

  it("abgelaufene Session waehrend der Nutzung fuehrt zurueck zum Login", async () => {
    setToken("t");
    mockServer({
      "GET /v1/auth/me": { body: { name: "b3n", role: "admin" } },
      "GET /health": { status: 401, body: { error: "abgelaufen" } },
      "GET /v1/models": { status: 401, body: { error: "abgelaufen" } },
      "GET /v1/routing": { status: 401, body: { error: "abgelaufen" } },
    });
    render(<App />);
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
    await waitFor(() => expect(getToken()).toBeNull());
  });

  it("spaete /me-Antwort nach dem Abmelden meldet nicht wieder an", async () => {
    setToken("t");
    let antworte!: (r: Response) => void;
    vi.stubGlobal("fetch", vi.fn((url: RequestInfo | URL) => {
      if (String(url) === "/v1/auth/me") return new Promise<Response>((res) => (antworte = res));
      return Promise.resolve(new Response("{}", { status: 404 }));
    }));
    render(<App />);
    await screen.findByText("Lade…");
    act(() => {
      window.dispatchEvent(new Event("b3nbox-logout")); // z. B. 401 aus einem anderen Request
    });
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
    await act(async () => antworte(new Response(JSON.stringify({ name: "b3n", role: "admin" }), { status: 200 })));
    expect(screen.getByLabelText("API-Key")).toBeInTheDocument();
    expect(screen.queryByText(/b3n · admin/)).not.toBeInTheDocument();
  });

  it.each([
    ["Serverfehler", () => ({ status: 500, body: { error: "kaputt" } })],
    ["Netzwerkfehler", () => {
      throw new TypeError("Failed to fetch");
    }],
  ])("Abmelden bei %s loescht trotzdem das Token", async (_name, antwort) => {
    setToken("t");
    mockServer({
      ...leer,
      "GET /v1/auth/me": { body: { name: "b3n", role: "admin", auth_enabled: true } },
      "POST /v1/auth/logout": antwort as never,
    });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Abmelden" }));
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
    expect(getToken()).toBeNull();
  });

  it("Abmelden loescht das Token", async () => {
    setToken("t");
    mockServer({
      ...leer,
      "GET /v1/auth/me": { body: { name: "b3n", role: "admin", auth_enabled: true } },
      "POST /v1/auth/logout": { body: { ok: true } },
    });
    render(<App />);
    await userEvent.click(await screen.findByRole("button", { name: "Abmelden" }));
    expect(await screen.findByLabelText("API-Key")).toBeInTheDocument();
    expect(getToken()).toBeNull();
  });
});
