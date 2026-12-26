import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import type { DexAdapter, OpenQuote, OpenRanges, OpenRequest, StepContext, StepResult } from "./adapter";
import { DexError } from "./errors";
import { solanaOpenSolParts } from "./solana-open.server";
import { depositIntermediateRentAllowance, type BuiltStep } from "./solana-step.server";
import { createdList } from "./clmm-adapter-shared.server";

// Two-step CLMM open orchestration shared by Orca Whirlpool and Byreal: the quote, the on-chain range presets,
// and the two wallet steps (create the position, then deposit). Each venue injects its pool reads, rent, and
// transaction builders. Nothing here signs or sends.

export type ClmmTickRange = { tickLower: number; tickUpper: number };

/** Rent figures the quote reports. `totalLamports` is what `solanaOpenSolParts` prices. */
export type ClmmOpenRentQuote = {
  positionLamports: bigint;
  nonRefundableLamports: bigint;
  tokenAccountLamports: bigint;
  totalLamports: bigint;
};

export type ClmmTwoStepOpenCopy = {
  /** Full INVALID_REQUEST message when `request.cosigner` is missing. */
  missingCosigner: string;
  /** INVALID_REQUEST message when `context.step` is neither 1 nor 2. */
  invalidStep: (step: number) => string;
};

/**
 * Venue-specific pool reads, rent, and transaction builders. The shared helper owns cosigner checks, QUOTE_BLOCKING,
 * the two-step create + deposit flow, and the quote / step payloads.
 */
export type ClmmTwoStepOpenVenue<Deps extends { connection: Connection }, Pool, Plan extends { platformFeeRaw: bigint }> = {
  copy: ClmmTwoStepOpenCopy;
  /** Codes a quote reports as `blockedReason` (the open is understood but not allowed); the rest are thrown. */
  quoteBlocking: ReadonlySet<string>;
  readPool: (deps: Deps, poolId: string) => Promise<Pool>;
  requestRange: (request: OpenRequest, pool: Pool) => ClmmTickRange;
  quotedRange: (pool: Pool, range: ClmmTickRange) => Pick<OpenQuote, "range" | "rangeSide">;
  planDeposit: (deps: Deps, request: OpenRequest, pool: Pool, range: ClmmTickRange) => Promise<Plan>;
  quoteRent: (deps: Deps, request: OpenRequest, pool: Pool, plan: Plan) => Promise<ClmmOpenRentQuote>;
  buildSetup: (deps: Deps, plan: Plan, owner: string, positionMint: string) => Promise<BuiltStep & { rent: { tokenAccounts: { mint: string; rentLamports: bigint }[] } }>;
  /**
   * The range comes from the position step 1 created, not from the request (the price may have moved).
   * The venue asserts the position is still an empty half-finished open.
   */
  readEmptyOwnedRange: (deps: Deps, positionMint: string, owner: string, pool: Pool) => Promise<ClmmTickRange>;
  buildDeposit: (deps: Deps, plan: Plan, owner: string, positionMint: string) => Promise<BuiltStep>;
  openRanges: (pool: Pool, poolId: string) => OpenRanges;
};

export function clmmCosignerOf(request: OpenRequest, missingCosigner: string) {
  if (!request.cosigner) throw new DexError("INVALID_REQUEST", missingCosigner);
  let cosigner: string;
  try {
    cosigner = new PublicKey(request.cosigner).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "The position key is not a valid Solana address.");
  }
  if (cosigner === request.owner) throw new DexError("INVALID_REQUEST", "The position key must be a fresh keypair, not your wallet.");
  return cosigner;
}

