import "@/lib/engine-host";
import "server-only";

import { priceAtTick } from "@/lib/unified-positions/range";
import type { DexAdapter, OpenRanges } from "../adapter";
import { buildClmmTwoStepOpenMethods, type ClmmTwoStepOpenVenue } from "../clmm-two-step-open.server";
import {
  assertEmptyOrcaPosition, buildOrcaDeposit, buildOrcaSetup, orcaOpenPresets, orcaOpenRent, orcaQuotedRange,
  orcaRequestRange, ownerOrcaTokenAccountsExist, planOrcaDeposit, readOrcaPool, readOwnedOrcaPosition,
  type OrcaOpenDeps, type OrcaPoolState,
} from "./open.server";
import { guarded, type OrcaAdapterContext, type OrcaWhirlpoolNative } from "./adapter-shared.server";

// Opening an Orca position: the quote, the on-chain range presets, and the two wallet steps
// (create the position, then deposit). Shared two-step orchestration lives in clmm-two-step-open.server.ts.

/** Codes a quote reports as `blockedReason` (the open is understood but not allowed); the rest are thrown. */
const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "NEEDS_NEW_SHARED_ACCOUNT", "INPUT_TOKEN_UNSUPPORTED"]);

const price = (decimalsA: number, decimalsB: number) => (tick: number) => priceAtTick(tick, decimalsA, decimalsB);

const orcaTwoStepOpen: ClmmTwoStepOpenVenue<OrcaOpenDeps, OrcaPoolState, Awaited<ReturnType<typeof planOrcaDeposit>>> = {
  copy: {
    missingCosigner: "Opening an Orca position needs the public key of a fresh position NFT mint created in your browser.",
    invalidStep: (step) => `An Orca open has 2 steps; step ${step} does not exist.`,
  },
  quoteBlocking: QUOTE_BLOCKING,
  readPool: (deps, poolId) => readOrcaPool(deps, poolId),
  requestRange: orcaRequestRange,
  quotedRange: (pool, range) => orcaQuotedRange(pool, range.tickLower, range.tickUpper, price(pool.decimalsA, pool.decimalsB)),
  planDeposit: planOrcaDeposit,
  quoteRent: async (deps, request, pool) => {
    const exists = await ownerOrcaTokenAccountsExist(deps.connection, pool, request.owner);
    const rent = await orcaOpenRent(deps.connection, pool, exists);
    return { positionLamports: rent.positionLamports, nonRefundableLamports: 0n, tokenAccountLamports: rent.tokenAccountLamports, totalLamports: rent.totalLamports };
  },
  buildSetup: buildOrcaSetup,
  readEmptyOwnedRange: async (deps, positionMint, owner, pool) => {
    const owned = await readOwnedOrcaPosition(deps.connection, positionMint, owner, pool.poolId);
    assertEmptyOrcaPosition(owned.position);
    return { tickLower: owned.position.tickLowerIndex, tickUpper: owned.position.tickUpperIndex };
  },
  buildDeposit: buildOrcaDeposit,
  openRanges: (pool, poolId): OpenRanges => {
    const { tokenMintA, tokenMintB, tickCurrentIndex } = pool.whirlpool;
    return { poolId, decimals: { [tokenMintA]: pool.decimalsA, [tokenMintB]: pool.decimalsB }, presets: orcaOpenPresets(pool), currentUnit: tickCurrentIndex };
  },
};

export function buildOrcaOpenMethods(context: OrcaAdapterContext): Pick<DexAdapter<OrcaWhirlpoolNative>, "quoteOpen" | "openRanges" | "prepareOpen"> {
  return buildClmmTwoStepOpenMethods({ ...context, guarded }, orcaTwoStepOpen);
}
