"use client";

import { useSyncExternalStore } from "react";
import { readSessionFlag, writeSessionFlag } from "@/lib/post-connect-guidance";

const listeners = new Set<() => void>();

function emit() {
  for (const listener of listeners) listener();
}

function subscribe(onStoreChange: () => void) {
  listeners.add(onStoreChange);
  return () => { listeners.delete(onStoreChange); };
}

/** Server and the hydrating client both start unset, so sessionStorage cannot split the first paint. */
function serverFlag(): boolean {
  return false;
}

export function writeSessionFlagAndNotify(key: string): void {
  writeSessionFlag(key);
  emit();
}

/** Reads a sessionStorage flag after hydrate. The server snapshot is always false. */
export function useSessionFlag(key: string): boolean {
  return useSyncExternalStore(subscribe, () => readSessionFlag(key), serverFlag);
}
