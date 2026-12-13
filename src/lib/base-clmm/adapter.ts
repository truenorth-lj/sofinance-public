import { getAddress } from "viem";
import {
  basePoolById, BASE_RANGE_PRESETS, displayToken, planCollect, planCompound, planDeposit, planWithdraw,
  NATIVE_ETH, tickBand, WETH, type BasePool, type BaseVenueId, type QuotedHop,
} from "@sofinance/engine/protocols/base-cl";
import { parseRhcFeeRecipient, RHC_FEE_WALLET_ENV } from "@sofinance/engine/protocols/uniswap-v4/fee-recipient";
import type { DexAdapter, DexDepositInput, OpenQuote, OpenRequest, StepContext, StepResult } from "@/lib/dex/adapter";
import { DexError, DexUnsupportedError } from "@/lib/dex/errors";
import { bpsFeeStrategy } from "@/lib/dex/fees";
import type { DexDescriptor } from "@/lib/dex/types";
import { positionKey, type PositionKey, type UnifiedPosition } from "@/lib/unified-positions/model";
import { centerTickFromCloses, readBaseHourlyCloses } from "./history";
import type { BaseHolding } from "./holding";
import { readBasePoolState } from "./pool-state";
import { quoteDepositHops } from "./route";

const ADD_SLIPPAGE_BPS = 50;

const ACCEPTED = "Deposit one of this pool's tokens, or ETH, WETH, USDC or USDT.";

export type BaseHoldings = {
  listHoldings(owner: string): Promise<BaseHolding[]>;
  readHolding(tokenId: string): Promise<BaseHolding | null>;
};

