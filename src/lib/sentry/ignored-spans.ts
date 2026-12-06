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

/** `Sentry.init({ ignoreSpans })`: child spans of an ignored span are re-parented by the SDK. */
export const NEXT_INTERNAL_IGNORED_SPANS: RegExp[] = [
  new RegExp(`^(?:${NEXT_INTERNAL_SPAN_NAMES.map(escape).join("|")})$`),
];
