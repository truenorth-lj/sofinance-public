const URL_RE = /\b(?:https?|postgres(?:ql)?):\/\/\S+/gi;
const HEX_RE = /0x[a-fA-F0-9]{6,}/g;

/** Drop URLs and hex addresses (pool ids and wallets look the same) before a log line. */
export function redactBaseAprText(text: string): string {
  return text.replace(URL_RE, "[redacted-url]").replace(HEX_RE, "[redacted-address]").replace(/\s+/g, " ").trim().slice(0, 160);
}

export type BaseAprLogStatus = "ok" | "failed" | "deferred";

export type BaseAprLogLine = {
  venue: string;
  pair: string;
  status: BaseAprLogStatus;
  reason: string | null;
};

/** One structured line per Base pool per cron run. No secrets, URLs, or hex addresses. */
export function logBasePoolApr(entry: BaseAprLogLine): void {
  const reason = entry.reason ? redactBaseAprText(entry.reason) : null;
  // Prefix stays in the Railway message. A pure-JSON line is parsed into attributes and the message is left empty.
  // eslint-disable-next-line no-console -- cron observability: one line per Base pool
  console.info(`base-pool-apr ${JSON.stringify({ event: "base-pool-apr", venue: entry.venue, pair: entry.pair, status: entry.status, reason })}`);
}

/** A store read or write failed. The pair label is not known here, and the pool id is not logged. */
export function logBaseAprStoreFailure(op: "read" | "save", error: unknown): void {
  const message = error instanceof Error ? error.message : "database unavailable";
  // eslint-disable-next-line no-console -- a swallowed store error left production with an empty table and no log
  console.warn(`base-pool-apr-store ${JSON.stringify({ event: "base-pool-apr-store", op, status: "failed", reason: redactBaseAprText(message) })}`);
}
