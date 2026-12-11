import "@/lib/engine-host";
import "server-only";

import { PublicKey } from "@solana/web3.js";
import { byrealRangeSide } from "@sofinance/engine/protocols/byreal/amounts";
import { priceAtTick } from "@/lib/unified-positions/range";
import type { DexAdapter, OpenQuote, OpenRanges, OpenRequest, StepContext, StepResult } from "../adapter";
import { depositIntermediateRentAllowance } from "../solana-step.server";
import { DexError } from "../errors";
import { solanaOpenSolParts } from "../solana-open.server";
import {
  buildByrealDeposit, buildByrealSetup, byrealOpenPresets, byrealOpenRent, byrealRequestRange,
  ownerTokenAccountsExist, planByrealDeposit, readByrealPool, readOwnedByrealPosition,
} from "./open.server";
import { createdList, guarded, type ByrealAdapterContext, type ByrealClmmNative } from "./adapter-shared.server";

// Opening a Byreal position: the quote, the range presets, and the two wallet steps
// (create the position, then deposit).

const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "INPUT_TOKEN_UNSUPPORTED"]);

function cosignerOf(request: OpenRequest) {
  if (!request.cosigner) throw new DexError("INVALID_REQUEST", "Opening a Byreal position needs the public key of a fresh position NFT mint created in your browser.");
  let cosigner: string;
  try {
    cosigner = new PublicKey(request.cosigner).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "The position key is not a valid Solana address.");
  }
  if (cosigner === request.owner) throw new DexError("INVALID_REQUEST", "The position key must be a fresh keypair, not your wallet.");
  return cosigner;
}

async function quoteByrealOpen({ deps }: ByrealAdapterContext, request: OpenRequest): Promise<OpenQuote> {
  const d = deps();
  let rangeQuote: Pick<OpenQuote, "range" | "rangeSide"> | undefined;
  try {
    const pool = await readByrealPool(d, request.poolId);
    const range = byrealRequestRange(request, pool);
    const price = (tick: number) => priceAtTick(tick, pool.state.decimals0, pool.state.decimals1);
    rangeQuote = {
      range: { lowerPrice: price(range.tickLower), upperPrice: price(range.tickUpper), units: (range.tickUpper - range.tickLower) / pool.state.tickSpacing, tickLower: range.tickLower, tickUpper: range.tickUpper },
      rangeSide: byrealRangeSide(pool.state.sqrtPriceX64, range.tickLower, range.tickUpper),
    };
    const plan = await planByrealDeposit(d, request, pool, range);
    const [rent, allowance] = await Promise.all([
      ownerTokenAccountsExist(d.connection, pool, request.owner).then((exists) => byrealOpenRent(d.connection, plan, exists)),
      depositIntermediateRentAllowance(d.connection),
    ]);
    const parts = solanaOpenSolParts(rent.totalLamports, allowance);
    return {
      poolId: request.poolId, ...rangeQuote, steps: 2,
      rent: { refundableLamports: rent.positionLamports.toString(), nonRefundableLamports: rent.tickArrayLamports.toString(), tokenAccountLamports: rent.tokenAccountLamports.toString() },
      platformFeeRaw: plan.platformFeeRaw.toString(),
      sol: { networkFeeLamports: parts.networkFeeLamports.toString(), swapAccountsLamports: parts.swapAccountsLamports.toString(), reserveLamports: parts.reserveLamports.toString() },
    };
  } catch (error) {
    if (!(error instanceof DexError) || !QUOTE_BLOCKING.has(error.code)) throw error;
    return {
      poolId: request.poolId, ...(rangeQuote ?? { range: { lowerPrice: 0, upperPrice: 0, units: 0 } }), steps: 2,
      rent: { refundableLamports: "0", nonRefundableLamports: "0" }, platformFeeRaw: "0", blockedReason: error.message,
    };
  }
}

async function prepareByrealOpen({ deps }: ByrealAdapterContext, request: OpenRequest, context: StepContext): Promise<StepResult> {
  const d = deps();
  if (context.step === 1) {
    const positionMint = cosignerOf(request);
    const pool = await readByrealPool(d, request.poolId);
    const plan = await planByrealDeposit(d, request, pool, byrealRequestRange(request, pool));
    const { rent, ...built } = await buildByrealSetup(d, plan, request.owner, positionMint);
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
    const pool = await readByrealPool(d, request.poolId);
    const owned = await readOwnedByrealPosition(d.connection, positionMint, request.owner, pool.poolId);
    if (owned.position.liquidity !== 0n) throw new DexError("INVALID_REQUEST", "That Byreal position already holds liquidity, so it is not a half-finished open.");
    const plan = await planByrealDeposit(d, request, pool, { tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper });
    const built = await buildByrealDeposit(d, plan, request.owner, positionMint);
    return { step: 2, of: 2, label: "Deposit into the position (step 2 of 2)", done: true, prepared: { kind: "solana-tx", ...built, positionMint } };
  }
  throw new DexError("INVALID_REQUEST", `A Byreal open has 2 steps; step ${context.step} does not exist.`);
}

export function buildByrealOpenMethods(context: ByrealAdapterContext): Pick<DexAdapter<ByrealClmmNative>, "quoteOpen" | "openRanges" | "prepareOpen"> {
  const { allowed, caps, deps } = context;
  const quote = (request: OpenRequest) => quoteByrealOpen(context, request);
  const open = (request: OpenRequest, step: StepContext) => prepareByrealOpen(context, request, step);

  return {
    quoteOpen: (request: OpenRequest) => allowed(caps.open).then(() => guarded(() => quote(request))),
    openRanges: (poolId: string) => allowed(caps.open).then(() => guarded(async (): Promise<OpenRanges> => {
      const pool = await readByrealPool(deps(), poolId);
      return {
        poolId, decimals: { [pool.state.mint0]: pool.state.decimals0, [pool.state.mint1]: pool.state.decimals1 },
        presets: byrealOpenPresets(pool), currentUnit: pool.state.tickCurrent,
      };
    })),
    prepareOpen: (request: OpenRequest, context: StepContext) => allowed(caps.open).then(() => guarded(() => open(request, context))),
  };
}
