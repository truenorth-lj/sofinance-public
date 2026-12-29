import { beforeEach, describe, expect, it, vi } from "vitest";

const loadPublicPoolsFeed = vi.hoisted(() => vi.fn());
vi.mock("server-only", () => ({}));
vi.mock("@/lib/public-pools-snapshot", () => ({ loadPublicPoolsFeed }));

import Image, { contentType, size } from "./opengraph-image";

const record = {
  pool_slug: "tsla-tslax",
  pair: "TSLAx / TSLA",
  chain: "Solana",
  venue: "Raydium CLMM",
  fee_tier_bps: 5,
  apr_7d: 12.34,
  apr_basis: "7d range estimate, tight preset" as const,
  tvl_usd: 50_000,
  volume_24h_usd: 2_000,
  deep_link: "https://sofinancelab.xyz/pools/tsla-tslax?amount=100&preset=tight",
  single_token_deposit: true,
  performance_fee: 0,
  disclaimer: "Fees not guaranteed",
};

describe("pool opengraph-image", () => {
  beforeEach(() => {
    loadPublicPoolsFeed.mockReset();
  });

  it("renders a 1200x630 PNG for a listed pool and caches it", async () => {
    loadPublicPoolsFeed.mockResolvedValue({ updated_at: "2026-12-01T00:00:00.000Z", fee_tier_note: "", pools: [record] });
    const response = await Image({ params: Promise.resolve({ slug: "tsla-tslax" }) });
    expect(size).toEqual({ width: 1200, height: 630 });
    expect(contentType).toBe("image/png");
    expect(response.status).toBe(200);
    expect(response.headers.get("content-type")).toContain("image/png");
    expect(response.headers.get("Cache-Control")).toContain("s-maxage=900");
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes[0]).toBe(0x89);
    expect(bytes[1]).toBe(0x50);
    expect(bytes[2]).toBe(0x4e);
    expect(bytes[3]).toBe(0x47);
  });

  it("renders a PNG without an APR number when apr_7d is null", async () => {
    loadPublicPoolsFeed.mockResolvedValue({
      updated_at: "2026-12-01T00:00:00.000Z",
      fee_tier_note: "",
      pools: [{ ...record, apr_7d: null, apr_basis: null }],
    });
    const response = await Image({ params: Promise.resolve({ slug: "tsla-tslax" }) });
    expect(response.status).toBe(200);
    const bytes = new Uint8Array(await response.arrayBuffer());
    expect(bytes[0]).toBe(0x89);
  });

  it("does not render a card for an unknown slug", async () => {
    loadPublicPoolsFeed.mockResolvedValue({ updated_at: "2026-12-01T00:00:00.000Z", fee_tier_note: "", pools: [record] });
    const response = await Image({ params: Promise.resolve({ slug: "not-a-pool" }) });
    expect(response.status).toBe(404);
  });
});
