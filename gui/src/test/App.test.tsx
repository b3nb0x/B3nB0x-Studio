import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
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

  it("Server nicht erreichbar: Fehler mit Wiederholen statt Login", async () => {
    mockServer({ "GET /v1/auth/me": { status: 503 } });
    render(<App />);
    expect(await screen.findByRole("alert")).toHaveTextContent("HTTP 503");
    expect(screen.getByRole("button", { name: "Erneut versuchen" })).toBeInTheDocument();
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

  it("falscher Key: Meldung, kein Token", async () => {
    mockServer({
      "GET /v1/auth/me": { status: 401, body: { error: "nein" } },
      "POST /v1/auth/login": { status: 401, body: { error: "invalid" } },
    });
    render(<App />);
    await userEvent.type(await screen.findByLabelText("API-Key"), "falsch");
    await userEvent.click(screen.getByRole("button", { name: "Anmelden" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Ungültiger API-Key");
    expect(getToken()).toBeNull();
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
