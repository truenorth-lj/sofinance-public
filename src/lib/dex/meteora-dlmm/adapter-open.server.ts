import "@/lib/engine-host";
import "server-only";

import { PublicKey } from "@solana/web3.js";
import { meteoraRangeSide } from "@sofinance/engine/protocols/meteora/position";
import { isSolHsolMintPair, lstFairPriceBPerA, readHsolSolExchangeRate } from "@sofinance/engine/hsol-rate";
import { openRangeCenterPrice } from "@/lib/open-range-center";
import type { DexAdapter, OpenQuote, OpenRanges, OpenRequest, StepContext, StepResult } from "../adapter";
import { DexError } from "../errors";
import { solanaOpenSolParts } from "../solana-open.server";
import {
  buildMeteoraDeposit, buildMeteoraSetup, meteoraBinIdAtPrice, meteoraBinUiPrice, meteoraOpenRent, meteoraRequestRange, ownerMeteoraTokenAccountsExist,
  depositIntermediateRentAllowance, meteoraOpenPresets, planMeteoraOpen, readMeteoraPool, assertEmptyOwnedPosition, type MeteoraPoolState,
} from "./open.server";
import { meteoraDepositMinimum } from "./minimum.server";
import { guarded, type MeteoraAdapterContext, type MeteoraDlmmNative } from "./adapter-shared.server";

// Opening a Meteora position: the quote, the on-chain range presets, and the two wallet steps
// (create the position account, then deposit).

/** Codes a quote reports as `blockedReason` (the open is understood but not allowed); the rest are thrown. */
const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "NEEDS_NEW_SHARED_ACCOUNT", "INPUT_TOKEN_UNSUPPORTED"]);

function meteoraQuotedRange(pool: MeteoraPoolState, lowerBinId: number, upperBinId: number) {
  const { binStep } = pool.lbPair;
  return {
    lowerPrice: meteoraBinUiPrice(lowerBinId, binStep, pool.decimalsX, pool.decimalsY),
    upperPrice: meteoraBinUiPrice(upperBinId + 1, binStep, pool.decimalsX, pool.decimalsY),
    units: upperBinId - lowerBinId + 1,
    // APR display encoding on the DLMM grid: price = (1 + binStep/10000)^(tick/binStep).
    // That equals Uniswap 1-bps tick math only when binStep is 1 (today's listed RWA pools).
    // TODO: if a listed pool uses binStep !== 1, confirm range-APR consumers still treat tick/binStep as a bin id.
    tickLower: lowerBinId * binStep,
    tickUpper: (upperBinId + 1) * binStep,
  };
}

function cosignerOf(request: OpenRequest) {
  if (!request.cosigner) throw new DexError("INVALID_REQUEST", "Opening a Meteora position needs the public key of a fresh position keypair created in your browser.");
  let cosigner: string;
  try {
    cosigner = new PublicKey(request.cosigner).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "The position key is not a valid Solana address.");
  }
  if (cosigner === request.owner) throw new DexError("INVALID_REQUEST", "The position key must be a fresh keypair, not your wallet.");
  return cosigner;
}

async function quoteMeteoraOpen({ options, deps }: MeteoraAdapterContext, request: OpenRequest): Promise<OpenQuote> {
  const d = deps();
  let pool: MeteoraPoolState | undefined;
  let range: { lowerBinId: number; upperBinId: number } | undefined;
  try {
    pool = await readMeteoraPool(d, request.poolId);
    range = meteoraRequestRange(request, pool);
    const plan = await planMeteoraOpen(d, request, pool, range);
    // Same figure the setup step caps its simulated SOL debit with (meteoraOpenRent), so quote and cap agree.
    // The "too small for this range" check prices the swap legs alongside (best effort; never blocks the quote).
    const [rent, allowance, depositMinimum] = await Promise.all([
      ownerMeteoraTokenAccountsExist(d.connection, pool, request.owner).then((exists) => meteoraOpenRent(d.connection, plan, exists)),
      depositIntermediateRentAllowance(d.connection),
      meteoraDepositMinimum(plan, request.owner, options.quoteLeg, options.usdPrices),
    ]);
    const parts = solanaOpenSolParts(rent.totalLamports, allowance);
    return {
      poolId: request.poolId,
      range: meteoraQuotedRange(pool, plan.lowerBinId, plan.upperBinId),
      rangeSide: meteoraRangeSide(pool.lbPair.activeId, plan.lowerBinId, plan.upperBinId),
      steps: 2,
      rent: { refundableLamports: rent.positionLamports.toString(), nonRefundableLamports: "0", tokenAccountLamports: rent.tokenAccountLamports.toString() },
      platformFeeRaw: plan.platformFeeRaw.toString(),
      sol: { networkFeeLamports: parts.networkFeeLamports.toString(), swapAccountsLamports: parts.swapAccountsLamports.toString(), reserveLamports: parts.reserveLamports.toString() },
      ...(depositMinimum ? { depositMinimum } : {}),
    };
  } catch (error) {
    if (!(error instanceof DexError) || !QUOTE_BLOCKING.has(error.code)) throw error;
    const priced = pool && range;
    return {
      poolId: request.poolId,
      range: priced
        ? meteoraQuotedRange(pool!, range!.lowerBinId, range!.upperBinId)
        : { lowerPrice: 0, upperPrice: 0, units: 0 },
      rangeSide: priced ? meteoraRangeSide(pool!.lbPair.activeId, range!.lowerBinId, range!.upperBinId) : undefined,
      steps: 2,
      rent: { refundableLamports: "0", nonRefundableLamports: "0" },
      platformFeeRaw: "0",
      blockedReason: error.message,
    };
  }
}