export function createBaseClmmAdapter(descriptor: DexDescriptor, holdings: BaseHoldings): DexAdapter {
  const venue = descriptor.id as BaseVenueId;
  const fees = bpsFeeStrategy(descriptor.meta.feePolicy);

  function poolOf(poolId: string): BasePool | null {
    const pool = basePoolById(poolId);
    return pool && pool.venue === venue ? pool : null;
  }

  function feeRecipient() {
    return parseRhcFeeRecipient(process.env[RHC_FEE_WALLET_ENV]);
  }

  async function resolveRange(pool: BasePool, request: OpenRequest): Promise<{ tickLower: number; tickUpper: number } | null> {
    if (request.range.kind === "preset") {
      const presetId = request.range.presetId;
      const preset = BASE_RANGE_PRESETS.find((item) => item.id === presetId);
      if (!preset) return null;
      const state = await readBasePoolState(pool);
      const closes = await readBaseHourlyCloses(pool).catch(() => []);
      const center = centerTickFromCloses(pool, state.tick, closes, Math.floor(Date.now() / 1000));
      return tickBand(center, pool.tickSpacing, preset.steps);
    }
    const { lower, upper } = request.range;
    const { min, max } = descriptor.meta.rangeUnitBounds;
    if (!Number.isInteger(lower) || !Number.isInteger(upper) || lower >= upper || lower < min || upper > max) return null;
    if (lower % pool.tickSpacing !== 0 || upper % pool.tickSpacing !== 0) return null;
    return { tickLower: lower, tickUpper: upper };
  }

  async function quoteFor(pool: BasePool, request: OpenRequest, range: { tickLower: number; tickUpper: number }): Promise<OpenQuote> {
    const plan = await depositPlan(pool, request.owner, request.input.token, request.input.amountRaw, range, request.slippageBps);
    return {
      poolId: pool.poolId,
      range: {
        lowerPrice: tickPrice(range.tickLower, pool),
        upperPrice: tickPrice(range.tickUpper, pool),
        units: range.tickUpper - range.tickLower,
        tickLower: range.tickLower,
        tickUpper: range.tickUpper,
      },
      rangeSide: pool.tickCurrent < range.tickLower ? "below" : pool.tickCurrent >= range.tickUpper ? "above" : "inside",
      steps: plan.calls.length,
      rent: null,
      platformFeeRaw: plan.platformFeeRaw.toString(),
    };
  }

  function toPosition(holding: BaseHolding): UnifiedPosition | null {
    const pool = poolOf(holding.poolId);
    if (!pool) return null;
    const tokenA = displayToken(pool, "A");
    const tokenB = displayToken(pool, "B");
    const current = pool.tickCurrent;
    const status = current < holding.tickLower ? "below" : current >= holding.tickUpper ? "above" : "in";
    const id = holding.tokenId;
    return {
      key: positionKey(descriptor.id as UnifiedPosition["source"], id),
      source: descriptor.id as UnifiedPosition["source"],
      chain: "base",
      nativeId: id,
      poolId: pool.poolId,
      tokenA: { id: tokenA.address, symbol: tokenA.symbol, decimals: tokenA.decimals },
      tokenB: { id: tokenB.address, symbol: tokenB.symbol, decimals: tokenB.decimals },
      range: { mode: "tick", tickLower: holding.tickLower, tickUpper: holding.tickUpper, currentTick: current },
      rangeStatus: status,
      liquidity: holding.liquidity,
      holdings: {
        liquidityRaw: { a: "0", b: "0" },
        unclaimedFeesRaw: { a: holding.owed0, b: holding.owed1 },
      },
      native: holding,
    };
  }

  async function owned(key: PositionKey, owner: string): Promise<BaseHolding> {
    const tokenId = key.slice(descriptor.id.length + 1);
    const holding = await holdings.readHolding(tokenId);
    if (!holding || holding.owner.toLowerCase() !== owner.toLowerCase() || !poolOf(holding.poolId)) {
      throw new DexError("POSITION_NOT_FOUND", "This position belongs to another wallet.");
    }
    return holding;
  }

  function stepOf(calls: { to: `0x${string}`; data: `0x${string}`; value: string; label: string }[], context: StepContext): StepResult {
    const call = calls[context.step - 1];
    if (!call || context.step < 1) throw new DexError("INVALID_REQUEST", "That step is not part of this transaction.");
    return {
      step: context.step,
      of: calls.length,
      label: call.label,
      done: context.step === calls.length,
      prepared: { kind: "evm-tx", chainId: 8453, to: call.to, data: call.data, value: call.value },
    };
  }

  async function depositPlan(pool: BasePool, owner: string, token: string, amountRaw: string, range: { tickLower: number; tickUpper: number }, slippageBps: number, tokenId?: bigint) {
    let amount: bigint;
    try { amount = BigInt(amountRaw); } catch { throw new DexError("INVALID_REQUEST", "Amount must be a whole number of token units."); }
    if (amount <= 0n) throw new DexError("INVALID_REQUEST", "Amount must be greater than zero.");
    let state;
    try { state = await readBasePoolState(pool); }
    catch { throw new DexError("UPSTREAM", "The pool price could not be read. Try again in a moment."); }
    const asPool = asAddress(token) === NATIVE_ETH ? WETH : asAddress(token);
    const poolToken = asPool === pool.token0.address || asPool === pool.token1.address;
    let hops: QuotedHop[] | undefined;
    if (!poolToken) {
      try { hops = await quoteDepositHops(pool, asAddress(token), amount); }
      catch { throw new DexError("UPSTREAM", "This deposit could not be quoted. Try again in a moment."); }
    }
    try {
      return planDeposit({
        pool, owner: asAddress(owner), token, amountRaw: amount, ...range, tokenId, hops,
        tickCurrent: state.tick, sqrtPriceX96: state.sqrtPriceX96, slippageBps,
        feeRecipient: feeRecipient(), nowSeconds: Math.floor(Date.now() / 1000),
      });
    } catch (error) {
      if (error instanceof DexError) throw error;
      const message = error instanceof Error ? error.message : "This deposit could not be prepared.";
      if (/fee wallet/i.test(message)) throw new DexError("MISCONFIGURED", "The fee wallet is not configured.");
      if (/quote/i.test(message)) throw new DexError("UPSTREAM", "This deposit could not be quoted. Try again in a moment.");
      throw new DexError("INVALID_REQUEST", message);
    }
  }

  return {
    descriptor,
    fees,
    async listPositions(owner) {
      const rows = await holdings.listHoldings(owner);
      return rows.flatMap((row) => {
        const position = row.owner.toLowerCase() === owner.toLowerCase() ? toPosition(row) : null;
        return position ? [position] : [];
      });
    },
    async readPosition(key) {
      const tokenId = key.slice(descriptor.id.length + 1);
      const holding = await holdings.readHolding(tokenId);
      return holding ? toPosition(holding) : null;
    },
    async performance(key) {
      return {
        key, depositedUsd: null, withdrawnUsd: null, feesClaimedUsd: null, feesUnclaimedUsd: null,
        currentValueUsd: null, pnlUsd: null, partial: true,
      };
    },
    async quoteOpen(request) {
      const pool = poolOf(request.poolId);
      if (!pool) return blocked(request.poolId, "This pool is not listed.");
      const range = await resolveRange(pool, request);
      if (!range) return blocked(pool.poolId, "This range is not available.");
      if (!/^\d+$/.test(request.input.amountRaw) || BigInt(request.input.amountRaw) <= 0n) return blocked(pool.poolId, "Amount must be greater than zero.");
      if (!accepted(pool, request.input.token)) return blocked(pool.poolId, ACCEPTED);
      try {
        return await quoteFor(pool, request, range);
      } catch (error) {
        if (error instanceof DexError && (error.code === "UPSTREAM" || error.code === "MISCONFIGURED")) return blocked(pool.poolId, error.message);
        const message = error instanceof Error && /fee wallet/i.test(error.message) ? "The fee wallet is not configured." : ACCEPTED;
        return blocked(pool.poolId, message);
      }
    },
    async openRanges(poolId) {
      const pool = poolOf(poolId);
      if (!pool) throw new DexError("INVALID_REQUEST", "This pool is not listed.");
      let state;
      try { state = await readBasePoolState(pool); }
      catch { throw new DexError("UPSTREAM", "The pool price could not be read. Try again in a moment."); }
      const closes = await readBaseHourlyCloses(pool).catch(() => []);
      const center = centerTickFromCloses(pool, state.tick, closes, Math.floor(Date.now() / 1000));
      const presets = BASE_RANGE_PRESETS.map((preset) => {
        const band = tickBand(center, pool.tickSpacing, preset.steps);
        return {
          id: preset.id,
          lowerUnit: band.tickLower,
          upperUnit: band.tickUpper,
          units: band.tickUpper - band.tickLower,
          priceLower: tickPrice(band.tickLower, pool),
          priceUpper: tickPrice(band.tickUpper, pool),
        };
      });
      return {
        poolId: pool.poolId,
        decimals: { [pool.token0.address]: pool.token0.decimals, [pool.token1.address]: pool.token1.decimals },
        presets,
        currentUnit: state.tick,
        centerUnit: center,
      };
    },
    async previewWithdraw() {
      return { outputs: [], platformFeeRaw: "0" };
    },
    async prepareOpen(request, context) {
      const pool = poolOf(request.poolId);
      const range = pool ? await resolveRange(pool, request) : null;
      if (!pool || !range || !accepted(pool, request.input.token)) throw new DexError("INPUT_TOKEN_UNSUPPORTED", ACCEPTED);
      const plan = await depositPlan(pool, request.owner, request.input.token, request.input.amountRaw, range, request.slippageBps);
      return stepOf(plan.calls, context);
    },
    async prepareAdd(key, owner, input, context) {
      const holding = await owned(key, owner);
      const pool = poolOf(holding.poolId)!;
      if (!accepted(pool, input.token)) throw new DexError("INPUT_TOKEN_UNSUPPORTED", ACCEPTED);
      const plan = await depositPlan(pool, owner, input.token, input.amountRaw, { tickLower: holding.tickLower, tickUpper: holding.tickUpper }, ADD_SLIPPAGE_BPS, BigInt(holding.tokenId));
      return stepOf(plan.calls, context);
    },
    async quoteAdd(key, owner, input: DexDepositInput) {
      await owned(key, owner);
      if (!/^\d+$/.test(input.amountRaw) || BigInt(input.amountRaw) <= 0n) throw new DexError("INVALID_REQUEST", "Amount must be greater than zero.");
      return {};
    },
    async prepareWithdraw(key, owner, request, context) {
      if (request.output !== "pool-tokens") throw new DexUnsupportedError("This pool pays out its own two tokens.");
      const holding = await owned(key, owner);
      const pool = poolOf(holding.poolId)!;
      const liquidity = BigInt(holding.liquidity);
      const remove = request.fraction >= 1 ? liquidity : (liquidity * BigInt(Math.floor(request.fraction * 10_000))) / 10_000n;
      if (remove <= 0n) throw new DexError("INVALID_REQUEST", "Amount must be greater than zero.");
      const state = await readBasePoolState(pool);
      const calls = planWithdraw({
        pool, owner: asAddress(owner), tokenId: BigInt(holding.tokenId), liquidity: remove,
        full: request.fraction >= 1, tickLower: holding.tickLower, tickUpper: holding.tickUpper,
        sqrtPriceX96: state.sqrtPriceX96, slippageBps: ADD_SLIPPAGE_BPS, nowSeconds: Math.floor(Date.now() / 1000),
      });
      return stepOf(calls, context);
    },
    async prepareClaim(key, owner, context) {
      const holding = await owned(key, owner);
      const pool = poolOf(holding.poolId)!;
      const calls = planCollect({ pool, owner: asAddress(owner), tokenId: BigInt(holding.tokenId), nowSeconds: Math.floor(Date.now() / 1000) });
      return stepOf(calls, context);
    },
    async prepareCompound(key, owner, context) {
      const holding = await owned(key, owner);
      const pool = poolOf(holding.poolId)!;
      const state = await readBasePoolState(pool);
      const calls = planCompound({
        pool, owner: asAddress(owner), tokenId: BigInt(holding.tokenId),
        amount0: BigInt(holding.owed0), amount1: BigInt(holding.owed1),
        tickLower: holding.tickLower, tickUpper: holding.tickUpper,
        sqrtPriceX96: state.sqrtPriceX96, slippageBps: ADD_SLIPPAGE_BPS, nowSeconds: Math.floor(Date.now() / 1000),
      });
      return stepOf(calls, context);
    },
  };
}

function accepted(pool: BasePool, token: string): boolean {
  let address: `0x${string}`;
  try { address = getAddress(token as `0x${string}`); } catch { return false; }
  const extras = new Set([
    "0x0000000000000000000000000000000000000000",
    "0x4200000000000000000000000000000000000006",
    "0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913",
    "0xfde4C96c8593536E31F229EA8f37b2ADa2699bb2",
  ].map((item) => getAddress(item as `0x${string}`)));
  return address === pool.token0.address || address === pool.token1.address || extras.has(address);
}

function asAddress(value: string) {
  return getAddress(value as `0x${string}`);
}

function tickPrice(tick: number, pool: BasePool): number {
  const raw = Math.exp(tick * Math.log(1.0001)) * 10 ** (pool.token0.decimals - pool.token1.decimals);
  return Number.isFinite(raw) && raw > 0 ? raw : 0;
}

function blocked(poolId: string, reason: string): OpenQuote {
  return { poolId, range: { lowerPrice: 0, upperPrice: 0, units: 0 }, steps: 2, rent: null, platformFeeRaw: "0", blockedReason: reason };
}
