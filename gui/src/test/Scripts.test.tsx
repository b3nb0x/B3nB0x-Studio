import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import Scripts from "../pages/Scripts";
import { mockServer } from "./mockServer";

const boese = '<img src=x onerror="window.__xss=1">';

function server(extra = {}) {
  return mockServer({
    "GET /v1/scripts": { body: { scripts: [{ name: "backup", command: "scripts/backup.sh", args: ["--fast"] }, { name: boese, command: boese }] } },
    "GET /v1/schedule": { body: { schedule: [{ name: "s1", script: "backup", every_seconds: 60, approval_required: true }] } },
    ...extra,
  });
}

describe("Skripte", () => {
  it("Namen vom Server werden als Text gezeigt, nicht als HTML", async () => {
    server();
    const { container } = render(<Scripts admin={false} />);
    expect(await screen.findAllByText(boese)).not.toHaveLength(0);
    expect(container.querySelector("img")).toBeNull();
    expect((window as unknown as { __xss?: number }).__xss).toBeUndefined();
  });

  it("Rolle user: nur Ausfuehren, kein Registrieren/Planen/Entfernen", async () => {
    server();
    render(<Scripts admin={false} />);
    await screen.findByText("backup", { selector: "code" });
    expect(screen.queryByRole("button", { name: "Registrieren" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Schedule" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Entfernen" })).not.toBeInTheDocument();
  });

  it("Ausfuehren schickt approval=false, 'Mit Freigabe' approval=true", async () => {
    const { calls } = server({ "POST /v1/scripts/backup/run": { body: { exit_code: 0 } } });
    render(<Scripts admin={false} />);
    const zeile = (await screen.findByText("backup", { selector: "code" })).closest("tr")!;
    await userEvent.click(within(zeile).getByRole("button", { name: "Ausführen" }));
    await userEvent.click(within(zeile).getByRole("button", { name: "Mit Freigabe" }));
    const runs = calls.filter((c) => c.url === "/v1/scripts/backup/run").map((c) => c.body);
    expect(runs).toEqual([{ approval: false }, { approval: true }]);
  });

  it("Server-Fehler beim Ausfuehren wird angezeigt", async () => {
    server({ "POST /v1/scripts/backup/run": { status: 403, body: { error: "Freigabe noetig" } } });
    render(<Scripts admin={false} />);
    const zeile = (await screen.findByText("backup", { selector: "code" })).closest("tr")!;
    await userEvent.click(within(zeile).getByRole("button", { name: "Ausführen" }));
    expect(await screen.findByRole("alert")).toHaveTextContent("Admin-Rolle erforderlich");
  });

  it("Admin registriert ein Skript mit getrennten Argumenten", async () => {
    const { calls } = server({ "POST /v1/scripts": { body: { ok: true } } });
    render(<Scripts admin />);
    await userEvent.type(await screen.findByLabelText("Name"), "sync");
    await userEvent.type(screen.getByLabelText("Befehl"), "scripts/sync.sh");
    await userEvent.type(screen.getByLabelText("Argumente"), "-a -v");
    await userEvent.click(screen.getByRole("button", { name: "Registrieren" }));
    expect(calls.find((c) => c.method === "POST" && c.url === "/v1/scripts")?.body).toEqual({
      name: "sync",
      command: "scripts/sync.sh",
      args: ["-a", "-v"],
      description: "",
    });
  });

  it("geplante Ausfuehrungen verlangen immer eine Freigabe", async () => {
    const { calls } = server({ "POST /v1/schedule": { body: { ok: true } } });
    render(<Scripts admin />);
    const zeile = (await screen.findByText("backup", { selector: "code" })).closest("tr")!;
    await userEvent.click(within(zeile).getByRole("button", { name: "Schedule" }));
    const body = calls.find((c) => c.url === "/v1/schedule" && c.method === "POST")?.body as Record<string, unknown>;
    expect(body).toMatchObject({ script: "backup", approval_required: true, every_seconds: 60 });
  });
});
