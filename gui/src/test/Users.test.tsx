import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import Users from "../pages/Users";
import { mockServer } from "./mockServer";

const KEY = "bxu-EINMALIG-1234";
const liste = (anna = false) => ({
  body: {
    users: [
      { name: "anna", role: anna ? "user" : "user", active: anna, has_key: anna, source: "pc" },
      { name: "eve/admin", role: "user", active: true, has_key: true, source: "lokal" },
    ],
  },
});

const zeile = (name: string) => screen.getByText(name, { selector: "code" }).parentElement!;

describe("Nutzer-Verwaltung", () => {
  it("Aktivieren als user bzw. admin schickt genau diese Rolle", async () => {
    const { calls } = mockServer({
      "GET /v1/users": liste(),
      "POST /v1/users": (c) => ({ body: { name: "anna", role: (c.body as { role: string }).role, key: KEY } }),
    });
    render(<Users />);
    await screen.findByText("anna", { selector: "code" });
    await userEvent.click(within(zeile("anna")).getByRole("button", { name: "Aktivieren (user)" }));
    await userEvent.click(await within(zeile("anna")).findByRole("button", { name: "Aktivieren (admin)" }));
    expect(calls.filter((c) => c.method === "POST").map((c) => c.body)).toEqual([
      { name: "anna", role: "user" },
      { name: "anna", role: "admin" },
    ]);
  });

  it("zeigt den Key genau nach dem Aktivieren, speichert ihn nirgends", async () => {
    const { calls } = mockServer({
      "GET /v1/users": liste(),
      "POST /v1/users": { body: { name: "anna", role: "user", key: KEY } },
    });
    render(<Users />);
    await screen.findByText("anna", { selector: "code" });
    expect(screen.queryByText(KEY)).not.toBeInTheDocument();
    await userEvent.click(within(zeile("anna")).getByRole("button", { name: "Aktivieren (user)" }));
    expect(await screen.findByText(KEY)).toBeInTheDocument();
    expect(screen.getByText(/Key für anna \(NUR JETZT sichtbar\)/)).toBeInTheDocument();
    expect(JSON.stringify({ ...localStorage })).not.toContain(KEY);
    expect(calls.some((c) => JSON.stringify(c).includes(KEY))).toBe(false); // nie zurueckgeschickt
  });

  it("Antwort ohne Key: Fehlermeldung statt 'undefined'", async () => {
    mockServer({ "GET /v1/users": liste(), "POST /v1/users": { body: { name: "anna", role: "user" } } });
    render(<Users />);
    await screen.findByText("anna", { selector: "code" });
    await userEvent.click(within(zeile("anna")).getByRole("button", { name: "Aktivieren (user)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("kein Key erhalten");
    expect(screen.queryByText("undefined")).not.toBeInTheDocument();
  });

  it("Serverfehler beim Aktivieren wird gemeldet, kein Key", async () => {
    mockServer({ "GET /v1/users": liste(), "POST /v1/users": { status: 409, body: { error: "Nutzer existiert nicht" } } });
    render(<Users />);
    await screen.findByText("anna", { selector: "code" });
    await userEvent.click(within(zeile("anna")).getByRole("button", { name: "Aktivieren (admin)" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Fehler: Nutzer existiert nicht");
    expect(screen.queryByText(/NUR JETZT/)).not.toBeInTheDocument();
  });

  it("Deaktivieren kodiert den Namen und blendet dessen Key aus", async () => {
    const { calls } = mockServer({
      "GET /v1/users": liste(),
      "POST /v1/users": { body: { name: "eve/admin", role: "user", key: KEY } },
      "DELETE /v1/users/eve%2Fadmin": { body: { ok: true } },
    });
    render(<Users />);
    await screen.findByText("eve/admin", { selector: "code" });
    // Key fuer eve/admin anzeigen lassen (Reaktivierung), dann deaktivieren
    await userEvent.click(within(zeile("anna")).getByRole("button", { name: "Aktivieren (user)" }));
    expect(await screen.findByText(KEY)).toBeInTheDocument();
    await userEvent.click(within(zeile("eve/admin")).getByRole("button", { name: "Deaktivieren" }));
    expect(calls.some((c) => c.method === "DELETE" && c.url === "/v1/users/eve%2Fadmin")).toBe(true);
    expect(screen.queryByText(KEY)).not.toBeInTheDocument();
  });

  it("Rollen-Sperre beim Laden: Admin-Rolle erforderlich", async () => {
    mockServer({ "GET /v1/users": { status: 403 } });
    render(<Users />);
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin-Rolle erforderlich");
  });
});
