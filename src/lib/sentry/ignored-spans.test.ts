import { describe, expect, it } from "vitest";
import { NEXT_INTERNAL_IGNORED_SPANS, NEXT_INTERNAL_SPAN_NAMES } from "./ignored-spans";

/** Same rule as the SDK's `ignoreSpans`: a bare pattern tests the name; an object needs every field to match. */
const ignored = (name: string, op = "default") => NEXT_INTERNAL_IGNORED_SPANS.some((filter) =>
  filter instanceof RegExp ? filter.test(name) : filter.name.test(name) && filter.op === op);

describe("NEXT_INTERNAL_IGNORED_SPANS", () => {
  it.each(NEXT_INTERNAL_SPAN_NAMES)("drops Next's lifecycle span %s", (name) => {
    expect(ignored(name)).toBe(true);
  });

  it("keeps spans that explain latency or name the transaction", () => {
    for (const name of [
      "executing api route (app) /api/pool-range-apr",
      "render route (app) /[locale]/app/portfolio",
      "generateMetadata /[locale]/pools/[slug]/page",
      "resolve page server component \"/[locale]/pools/[slug]\"",
      "start response and more",
      "GET /api/rwa-pairs",
      "select rwa_apr_latest.pool_address",
    ]) expect(ignored(name)).toBe(false);
  });

  it("drops the `GET /_not-found` transaction but not other http.server roots or its lookalikes", () => {
    expect(ignored("GET /_not-found", "http.server")).toBe(true);
    expect(ignored("GET /api/rwa-pairs", "http.server")).toBe(false);
    expect(ignored("GET /[locale]/pools/[slug]", "http.server")).toBe(false);
    expect(ignored("GET /_not-found/extra", "http.server")).toBe(false);
    // Same name on another op (e.g. a child span) is kept: only the transaction root is dropped.
    expect(ignored("GET /_not-found", "http.client")).toBe(false);
  });
});
