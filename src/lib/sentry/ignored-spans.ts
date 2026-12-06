/**
 * Next.js emits its own lifecycle spans for every request (op "default", no description). They carry no attributes
 * we use and repeat what the `http.server` root span already says, yet made up about 42% of this project's spans
 * (251k of 594k over 7 days, Dec 2026). Dropping them keeps the span quota for spans that explain latency
 * (db, http.client, function). Exact lifecycle names only: "executing api route (app) ..." stays because Next
 * names the transaction from it, and so do "render route (app) /x" and "generateMetadata ...".
 */
export const NEXT_INTERNAL_SPAN_NAMES = [
  "load route module",
  "load app route module",
  "resolve page components",
  "prepare route module",
  "start response",
] as const;

const escape = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/**
 * Requests that match no route (scanner probes such as `/.env` and `/wp-login.php`, agent crawlers asking for
 * `/.well-known/*.json`) are named `GET /_not-found` by Next and answer 404. They were ~10k transactions a week and
 * nothing to tune. Dropping the transaction does not touch error reporting: a 404 raises no Sentry error, and a real
 * failure on another route keeps its own name.
 */
const NOT_FOUND_TRANSACTION = { name: /^GET \/_not-found$/, op: "http.server" } as const;

/**
 * `Sentry.init({ ignoreSpans })`. A matching child span is dropped and its children re-parented by the SDK; a matching
 * root span drops the whole transaction.
 */
export const NEXT_INTERNAL_IGNORED_SPANS: Array<RegExp | typeof NOT_FOUND_TRANSACTION> = [
  new RegExp(`^(?:${NEXT_INTERNAL_SPAN_NAMES.map(escape).join("|")})$`),
  NOT_FOUND_TRANSACTION,
];
