import "@/lib/engine-host";
import "server-only";

import { PublicKey, type Connection } from "@solana/web3.js";
import { SLIPPAGE_BPS } from "@sofinance/engine/ids";
import { rpcConnection } from "@sofinance/engine/rpc";
import { isJupiterUpstreamError, asJupiterUserError } from "@sofinance/engine/jupiter";
import { readSwapFeeConfig, type SwapFeeConfig } from "@sofinance/engine/swap/fee";
import { priceAtTick } from "@/lib/unified-positions/range";
import { positionKey, type PositionKey, type RangeStatus, type UnifiedPosition } from "@/lib/unified-positions/model";
import type { DexAdapter, DexDepositInput, OpenQuote, OpenRanges, OpenRequest, PerformanceReadOptions, PositionPerformance, StepContext, StepResult, WithdrawRequest } from "../adapter";
import { withSharedAccountReads } from "@/lib/portfolio/account-batch";
import type { DexDescriptor, FeePolicy } from "../types";
import { depositIntermediateRentAllowance } from "../solana-step.server";
import { DexError, DexUnsupportedError } from "../errors";
import { bpsFeeStrategy } from "../fees";
import { byrealClmmDescriptor } from "./descriptor";
import { byrealRangeSide } from "@sofinance/engine/protocols/byreal/amounts";
import { isByrealPersonalPosition, decodeByrealPersonalPosition } from "@sofinance/engine/protocols/byreal/layout";
import { byrealPersonalPositionPda } from "@sofinance/engine/protocols/byreal/pda";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { byrealPositionAmounts, byrealPositionSide, listByrealPositions, readByrealUncollectedFees, type ByrealPositionRow } from "./positions.server";
import {
  buildByrealCloseRefund, buildByrealDeposit, buildByrealSetup, byrealOpenPresets, byrealOpenRent, byrealRequestRange,
  ownerTokenAccountsExist, planByrealDeposit, readByrealPool, readOwnedByrealPosition, type ByrealOpenDeps, type ByrealPoolSnapshot,
} from "./open.server";
import { solanaOpenSolParts } from "../solana-open.server";
import { buildByrealAdd, buildByrealWithdraw } from "./manage.server";
import { buildByrealClaim, buildByrealCompound } from "./harvest.server";
import { getByrealPositionPerformance, type ByrealPerformanceOptions } from "./position-reads.server";
import { positionPerformanceOf } from "../performance-report";

type ByrealClmmNative = {
  positionMint: string; positionAccount: string; poolId: string; mintA: string; mintB: string;
  tickLower: number; tickUpper: number; tickCurrent: number; tickSpacing: number; liquidity: string;
};

type ByrealAdapterOptions = {
  connection?: () => Connection;
  feeConfig?: () => SwapFeeConfig;
  /** Reads a position's performance report (default `getByrealPositionPerformance`: chain history + Jupiter prices). */
  readPerformance?: typeof getByrealPositionPerformance;
  descriptor?: DexDescriptor;
  feePolicy?: FeePolicy;
};

const QUOTE_BLOCKING = new Set(["UNSUPPORTED", "TOKEN_RESTRICTED", "RANGE_UNSUPPORTED", "INPUT_TOKEN_UNSUPPORTED"]);
const SOURCE = byrealClmmDescriptor.id;
const KEY_PREFIX = `${SOURCE}:`;
const STATUS: Record<"inside" | "below" | "above", RangeStatus> = { inside: "in", below: "below", above: "above" };

const scrub = (message: string) => message.replace(/\b[a-z][a-z0-9+.-]*:\/\/\S+/gi, "[endpoint]");

function toDexError(error: unknown): unknown {
  if (error instanceof DexError) return error;
  if (error instanceof Error && error.name === "JupiterRelayMissingError") return error;
  if (error instanceof Error && error.name === "SwapFeeAccountMissingError") return new DexError("INPUT_TOKEN_UNSUPPORTED", error.message);
  if (isJupiterUpstreamError(error)) return new DexError("UPSTREAM", asJupiterUserError(error).message);
  const message = error instanceof Error ? error.message : String(error);
  return new DexError("UPSTREAM", scrub(`The Byreal request could not be completed: ${message}`));
}

async function guarded<T>(run: () => Promise<T>): Promise<T> {
  try {
    return await run();
  } catch (error) {
    throw toDexError(error);
  }
}

function nativeIdOf(key: PositionKey) {
  if (!key.startsWith(KEY_PREFIX)) throw new DexError("INVALID_REQUEST", "That position key is not a Byreal position.");
  try {
    return new PublicKey(key.slice(KEY_PREFIX.length)).toBase58();
  } catch {
    throw new DexError("INVALID_REQUEST", "That Byreal position key is not a valid Solana address.");
  }
}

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