export async function quoteClmmTwoStepOpen<Deps extends { connection: Connection }, Pool, Plan extends { platformFeeRaw: bigint }>(
  deps: Deps, request: OpenRequest, venue: ClmmTwoStepOpenVenue<Deps, Pool, Plan>,
): Promise<OpenQuote> {
  let quoted: Pick<OpenQuote, "range" | "rangeSide"> | undefined;
  try {
    const pool = await venue.readPool(deps, request.poolId);
    const range = venue.requestRange(request, pool);
    quoted = venue.quotedRange(pool, range);
    const plan = await venue.planDeposit(deps, request, pool, range);
    // Same figure the setup step caps its simulated SOL debit with, so quote and cap agree.
    const [rent, allowance] = await Promise.all([
      venue.quoteRent(deps, request, pool, plan),
      depositIntermediateRentAllowance(deps.connection),
    ]);
    const parts = solanaOpenSolParts(rent.totalLamports, allowance);
    return {
      poolId: request.poolId, ...quoted, steps: 2,
      rent: { refundableLamports: rent.positionLamports.toString(), nonRefundableLamports: rent.nonRefundableLamports.toString(), tokenAccountLamports: rent.tokenAccountLamports.toString() },
      platformFeeRaw: plan.platformFeeRaw.toString(),
      sol: { networkFeeLamports: parts.networkFeeLamports.toString(), swapAccountsLamports: parts.swapAccountsLamports.toString(), reserveLamports: parts.reserveLamports.toString() },
    };
  } catch (error) {
    if (!(error instanceof DexError) || !venue.quoteBlocking.has(error.code)) throw error;
    return {
      poolId: request.poolId, ...(quoted ?? { range: { lowerPrice: 0, upperPrice: 0, units: 0 } }), steps: 2,
      rent: { refundableLamports: "0", nonRefundableLamports: "0" }, platformFeeRaw: "0", blockedReason: error.message,
    };
  }
}

export async function prepareClmmTwoStepOpen<Deps extends { connection: Connection }, Pool, Plan extends { platformFeeRaw: bigint }>(
  deps: Deps, request: OpenRequest, context: StepContext, venue: ClmmTwoStepOpenVenue<Deps, Pool, Plan>,
): Promise<StepResult> {
  if (context.step === 1) {
    const positionMint = clmmCosignerOf(request, venue.copy.missingCosigner);
    const pool = await venue.readPool(deps, request.poolId);
    const plan = await venue.planDeposit(deps, request, pool, venue.requestRange(request, pool));
    const { rent, ...built } = await venue.buildSetup(deps, plan, request.owner, positionMint);
    return {
      step: 1, of: 2, label: "Create the position (step 1 of 2)", done: false, planToken: positionMint,
      prepared: { kind: "solana-tx", ...built, cosignRef: positionMint, positionMint },
      ...createdList(rent.tokenAccounts),
    };
  }
  if (context.step === 2) {
    const token = context.planToken ?? request.cosigner;
    if (!token) throw new DexError("INVALID_REQUEST", "Step 2 of 2 needs the position created in step 1.");
    const positionMint = clmmCosignerOf({ ...request, cosigner: token }, venue.copy.missingCosigner);
    const pool = await venue.readPool(deps, request.poolId);
    const plan = await venue.planDeposit(deps, request, pool, await venue.readEmptyOwnedRange(deps, positionMint, request.owner, pool));
    const built = await venue.buildDeposit(deps, plan, request.owner, positionMint);
    return { step: 2, of: 2, label: "Deposit into the position (step 2 of 2)", done: true, prepared: { kind: "solana-tx", ...built, positionMint } };
  }
  throw new DexError("INVALID_REQUEST", venue.copy.invalidStep(context.step));
}

export function buildClmmTwoStepOpenMethods<
  Native,
  Deps extends { connection: Connection },
  Pool,
  Plan extends { platformFeeRaw: bigint },
>(context: {
  allowed: (capability: { supported: boolean }) => Promise<void>;
  caps: { open: { supported: boolean } };
  deps: () => Deps;
  guarded: <T>(run: () => Promise<T>) => Promise<T>;
}, venue: ClmmTwoStepOpenVenue<Deps, Pool, Plan>): Pick<DexAdapter<Native>, "quoteOpen" | "openRanges" | "prepareOpen"> {
  const { allowed, caps, deps, guarded } = context;
  return {
    quoteOpen: (request: OpenRequest) => allowed(caps.open).then(() => guarded(() => quoteClmmTwoStepOpen(deps(), request, venue))),
    // On-chain only (pool + both mints): works when the APR feed is down, so opening never depends on it.
    openRanges: (poolId: string) => allowed(caps.open).then(() => guarded(async (): Promise<OpenRanges> => {
      const pool = await venue.readPool(deps(), poolId);
      return venue.openRanges(pool, poolId);
    })),
    prepareOpen: (request: OpenRequest, step: StepContext) => allowed(caps.open).then(() => guarded(() => prepareClmmTwoStepOpen(deps(), request, step, venue))),
  };
}
