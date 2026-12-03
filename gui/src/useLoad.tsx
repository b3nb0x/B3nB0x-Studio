import { useCallback, useEffect, useRef, useState } from "react";
import { errorText } from "./api";

/**
 * Laedt Daten (optional periodisch). Veraltete Antworten (neuerer Request
 * gestartet oder Komponente entfernt) werden verworfen.
 */
export function useLoad<T>(fn: () => Promise<T>, intervalMs?: number) {
  const [data, setData] = useState<T>();
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const fnRef = useRef(fn);
  const seq = useRef(0);

  useEffect(() => {
    fnRef.current = fn;
  });

  const reload = useCallback(async () => {
    const my = ++seq.current;
    try {
      const d = await fnRef.current();
      if (my !== seq.current) return;
      setData(d);
      setError(null);
    } catch (e) {
      if (my !== seq.current) return;
      setError(errorText(e));
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    reload();
    const timer = intervalMs ? setInterval(reload, intervalMs) : undefined;
    return () => {
      // eslint-disable-next-line react-hooks/exhaustive-deps -- Zaehler, kein DOM-Ref
      seq.current++; // laufende Requests nach Unmount ignorieren
      clearInterval(timer);
    };
  }, [reload, intervalMs]);

  return { data, error, loading, reload };
}

/** Fuehrt eine Aktion aus und haelt deren Fehler separat vom Ladefehler. */
export function useAction() {
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(async <R,>(fn: () => Promise<R>): Promise<R | undefined> => {
    setError(null);
    try {
      return await fn();
    } catch (e) {
      setError(errorText(e));
      return undefined;
    }
  }, []);
  return { error, run };
}

export function ErrorText({ error }: { error: string | null }) {
  return error ? (
    <p role="alert" className="error">
      {error}
    </p>
  ) : null;
}

export function Loading({ loading }: { loading: boolean }) {
  return loading ? <p aria-live="polite">Lade…</p> : null;
}