function unified(row: ByrealPositionRow, pool: ByrealPoolSnapshot, fees: { a: bigint; b: bigint }): UnifiedPosition<ByrealClmmNative> {
  const price = (tick: number) => priceAtTick(tick, pool.state.decimals0, pool.state.decimals1);
  const amounts = byrealPositionAmounts(row.position, pool.state.sqrtPriceX64);
  const native: ByrealClmmNative = {
    positionMint: row.positionMint, positionAccount: row.positionAccount, poolId: pool.poolId,
    mintA: pool.state.mint0, mintB: pool.state.mint1, tickLower: row.position.tickLower, tickUpper: row.position.tickUpper,
    tickCurrent: pool.state.tickCurrent, tickSpacing: pool.state.tickSpacing, liquidity: row.position.liquidity.toString(),
  };
  return {
    key: positionKey(SOURCE, row.positionMint), source: SOURCE, chain: "solana", nativeId: row.positionMint, poolId: pool.poolId,
    tokenA: { id: pool.state.mint0, symbol: pool.spec.symbolA, decimals: pool.state.decimals0 },
    tokenB: { id: pool.state.mint1, symbol: pool.spec.symbolB, decimals: pool.state.decimals1 },
    range: { mode: "price", lower: price(row.position.tickLower), upper: price(row.position.tickUpper), current: price(pool.state.tickCurrent) },
    rangeStatus: STATUS[byrealPositionSide(row.position, pool.state.sqrtPriceX64)],
    liquidity: native.liquidity,
    holdings: {
      liquidityRaw: { a: amounts.amount0.toString(), b: amounts.amount1.toString() },
      unclaimedFeesRaw: { a: fees.a.toString(), b: fees.b.toString() },
    },
    native,
  };
}

const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);
const createdList = (items: { mint: string; rentLamports: bigint }[]) =>
  (items.length ? { createsTokenAccounts: items.map((item) => ({ mint: item.mint, rentLamports: item.rentLamports.toString() })) } : {});

