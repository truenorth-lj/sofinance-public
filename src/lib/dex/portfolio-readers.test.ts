import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { DEX_MODULES } from "./modules";
import { createDexRegistry } from "./registry";

/**
 * Portfolio reads every non-Raydium position through the venue's Performance report: the registry only prepares a reader when
 * the descriptor says `performance` is supported AND the module serves the `performance` op. A venue that has one but not the
 * other shows its positions with dashes for Shares, Value and fees ("Position source unavailable", Byreal 2026-12-06).
 */
const SOLANA_VENUES = ["meteora-dlmm", "orca-whirlpool", "byreal-clmm"] as const;
const WALLET = "7BgBvyjrZX1YKz4oh9mjb8ZScatkkwb8DzFx7LoiVkM3";

describe("Portfolio reader per registry venue", () => {
  const registry = createDexRegistry(DEX_MODULES);

  it.each(SOLANA_VENUES)("%s: a Portfolio reader is prepared for its positions", async (id) => {
    const key = `${id}:11111111111111111111111111111111`;
    const reader = await registry.preparePortfolio(id, { wallet: WALLET, positions: [{ key }] } as never, new AbortController().signal);
    expect(reader, id).toBeTypeOf("function");
  });

  it.each(SOLANA_VENUES)("%s: serves the performance op exactly when its descriptor supports performance", (id) => {
    const supported = registry.descriptorFor(id)!.capabilities.performance.supported;
    expect(registry.isDisabled(id, "performance"), id).toBe(!supported);
  });
});
