import "@/lib/engine-host";
import "server-only";

import { PublicKey } from "@solana/web3.js";
import { priceAtTick } from "@/lib/unified-positions/range";
import type { DexAdapter, OpenQuote, OpenRanges, OpenRequest, StepContext, StepResult } from "../adapter";
import { depositIntermediateRentAllowance } from "../solana-step.server";
import {
  assertEmptyOrcaPosition, buildOrcaDeposit, buildOrcaSetup, orcaOpenPresets, orcaOpenRent, orcaQuotedRange,
  orcaRequestRange, ownerOrcaTokenAccountsExist, planOrcaDeposit, readOrcaPool, readOwnedOrcaPosition,
} from "./open.server";
import { solanaOpenSolParts } from "../solana-open.server";
import { DexError } from "../errors";
import { createdList, guarded, type OrcaAdapterContext, type OrcaWhirlpoolNative } from "./adapter-shared.server";

// Opening an Orca position: the quote, the on-chain range presets, and the two wallet steps
// (create the position, then deposit).

/** Codes a quote reports as `blockedReason` (the open is understood but not allowed); the rest are thrown. */
const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "NEEDS_NEW_SHARED_ACCOUNT", "INPUT_TOKEN_UNSUPPORTED"]);

function cosignerOf(request: OpenRequest) {
  if (!request.cosigner) throw new DexError("INVALID_REQUEST", "Opening an Orca position needs the public key of a fresh position NFT mint created in your browser.");
  let cosigner: string;
  try {
    cosigner = new PublicKey(request.cosigner).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "The position key is not a valid Solana address.");
  }
  if (cosigner === request.owner) throw new DexError("INVALID_REQUEST", "The position key must be a fresh keypair, not your wallet.");
  return cosigner;
}

const price = (decimalsA: number, decimalsB: number) => (tick: number) => priceAtTick(tick, decimalsA, decimalsB);

async function quoteOrcaOpen({ deps }: OrcaAdapterContext, request: OpenRequest): Promise<OpenQuote> {
  const d = deps();
  let quoted: ReturnType<typeof orcaQuotedRange> | undefined;
  try {
    const pool = await readOrcaPool(d, request.poolId);
    const range = orcaRequestRange(request, pool);
    quoted = orcaQuotedRange(pool, range.tickLower, range.tickUpper, price(pool.decimalsA, pool.decimalsB));
    const plan = await planOrcaDeposit(d, request, pool, range);
    // Same figure the setup step caps its simulated SOL debit with (orcaOpenRent), so quote and cap agree.
    const [rent, allowance] = await Promise.all([
      ownerOrcaTokenAccountsExist(d.connection, pool, request.owner).then((exists) => orcaOpenRent(d.connection, pool, exists)),
      depositIntermediateRentAllowance(d.connection),
    ]);
    const parts = solanaOpenSolParts(rent.totalLamports, allowance);
    return {
      poolId: request.poolId, ...quoted, steps: 2,
      rent: { refundableLamports: rent.positionLamports.toString(), nonRefundableLamports: "0", tokenAccountLamports: rent.tokenAccountLamports.toString() },
      platformFeeRaw: plan.platformFeeRaw.toString(),
      sol: { networkFeeLamports: parts.networkFeeLamports.toString(), swapAccountsLamports: parts.swapAccountsLamports.toString(), reserveLamports: parts.reserveLamports.toString() },
    };
  } catch (error) {
    if (!(error instanceof DexError) || !QUOTE_BLOCKING.has(error.code)) throw error;
    return {
      poolId: request.poolId, ...(quoted ?? { range: { lowerPrice: 0, upperPrice: 0, units: 0 } }), steps: 2,
      rent: { refundableLamports: "0", nonRefundableLamports: "0" }, platformFeeRaw: "0", blockedReason: error.message,
    };
  }
}

async function prepareOrcaOpen({ deps }: OrcaAdapterContext, request: OpenRequest, context: StepContext): Promise<StepResult> {
  const d = deps();
  if (context.step === 1) {
    const positionMint = cosignerOf(request);
    const pool = await readOrcaPool(d, request.poolId);
    const plan = await planOrcaDeposit(d, request, pool, orcaRequestRange(request, pool));
    const { rent, ...built } = await buildOrcaSetup(d, plan, request.owner, positionMint);
    return {
      step: 1, of: 2, label: "Create the position (step 1 of 2)", done: false, planToken: positionMint,
      prepared: { kind: "solana-tx", ...built, cosignRef: positionMint, positionMint },
      ...createdList(rent.tokenAccounts),
    };
  }
  if (context.step === 2) {
    const token = context.planToken ?? request.cosigner;
    if (!token) throw new DexError("INVALID_REQUEST", "Step 2 of 2 needs the position created in step 1.");
    const positionMint = cosignerOf({ ...request, cosigner: token });
    const pool = await readOrcaPool(d, request.poolId);
    // The range comes from the position step 1 created, not from the request (the price may have moved).
    const owned = await readOwnedOrcaPosition(d.connection, positionMint, request.owner, pool.poolId);
    assertEmptyOrcaPosition(owned.position);
    const plan = await planOrcaDeposit(d, request, pool, { tickLower: owned.position.tickLowerIndex, tickUpper: owned.position.tickUpperIndex });
    const built = await buildOrcaDeposit(d, plan, request.owner, positionMint);
    return { step: 2, of: 2, label: "Deposit into the position (step 2 of 2)", done: true, prepared: { kind: "solana-tx", ...built, positionMint } };
  }
  throw new DexError("INVALID_REQUEST", `An Orca open has 2 steps; step ${context.step} does not exist.`);
}

export function buildOrcaOpenMethods(context: OrcaAdapterContext): Pick<DexAdapter<OrcaWhirlpoolNative>, "quoteOpen" | "openRanges" | "prepareOpen"> {
  const { allowed, caps, deps } = context;
  const quote = (request: OpenRequest) => quoteOrcaOpen(context, request);
  const open = (request: OpenRequest, step: StepContext) => prepareOrcaOpen(context, request, step);

  return {
    quoteOpen: (request: OpenRequest) => allowed(caps.open).then(() => guarded(() => quote(request))),
    // On-chain only (pool + both mints): works when the APR feed is down, so opening never depends on it.
    openRanges: (poolId: string) => allowed(caps.open).then(() => guarded(async (): Promise<OpenRanges> => {
      const pool = await readOrcaPool(deps(), poolId);
      const { tokenMintA, tokenMintB, tickCurrentIndex } = pool.whirlpool;
      return { poolId, decimals: { [tokenMintA]: pool.decimalsA, [tokenMintB]: pool.decimalsB }, presets: orcaOpenPresets(pool), currentUnit: tickCurrentIndex };
    })),
    prepareOpen: (request: OpenRequest, context: StepContext) => allowed(caps.open).then(() => guarded(() => open(request, context))),
  };
}