export function createByrealClmmAdapter(options: ByrealAdapterOptions = {}): DexAdapter<ByrealClmmNative> {
  const descriptor = options.descriptor ?? byrealClmmDescriptor;
  const connectionOf = () => (options.connection ?? rpcConnection)();
  const fees = bpsFeeStrategy(options.feePolicy ?? descriptor.meta.feePolicy);
  const allowed = (capability: { supported: boolean }) => (capability.supported ? Promise.resolve() : Promise.reject(new DexUnsupportedError()));
  const caps = descriptor.capabilities;
  const deps = (): ByrealOpenDeps => ({ connection: connectionOf(), fees, feeConfig: options.feeConfig ?? readSwapFeeConfig });

  async function quote(request: OpenRequest): Promise<OpenQuote> {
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

  async function open(request: OpenRequest, context: StepContext): Promise<StepResult> {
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

  return Object.freeze({
    descriptor,
    fees,
    listPositions: (owner: string) => guarded(async () => {
      const connection = connectionOf();
      const rows = await listByrealPositions(owner, connection);
      const pools = new Map<string, ByrealPoolSnapshot>();
      const out = [];
      for (const row of rows) {
        const pool = pools.get(row.position.poolId) ?? await readByrealPool(deps(), row.position.poolId);
        pools.set(row.position.poolId, pool);
        out.push(unified(row, pool, await readByrealUncollectedFees(connection, pool, row.position)));
      }
      return out;
    }),
    readPosition: (key: PositionKey) => guarded(async () => {
      const mint = nativeIdOf(key);
      const connection = connectionOf();
      const address = byrealPersonalPositionPda(new PublicKey(mint));
      const info = await connection.getAccountInfo(address, "confirmed");
      if (!info || info.owner.toBase58() !== BYREAL_CLMM_PROGRAM_ID || !isByrealPersonalPosition(info.data)) return null;
      const position = decodeByrealPersonalPosition(info.data);
      if (position.nftMint !== mint) return null;
      const pool = await readByrealPool(deps(), position.poolId);
      return unified({ positionMint: mint, positionAccount: address.toBase58(), position }, pool, await readByrealUncollectedFees(connection, pool, position));
    }),
    // The same report as MCP `position_get_performance` (cashflows from the position's own history, current prices).
    performance: (key: PositionKey, readOptions?: PerformanceReadOptions) => guarded(async (): Promise<PositionPerformance> => {
      const id = nativeIdOf(key);
      const connection = options.connection?.() ?? (readOptions?.accountReads
        ? withSharedAccountReads(readOptions.accountReads, rpcConnection(undefined, readOptions.signal ? { signal: readOptions.signal } : undefined), readOptions.signal)
        : undefined);
      const report = await (options.readPerformance ?? getByrealPositionPerformance)(id, {
        ...(connection ? { connection: connection as unknown as NonNullable<ByrealPerformanceOptions["connection"]> } : {}),
      });
      if (!report) throw new DexError("POSITION_NOT_FOUND", "No Byreal position exists for that NFT.");
      return positionPerformanceOf(key, report);
    }),
    quoteOpen: (request: OpenRequest) => allowed(caps.open).then(() => guarded(() => quote(request))),
    openRanges: (poolId: string) => allowed(caps.open).then(() => guarded(async (): Promise<OpenRanges> => {
      const pool = await readByrealPool(deps(), poolId);
      return {
        poolId, decimals: { [pool.state.mint0]: pool.state.decimals0, [pool.state.mint1]: pool.state.decimals1 },
        presets: byrealOpenPresets(pool), currentUnit: pool.state.tickCurrent,
      };
    })),
    previewWithdraw: () => Promise.reject(new DexUnsupportedError()),
    prepareOpen: (request: OpenRequest, context: StepContext) => allowed(caps.open).then(() => guarded(() => open(request, context))),
    quoteAdd: (key: PositionKey, owner: string, input: DexDepositInput) => allowed(caps.deposit).then(() => guarded(async () => {
      const mint = nativeIdOf(key);
      const d = deps();
      const owned = await readOwnedByrealPosition(d.connection, mint, owner, null);
      const pool = await readByrealPool(d, owned.position.poolId);
      await planByrealDeposit(d, { owner, input, slippageBps: SLIPPAGE_BPS }, pool, { tickLower: owned.position.tickLower, tickUpper: owned.position.tickUpper }, "add");
      return {};
    })),
    prepareAdd: (key: PositionKey, owner: string, input: DexDepositInput, context: StepContext) => allowed(caps.deposit).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Adding to a Byreal position is a single step.");
      const { createdTokenAccounts, ...built } = await buildByrealAdd(deps(), nativeIdOf(key), owner, input);
      return { step: 1, of: 1, label: "Add to the position", done: true, prepared: { kind: "solana-tx", ...built, positionMint: nativeIdOf(key) }, ...createdList(createdTokenAccounts) };
    })),
    prepareWithdraw: (key: PositionKey, owner: string, request: WithdrawRequest, context: StepContext) => allowed(caps.withdraw).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "A Byreal withdraw is a single step.");
      const built = await buildByrealWithdraw(deps(), nativeIdOf(key), owner, request);
      const label = built.full
        ? `Withdraw everything and close the position. Accrued pool fees are sent with the tokens. Its rent (about ${solText(built.rentRefundLamports)} SOL) comes back to your wallet.`
        : `Withdraw ${(built.bps / 100).toLocaleString("en-US", { maximumFractionDigits: 2 })}% of the position. Accrued pool fees are sent to your wallet with the tokens.`;
      return { step: 1, of: 1, label, done: true, ...createdList(built.createdTokenAccounts), prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint: nativeIdOf(key) } };
    })),
    prepareClaim: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.claim).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "A Byreal claim is a single step.");
      const positionMint = nativeIdOf(key);
      const { createdTokenAccounts, ...built } = await buildByrealClaim(deps(), positionMint, owner);
      return { step: 1, of: 1, label: "Claim unclaimed fees to your wallet", done: true, prepared: { kind: "solana-tx", ...built, positionMint }, ...createdList(createdTokenAccounts) };
    })),
    prepareCompound: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.compound).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "A Byreal compound is a single step.");
      const positionMint = nativeIdOf(key);
      const built = await buildByrealCompound(deps(), positionMint, owner);
      const label = built.swap
        ? "Claim the position's fees, swap part of them so they match the range, and add them back into it."
        : "Claim the position's fees and add them back into it.";
      return {
        step: 1, of: 1, label, done: true, walletLamports: built.walletLamports.toString(), ...createdList(built.createdTokenAccounts),
        prepared: { kind: "solana-tx", transaction: built.transaction, lastValidBlockHeight: built.lastValidBlockHeight, positionMint },
      };
    })),
    prepareRecovery: (key: PositionKey, owner: string, context: StepContext) => allowed(caps.open).then(() => guarded(async (): Promise<StepResult> => {
      if (context.step !== 1) throw new DexError("INVALID_REQUEST", "Closing an empty Byreal position is a single step.");
      const built = await buildByrealCloseRefund(deps(), nativeIdOf(key), owner);
      return { step: 1, of: 1, label: "Close the empty position and get its rent back", done: true, prepared: { kind: "solana-tx", ...built, positionMint: nativeIdOf(key) } };
    })),
  } satisfies DexAdapter<ByrealClmmNative>);
}
