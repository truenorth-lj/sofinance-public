import type { IntentField } from "../intent-sentence";

const FIELDS: readonly IntentField[] = ["amount", "days", "lossAlert", "exitAsset"];
const DEFAULT_FIELD: IntentField = "amount";

/** `?edit=` picks the open editor. Retired values from the goal-first layout fall back to the default. */
export function fieldFromParam(raw: string | null): IntentField {
  return FIELDS.find((field) => field === raw) ?? DEFAULT_FIELD;
}

export function syncPlanUrl(path: string, selection: { poolId?: string; pair?: string; protocol?: string }) {
  if (typeof window === "undefined") return;
  const next = new URLSearchParams(window.location.search);
  if (selection.poolId) next.set("pool", selection.poolId);
  else next.delete("pool");
  if (selection.pair) next.set("pair", selection.pair);
  else next.delete("pair");
  if (selection.protocol) next.set("protocol", selection.protocol);
  else next.delete("protocol");
  const qs = next.toString();
  window.history.replaceState(null, "", qs ? `${path}?${qs}` : path);
}
