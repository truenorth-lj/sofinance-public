import "@/lib/engine-host";
import "server-only";

import { byrealRangeSide } from "@sofinance/engine/protocols/byreal/amounts";
import { priceAtTick } from "@/lib/unified-positions/range";
import type { DexAdapter, OpenQuote, OpenRanges } from "../adapter";
import { DexError } from "../errors";
import { buildClmmTwoStepOpenMethods, type ClmmTwoStepOpenVenue } from "../clmm-two-step-open.server";
import {
  buildByrealDeposit, buildByrealSetup, byrealOpenPresets, byrealOpenRent, byrealRequestRange,
  ownerTokenAccountsExist, planByrealDeposit, readByrealPool, readOwnedByrealPosition,
  type ByrealOpenDeps, type ByrealPoolSnapshot,
} from "./open.server";
import { guarded, type ByrealAdapterContext, type ByrealClmmNative } from "./adapter-shared.server";

// Opening a Byreal position: the quote, the range presets, and the two wallet steps
// (create the position, then deposit). Shared two-step orchestration lives in clmm-two-step-open.server.ts.

const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "INPUT_TOKEN_UNSUPPORTED"]);

const byrealTwoStepOpen: ClmmTwoStepOpenVenue<ByrealOpenDeps, ByrealPoolSnapshot, Awaited<ReturnType<typeof planByrealDeposit>>> = {
  copy: {
    missingCosigner: "Opening a Byreal position needs the public key of a fresh position NFT mint created in your browser.",
    invalidStep: (step) => `A Byreal open has 2 steps; step ${step} does not exist.`,
  },
  quoteBlocking: QUOTE_BLOCKING,
  readPool: (deps, poolId) => readByrealPool(deps, poolId),
  requestRange: byrealRequestRange,
  quotedRange: (pool, range): Pick<OpenQuote, "range" | "rangeSide"> => {
    const price = (tick: number) => priceAtTick(tick, pool.state.decimals0, pool.state.decimals1);
    return {
      range: { lowerPrice: price(range.tickLower), upperPrice: price(range.tickUpper), units: (range.tickUpper - range.tickLower) / pool.state.tickSpacing, tickLower: range.tickLower, tickUpper: range.tickUpper },
      rangeSide: byrealRangeSide(pool.state.sqrtPriceX64, range.tickLower, range.tickUpper),
    };
  },
  planDeposit: planByrealDeposit,
  quoteRent: async (deps, request, pool, plan) => {
    const exists = await ownerTokenAccountsExist(deps.connection, pool, request.owner);
    const rent = await byrealOpenRent(deps.connection, plan, exists);
    return { positionLamports: rent.positionLamports, nonRefundableLamports: rent.tickArrayLamports, tokenAccountLamports: rent.tokenAccountLamports, totalLamports: rent.totalLamports };
  },
  buildSetup: buildByrealSetup,
  readEmptyOwnedRange: async (deps, positionMint, owner, pool) => {
    const owned = await readOwnedByrealPosition(deps.connection, positionMint, owner, pool.poolId);
    if (owned.position.liquidity !== 0n) throw new DexError("INVALID_REQUEST", "That Byreal position already holds liquidity, so it is not a half-finished open.");
    return { tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper };
  },
  buildDeposit: buildByrealDeposit,
  openRanges: (pool, poolId): OpenRanges => ({
    poolId, decimals: { [pool.state.mint0]: pool.state.decimals0, [pool.state.mint1]: pool.state.decimals1 },
    presets: byrealOpenPresets(pool), currentUnit: pool.state.tickCurrent,
  }),
};

export function buildByrealOpenMethods(context: ByrealAdapterContext): Pick<DexAdapter<ByrealClmmNative>, "quoteOpen" | "openRanges" | "prepareOpen"> {
  return buildClmmTwoStepOpenMethods({ ...context, guarded }, byrealTwoStepOpen);
}
