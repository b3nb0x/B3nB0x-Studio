import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import Scripts from "../pages/Scripts";
import { mockServer } from "./mockServer";

const boese = '<img src=x onerror="window.__xss=1">';

function server(extra = {}) {
  return mockServer({
    "GET /v1/scripts": {
      body: { scripts: [{ name: "backup", command: "scripts/backup.sh", args: ["--fast"] }, { name: boese, command: boese }] },
    },
    "GET /v1/schedule": { body: { schedule: [{ name: "s1", script: "backup", every_seconds: 60, approval_required: true }] } },
    ...extra,
  });
}

/** Wartet, bis Skripte UND Schedules geladen sind (zwei getrennte Requests). */
async function geladen() {
  await screen.findByText("backup", { selector: "code" });
  await screen.findByText("(Freigabe erforderlich)");
}

const zeile = () => screen.getByText("backup", { selector: "code" }).closest("tr")!;

describe("Skripte", () => {
  it("Namen vom Server werden als Text gezeigt, nicht als HTML", async () => {
    server();
    const { container } = render(<Scripts admin={false} />);
    await geladen();
    expect(screen.getAllByText(boese).length).toBeGreaterThan(0);
    expect(container.querySelector("img")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it("Rolle user: keine Aktionen, die der Server ablehnt (Ausführen ist Admin-Sache)", async () => {
    server();
    render(<Scripts admin={false} />);
    await geladen();
    for (const name of ["Registrieren", "Ausführen", "Mit Freigabe", "Schedule", "Entfernen"]) {
      expect(screen.queryByRole("button", { name })).not.toBeInTheDocument();
    }
  });

  it("Admin sieht alle Aktionen", async () => {
    server();
    render(<Scripts admin />);
    await geladen();
    for (const name of ["Registrieren", "Ausführen", "Mit Freigabe", "Schedule", "Entfernen"]) {
      expect(screen.getAllByRole("button", { name }).length).toBeGreaterThan(0);
    }
  });

  it("Ausführen schickt approval=false, 'Mit Freigabe' approval=true", async () => {
    const { calls } = server({ "POST /v1/scripts/backup/run": { body: { status: "ok", exit_code: 0 } } });
    render(<Scripts admin />);
    await geladen();
    await userEvent.click(within(zeile()).getByRole("button", { name: "Ausführen" }));
    await userEvent.click(within(zeile()).getByRole("button", { name: "Mit Freigabe" }));
    const runs = calls.filter((c) => c.url === "/v1/scripts/backup/run").map((c) => c.body);
    expect(runs).toEqual([{ approval: false }, { approval: true }]);
  });

  it("Server verlangt Freigabe (200 awaiting-approval): deutlicher Hinweis statt Erfolg", async () => {
    server({ "POST /v1/scripts/backup/run": { body: { status: "awaiting-approval", script: "backup" } } });
    render(<Scripts admin />);
    await geladen();
    await userEvent.click(within(zeile()).getByRole("button", { name: "Ausführen" }));
    expect(await screen.findByRole("status")).toHaveTextContent("braucht eine Freigabe");
  });

  it("Sperre durch Guard/Permissions zeigt die Meldung des Servers", async () => {
    server({ "POST /v1/scripts/backup/run": { status: 403, body: { error: "Permission verweigert: scripts.run" } } });
    render(<Scripts admin />);
    await geladen();
    await userEvent.click(within(zeile()).getByRole("button", { name: "Ausführen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Permission verweigert: scripts.run");
  });

  it("Rollen-Sperre (403 ohne JSON) zeigt 'Admin-Rolle erforderlich'", async () => {
    server({ "POST /v1/scripts/backup/run": { status: 403 } });
    render(<Scripts admin />);
    await geladen();
    await userEvent.click(within(zeile()).getByRole("button", { name: "Ausführen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin-Rolle erforderlich");
  });

  it("Admin registriert ein Skript; mehrfache Leerzeichen ergeben keine leeren Argumente", async () => {
    const { calls } = server({ "POST /v1/scripts": { body: { ok: true } } });
    render(<Scripts admin />);
    await geladen();
    await userEvent.type(screen.getByLabelText("Name"), "sync");
    await userEvent.type(screen.getByLabelText("Befehl"), "scripts/sync.sh");
    await userEvent.type(screen.getByLabelText("Argumente"), "  -a   -v ");
    await userEvent.click(screen.getByRole("button", { name: "Registrieren" }));
    expect(calls.find((c) => c.method === "POST" && c.url === "/v1/scripts")?.body).toEqual({
      name: "sync",
      command: "scripts/sync.sh",
      args: ["-a", "-v"],
      description: "",
    });
  });

  it("geplante Ausführungen verlangen immer eine Freigabe", async () => {
    const { calls } = server({ "POST /v1/schedule": { body: { ok: true } } });
    render(<Scripts admin />);
    await geladen();
    await userEvent.click(within(zeile()).getByRole("button", { name: "Schedule" }));
    const body = calls.find((c) => c.url === "/v1/schedule" && c.method === "POST")?.body as Record<string, unknown>;
    expect(body).toMatchObject({ script: "backup", approval_required: true, every_seconds: 60 });
  });
});
