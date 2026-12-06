import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { useLoad } from "../useLoad";
import { ApiError } from "../api";

function deferred<T>() {
  let resolve!: (v: T) => void;
  const promise = new Promise<T>((res) => {
    resolve = res;
  });
  return { promise, resolve };
}

function Probe({ fn, ms, onApi }: { fn: () => Promise<string>; ms?: number; onApi?: (r: () => Promise<void>) => void }) {
  const { data, error, loading, reload } = useLoad(fn, ms);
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

  it("zeigt die Fehlermeldung (403 ohne Text: Admin-Rolle)", async () => {
    render(<Probe fn={() => Promise.reject(new ApiError("HTTP 403", 403))} />);
    await waitFor(() => expect(screen.getByTestId("error")).toHaveTextContent("Admin-Rolle erforderlich"));
  });

  it("laedt periodisch und hoert nach dem Unmount damit auf", async () => {
    vi.useFakeTimers();
    try {
      const fn = vi.fn(async () => "x");
      const { unmount } = render(<Probe fn={fn} ms={1000} />);
      await act(async () => {
        await vi.advanceTimersByTimeAsync(2500);
      });
      expect(fn).toHaveBeenCalledTimes(3); // sofort + 2 Intervalle
      unmount();
      await act(async () => {
        await vi.advanceTimersByTimeAsync(5000);
      });
      expect(fn).toHaveBeenCalledTimes(3);
    } finally {
      vi.useRealTimers();
    }
  });
});
