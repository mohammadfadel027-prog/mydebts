"use client";
import type { PostgrestError, SupabaseClient } from "@supabase/supabase-js";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { getSupabase } from "./supabase/client";

/**
 * Last result of every query, kept for the life of the tab. Going back to a
 * page paints instantly from here while a fresh copy loads in the background —
 * which matters a lot when the database is far away.
 */
const resultCache = new Map<string, unknown>();

/**
 * Minimal data hook: runs `fn` on mount / when deps change, exposes reload().
 * Supabase errors surface as a message string instead of throwing.
 */
export function useSupabaseQuery<T>(
  fn: (sb: SupabaseClient) => PromiseLike<{ data: T | null; error: PostgrestError | null }>,
  deps: unknown[] = [],
) {
  const cacheKey = useMemo(() => `${fn.toString()}|${JSON.stringify(deps)}`, deps);
  const cached = resultCache.get(cacheKey) as T | undefined;
  const [data, setData] = useState<T | null>(cached ?? null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(cached === undefined);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const keyRef = useRef(cacheKey);
  keyRef.current = cacheKey;
  const seq = useRef(0);

  const reload = useCallback(async () => {
    const id = ++seq.current;
    setLoading(true);
    const res = await fnRef.current(getSupabase());
    if (id !== seq.current) return; // a newer request superseded this one
    setError(res.error?.message ?? null);
    if (!res.error) {
      setData(res.data);
      if (res.data !== null) resultCache.set(keyRef.current, res.data);
    }
    setLoading(false);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);

  useEffect(() => {
    // show whatever we already have for this key, then revalidate
    const hit = resultCache.get(cacheKey) as T | undefined;
    if (hit !== undefined) setData(hit);
    void reload();
  }, [reload, cacheKey]);

  return { data, setData, error, loading, reload };
}

/** Wrap a mutation: tracks pending state and error message. */
export function useMutation<A extends unknown[]>(fn: (...args: A) => Promise<void>) {
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const run = useCallback(
    async (...args: A) => {
      setPending(true);
      setError(null);
      try {
        await fn(...args);
        return true;
      } catch (e) {
        setError(e instanceof Error ? e.message : String(e));
        return false;
      } finally {
        setPending(false);
      }
    },
    [fn],
  );
  return { run, pending, error, setError };
}

/** Throw on Supabase error so useMutation can catch it. */
export function unwrap<T>(res: { data: T; error: PostgrestError | null }): T {
  if (res.error) throw new Error(res.error.message);
  return res.data;
}

/** Local date/time helpers for <input type="date|time|month"> */
export const todayIso = () => localDateIso(new Date());
export function localDateIso(d: Date) {
  const off = d.getTimezoneOffset() * 60_000;
  return new Date(d.getTime() - off).toISOString().slice(0, 10);
}
export function localTimeHm(d: Date) {
  return d.toTimeString().slice(0, 5);
}
