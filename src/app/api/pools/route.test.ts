import { beforeEach, describe, expect, it, vi } from "vitest";

const loadPublicPoolsFeed = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/public-pools-snapshot", () => ({ loadPublicPoolsFeed }));

import { GET, OPTIONS } from "./route";

const feed = {
  updated_at: "2026-12-01T00:00:00.000Z",
  fee_tier_note: "fee_tier_bps is the pool's own trading fee tier in basis points, not SoFinance's swap fee.",
  pools: [{
    pool_slug: "tsla-tslax",
    pair: "TSLAx / TSLA",
    chain: "Solana",
    venue: "Raydium CLMM",
    fee_tier_bps: 5,
    apr_7d: 12.3,
    apr_basis: "7d range estimate, tight preset",
    tvl_usd: 1,
    volume_24h_usd: 2,
    deep_link: "https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=tight",
    single_token_deposit: true,
    performance_fee: 0,
    disclaimer: "Fees not guaranteed",
  }],
};

describe("/api/pools", () => {
  beforeEach(() => {
    loadPublicPoolsFeed.mockReset();
    loadPublicPoolsFeed.mockResolvedValue(feed);
  });

  it("returns the cached feed with read-only CORS and Cache-Control", async () => {
    const response = await GET();
    expect(response.status).toBe(200);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=900");
    await expect(response.json()).resolves.toEqual(feed);
  });

  it("answers CORS preflight without a body", async () => {
    const response = await OPTIONS();
    expect(response.status).toBe(204);
    expect(response.headers.get("Access-Control-Allow-Origin")).toBe("*");
    expect(response.headers.get("Access-Control-Allow-Methods")).toBe("GET, OPTIONS");
  });

  it("returns 503 when the snapshot is unavailable", async () => {
    loadPublicPoolsFeed.mockResolvedValue(null);
    const response = await GET();
    expect(response.status).toBe(503);
  });
});
