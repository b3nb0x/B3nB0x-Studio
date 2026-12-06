import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { useLoad } from "../useLoad";
import { ApiError } from "../api";

function deferred<T>() {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}

function Probe({ fn, onApi }: { fn: () => Promise<string>; onApi?: (r: () => Promise<void>) => void }) {
  const { data, error, loading, reload } = useLoad(fn);
  onApi?.(reload);
  return (
    <div>
      <span data-testid="data">{data ?? "-"}</span>
      <span data-testid="error">{error ?? "-"}</span>
      <span data-testid="loading">{String(loading)}</span>
    </div>
  );
}

describe("useLoad", () => {
  it("zeigt Daten nach dem Laden", async () => {
    render(<Probe fn={async () => "hallo"} />);
    await waitFor(() => expect(screen.getByTestId("data")).toHaveTextContent("hallo"));
    expect(screen.getByTestId("loading")).toHaveTextContent("false");
  });

  it("verwirft eine veraltete Antwort, wenn ein neuerer Request schneller ist", async () => {
    const erster = deferred<string>();
    const zweiter = deferred<string>();
    const queue = [erster.promise, zweiter.promise];
    let reload!: () => Promise<void>;
    render(<Probe fn={() => queue.shift()!} onApi={(r) => (reload = r)} />);
    act(() => {
      void reload(); // zweiter Request startet, waehrend der erste noch laeuft
    });
    await act(async () => zweiter.resolve("neu"));
    await act(async () => erster.resolve("alt"));
    expect(screen.getByTestId("data")).toHaveTextContent("neu");
  });

  it("zeigt den Fehlertext ueber errorText", async () => {
    render(<Probe fn={() => Promise.reject(new ApiError("x", 403))} />);
    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("Admin-Rolle erforderlich"));
  });

  it("ignoriert Antworten nach dem Unmount", async () => {
    const d = deferred<string>();
    const { unmount } = render(<Probe fn={() => d.promise} />);
    unmount();
    await act(async () => d.resolve("spaet")); // darf keine React-Warnung/Fehler ausloesen
  });
});