async function prepareMeteoraOpen({ deps }: MeteoraAdapterContext, request: OpenRequest, context: StepContext): Promise<StepResult> {
  const d = deps();
  if (context.step === 1) {
    const position = cosignerOf(request);
    const pool = await readMeteoraPool(d, request.poolId);
    const plan = await planMeteoraOpen(d, request, pool, meteoraRequestRange(request, pool));
    const { rent, ...built } = await buildMeteoraSetup(d, plan, request.owner, position);
    return {
      step: 1, of: 2, label: "Create the position account (step 1 of 2)", done: false, planToken: position,
      prepared: { kind: "solana-tx", ...built, cosignRef: position, positionMint: position },
      ...(rent.tokenAccounts.length
        ? { createsTokenAccounts: rent.tokenAccounts.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {}),
    };
  }
  if (context.step === 2) {
    const position = context.planToken ?? request.cosigner;
    if (!position) throw new DexError("INVALID_REQUEST", "Step 2 of 2 needs the position created in step 1.");
    const positionKeyValue = new PublicKey(cosignerOf({ ...request, cosigner: position }));
    const pool = await readMeteoraPool(d, request.poolId);
    // The range comes from the position account step 1 created, not from the request (the price may have moved).
    const existing = assertEmptyOwnedPosition(await d.connection.getAccountInfo(positionKeyValue, "confirmed"), request.owner, request.poolId);
    const plan = await planMeteoraOpen(d, request, pool, { lowerBinId: existing.lowerBinId, upperBinId: existing.upperBinId });
    const built = await buildMeteoraDeposit(d, plan, request.owner, positionKeyValue.toBase58());
    return {
      step: 2, of: 2, label: "Deposit into the position (step 2 of 2)", done: true,
      prepared: { kind: "solana-tx", ...built, positionMint: positionKeyValue.toBase58() },
    };
  }
  throw new DexError("INVALID_REQUEST", `A Meteora open has 2 steps; step ${context.step} does not exist.`);
}

export function buildMeteoraOpenMethods(context: MeteoraAdapterContext): Pick<DexAdapter<MeteoraDlmmNative>, "quoteOpen" | "openRanges" | "prepareOpen"> {
  const { deps } = context;
  const quote = (request: OpenRequest) => quoteMeteoraOpen(context, request);
  const open = (request: OpenRequest, step: StepContext) => prepareMeteoraOpen(context, request, step);

  return {
    quoteOpen: (request: OpenRequest) => guarded(() => quote(request)),
    // On-chain only (pool + both mints): works when the volume / APR feed is down, so opening never depends on it.
    openRanges: (poolId: string) => guarded(async (): Promise<OpenRanges> => {
      const pool = await readMeteoraPool(deps(), poolId);
      // UI Y/X = (1 + binStep / 10_000)^binId * 10^(decimalsX - decimalsY). From the on-chain active bin, never the API.
      const { activeId, binStep } = pool.lbPair;
      const parityUnit = meteoraBinIdAtPrice(1, binStep, pool.decimalsX, pool.decimalsY);
      const onChainPriceBPerA = meteoraBinUiPrice(activeId, binStep, pool.decimalsX, pool.decimalsY);
      let fairPriceBPerA: number | undefined;
      if (isSolHsolMintPair(pool.lbPair.tokenXMint, pool.lbPair.tokenYMint)) {
        try {
          const rate = await readHsolSolExchangeRate({ connection: deps().connection });
          const fair = rate ? lstFairPriceBPerA(pool.lbPair.tokenXMint, pool.lbPair.tokenYMint, rate.solPerHsol) : null;
          if (fair !== null) fairPriceBPerA = fair;
        } catch { /* center on the on-chain price when the official rate is missing */ }
      }
      const centerPrice = openRangeCenterPrice({
        multiplierA: pool.multiplierX,
        multiplierB: pool.multiplierY,
        onChainPriceBPerA,
        ...(fairPriceBPerA !== undefined ? { fairPriceBPerA } : {}),
      });
      const centerUnit = meteoraBinIdAtPrice(centerPrice, binStep, pool.decimalsX, pool.decimalsY);
      return { poolId, decimals: { [pool.lbPair.tokenXMint]: pool.decimalsX, [pool.lbPair.tokenYMint]: pool.decimalsY }, presets: meteoraOpenPresets(pool), parityUnit, centerUnit, currentUnit: activeId };
    }),
    prepareOpen: (request: OpenRequest, context: StepContext) => guarded(() => open(request, context)),
  };
}
