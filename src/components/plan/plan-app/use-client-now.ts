"use client";

import { useEffect, useRef, useSyncExternalStore } from "react";

/** Null on the server and during hydration; a frozen Date.now() after mount, so the planning end date is not in SSR HTML. */
export function useClientNow(): number | null {
  const store = useRef<{ now: number | null; listeners: Set<() => void> }>({ now: null, listeners: new Set() });
  const now = useSyncExternalStore(
    (listener) => {
      store.current.listeners.add(listener);
      return () => { store.current.listeners.delete(listener); };
    },
    () => store.current.now,
    () => null,
  );
  useEffect(() => {
    if (store.current.now === null) store.current.now = Date.now();
    store.current.listeners.forEach((listener) => listener());
  }, []);
  return now;
}
