"use client";

import { useCallback, useState } from "react";

/**
 * Tiny helper for turning thrown API errors into dismissible banner text.
 * `run` executes an async callback and records its error message; the
 * error clears automatically on the next successful call.
 */
export function useApiError() {
  const [error, setError] = useState<string | null>(null);

  const run = useCallback(async <T,>(fn: () => Promise<T>): Promise<T | undefined> => {
    try {
      const out = await fn();
      setError(null);
      return out;
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
      return undefined;
    }
  }, []);

  const clear = useCallback(() => setError(null), []);

  return { error, setError, clear, run };
}
