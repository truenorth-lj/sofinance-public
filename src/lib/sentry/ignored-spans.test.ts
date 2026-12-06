import { describe, expect, it } from "vitest";
import { NEXT_INTERNAL_IGNORED_SPANS, NEXT_INTERNAL_SPAN_NAMES } from "./ignored-spans";

const ignored = (name: string) => NEXT_INTERNAL_IGNORED_SPANS.some((pattern) => pattern.test(name));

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
});
