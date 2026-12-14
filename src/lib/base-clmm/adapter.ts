import { getAddress } from "viem";
import {
  basePoolById, BASE_RANGE_PRESETS, depositTargets, displayToken, planCollect, planCompound, planDeposit, planWithdraw,
  platformFeeRaw, NATIVE_ETH, tickBand, WETH, type BasePool, type BaseVenueId, type DepositRoute, type QuotedHop,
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
    const planned = await depositPlan(pool, request.owner, request.input.token, request.input.amountRaw, range, request.slippageBps);
    const current = planned.tick;
    return {
      poolId: pool.poolId,
      range: {
        lowerPrice: tickPrice(range.tickLower, pool),
        upperPrice: tickPrice(range.tickUpper, pool),
        units: range.tickUpper - range.tickLower,
        tickLower: range.tickLower,
        tickUpper: range.tickUpper,
      },
      rangeSide: current < range.tickLower ? "below" : current >= range.tickUpper ? "above" : "inside",
      steps: planned.plan.calls.length,
      rent: null,
      platformFeeRaw: planned.plan.platformFeeRaw.toString(),
    };
  }

  const liveTicks = new Map<string, Promise<number>>();
  function liveTick(pool: BasePool): Promise<number> {
    const hit = liveTicks.get(pool.poolId);
    if (hit) return hit;
    const read = readBasePoolState(pool).then((state) => state.tick);
    liveTicks.set(pool.poolId, read);
    return read;
  }

  async function toPosition(holding: BaseHolding): Promise<UnifiedPosition | null> {
    const pool = poolOf(holding.poolId);
    if (!pool) return null;
    const tokenA = displayToken(pool, "A");
    const tokenB = displayToken(pool, "B");
    const current = await liveTick(pool);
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

  async function depositPlan(pool: BasePool, owner: string, token: string, amountRaw: string, range: { tickLower: number; tickUpper: number }, slippageBps: number, tokenId?: bigint, pinned?: OpenPin | null) {
    let amount: bigint;
    try { amount = BigInt(amountRaw); } catch { throw new DexError("INVALID_REQUEST", "Amount must be a whole number of token units."); }
    if (amount <= 0n) throw new DexError("INVALID_REQUEST", "Amount must be greater than zero.");
    if (pinned && (pinned.amount !== amountRaw || asAddress(pinned.token) !== asAddress(token) || pinned.lower !== range.tickLower || pinned.upper !== range.tickUpper)) {
      throw new DexError("INVALID_REQUEST", "This open changed while it was being signed. Start again.");
    }
    let state: { tick: number; sqrtPriceX96: bigint };
    if (pinned) state = { tick: pinned.tick, sqrtPriceX96: BigInt(pinned.sqrt) };
    else {
      try { state = await readBasePoolState(pool); }
      catch { throw new DexError("UPSTREAM", "The pool price could not be read. Try again in a moment."); }
    }
    const asPool = asAddress(token) === NATIVE_ETH ? WETH : asAddress(token);
    const poolToken = asPool === pool.token0.address || asPool === pool.token1.address;
    let routes: DepositRoute[] | undefined;
    if (!poolToken) {
      if (pinned) routes = decodeRoutes(pinned);
      else {
        try { routes = await quoteRoutes(pool, asAddress(token), amount, range, slippageBps, state.sqrtPriceX96); }
        catch (error) {
          if (error instanceof DexError) throw error;
          throw new DexError("UPSTREAM", "This deposit could not be quoted. Try again in a moment.");
        }
      }
    }
    try {
      const plan = planDeposit({
        pool, owner: asAddress(owner), token, amountRaw: amount, ...range, tokenId, routes,
        tickCurrent: state.tick, sqrtPriceX96: state.sqrtPriceX96, slippageBps,
        feeRecipient: feeRecipient(), nowSeconds: Math.floor(Date.now() / 1000),
      });
      const pin: OpenPin = pinned ?? {
        tick: state.tick, sqrt: state.sqrtPriceX96.toString(), amount: amountRaw, token: asAddress(token),
        lower: range.tickLower, upper: range.tickUpper,
        routes: routes?.map((route) => ({
          amountIn: route.amountIn.toString(),
          hops: route.hops.map((hop) => ({
            tokenIn: hop.tokenIn, tokenOut: hop.tokenOut, venue: hop.venue, feeOrSpacing: hop.feeOrSpacing, amountOut: hop.amountOut.toString(),
          })),
        })),
      };
      return { plan, tick: state.tick, pin };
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
      const positions = await Promise.all(rows.map(async (row) => {
        if (row.owner.toLowerCase() !== owner.toLowerCase()) return null;
        return toPosition(row);
      }));
      return positions.flatMap((position) => position ? [position] : []);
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
      const planned = await depositPlan(pool, request.owner, request.input.token, request.input.amountRaw, range, request.slippageBps, undefined, pinFor(context));
      return { ...stepOf(planned.plan.calls, context), planToken: context.planToken ?? encodePin(planned.pin) };
    },
    async prepareAdd(key, owner, input, context) {
      const holding = await owned(key, owner);
      const pool = poolOf(holding.poolId)!;
      if (!accepted(pool, input.token)) throw new DexError("INPUT_TOKEN_UNSUPPORTED", ACCEPTED);
      const planned = await depositPlan(pool, owner, input.token, input.amountRaw, { tickLower: holding.tickLower, tickUpper: holding.tickUpper }, ADD_SLIPPAGE_BPS, BigInt(holding.tokenId), pinFor(context));
      return { ...stepOf(planned.plan.calls, context), planToken: context.planToken ?? encodePin(planned.pin) };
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
      const pinned = compoundPinFor(context);
      const tokenId = key.slice(descriptor.id.length + 1);
      if (pinned) {
        if (pinned.tokenId !== tokenId || pinned.owner.toLowerCase() !== owner.toLowerCase()) {
          throw new DexError("INVALID_REQUEST", COMPOUND_CHANGED);
        }
        const pool = poolOf(pinned.poolId);
        if (!pool) throw new DexError("INVALID_REQUEST", COMPOUND_CHANGED);
        const calls = compoundCalls(pool, owner, pinned);
        return { ...stepOf(calls, context), planToken: context.planToken };
      }
      const holding = await owned(key, owner);
      const pool = poolOf(holding.poolId)!;
      let state;
      try { state = await readBasePoolState(pool); }
      catch { throw new DexError("UPSTREAM", "The pool price could not be read. Try again in a moment."); }
      const pin: CompoundPin = {
        kind: "compound", tokenId: holding.tokenId, poolId: holding.poolId, owner: asAddress(owner),
        amount0: holding.owed0, amount1: holding.owed1, sqrt: state.sqrtPriceX96.toString(), tick: state.tick,
        lower: holding.tickLower, upper: holding.tickUpper,
      };
      const calls = compoundCalls(pool, owner, pin);
      return { ...stepOf(calls, context), planToken: encodeJson(pin) };
    },
  };
}

type PinnedHop = { tokenIn: string; tokenOut: string; venue: QuotedHop["venue"]; feeOrSpacing: number; amountOut: string };
type OpenPin = {
  tick: number;
  sqrt: string;
  amount: string;
  token: string;
  lower: number;
  upper: number;
  routes?: { amountIn: string; hops: PinnedHop[] }[];
};

const PLAN_CHANGED = "This open changed while it was being signed. Start again.";

function pinFor(context: StepContext): OpenPin | null {
  if (!context.planToken) {
    if (context.step > 1) throw new DexError("INVALID_REQUEST", PLAN_CHANGED);
    return null;
  }
  const pin = decodePin(context.planToken);
  if (!pin) throw new DexError("INVALID_REQUEST", PLAN_CHANGED);
  return pin;
}

function encodePin(pin: OpenPin): string {
  return encodeJson(pin);
}

function encodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

type CompoundPin = {
  kind: "compound";
  tokenId: string;
  poolId: string;
  owner: string;
  amount0: string;
  amount1: string;
  sqrt: string;
  tick: number;
  lower: number;
  upper: number;
};

const COMPOUND_CHANGED = "This compound changed while it was being signed. Start again.";

function compoundPinFor(context: StepContext): CompoundPin | null {
  if (!context.planToken) {
    if (context.step > 1) throw new DexError("INVALID_REQUEST", COMPOUND_CHANGED);
    return null;
  }
  const pin = decodeCompoundPin(context.planToken);
  if (!pin) throw new DexError("INVALID_REQUEST", COMPOUND_CHANGED);
  return pin;
}

function decodeCompoundPin(token: string): CompoundPin | null {
  try {
    const parsed = JSON.parse(Buffer.from(token, "base64url").toString("utf8")) as CompoundPin;
    if (parsed.kind !== "compound" || typeof parsed.tokenId !== "string" || typeof parsed.poolId !== "string") return null;
    if (typeof parsed.owner !== "string" || !/^\d+$/.test(parsed.amount0) || !/^\d+$/.test(parsed.amount1)) return null;
    if (!/^\d+$/.test(parsed.sqrt) || !Number.isInteger(parsed.tick) || !Number.isInteger(parsed.lower) || !Number.isInteger(parsed.upper)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function compoundCalls(pool: BasePool, owner: string, pin: CompoundPin) {
  return planCompound({
    pool, owner: asAddress(owner), tokenId: BigInt(pin.tokenId),
    amount0: BigInt(pin.amount0), amount1: BigInt(pin.amount1),
    tickLower: pin.lower, tickUpper: pin.upper, sqrtPriceX96: BigInt(pin.sqrt),
    slippageBps: ADD_SLIPPAGE_BPS, nowSeconds: Math.floor(Date.now() / 1000),
  });
}

function decodePin(token: string): OpenPin | null {
  try {
    const parsed = JSON.parse(Buffer.from(token, "base64url").toString("utf8")) as OpenPin;
    if (!Number.isInteger(parsed.tick) || typeof parsed.sqrt !== "string" || typeof parsed.amount !== "string") return null;
    if (typeof parsed.token !== "string" || !Number.isInteger(parsed.lower) || !Number.isInteger(parsed.upper)) return null;
    return parsed;
  } catch {
    return null;
  }
}

function decodeRoutes(pin: OpenPin): DepositRoute[] | undefined {
  if (!pin.routes?.length) return undefined;
  return pin.routes.map((route) => ({
    amountIn: BigInt(route.amountIn),
    hops: route.hops.map((hop) => ({
      tokenIn: asAddress(hop.tokenIn),
      tokenOut: asAddress(hop.tokenOut),
      venue: hop.venue,
      feeOrSpacing: hop.feeOrSpacing,
      amountOut: BigInt(hop.amountOut),
    })),
  }));
}

async function quoteRoutes(
  pool: BasePool, token: `0x${string}`, amount: bigint, range: { tickLower: number; tickUpper: number }, slippageBps: number, sqrtPriceX96: bigint,
): Promise<DepositRoute[]> {
  const targets = depositTargets(sqrtPriceX96, range.tickLower, range.tickUpper);
  const budget = amount - platformFeeRaw(amount);
  if (budget <= 0n) throw new Error("The amount is too small to swap");
  const one = async (tokenOut: `0x${string}`, amountIn: bigint): Promise<DepositRoute> => ({
    amountIn,
    hops: await quoteDepositHops(pool, token, amountIn, tokenOut, slippageBps),
  });
  if (targets.only === 0) return [await one(pool.token0.address, budget)];
  if (targets.only === 1) return [await one(pool.token1.address, budget)];
  const probe0 = await quoteDepositHops(pool, token, budget, pool.token0.address, slippageBps);
  const probe1 = await quoteDepositHops(pool, token, budget, pool.token1.address, slippageBps);
  const out0 = probe0.at(-1)?.amountOut ?? 0n;
  const out1 = probe1.at(-1)?.amountOut ?? 0n;
  if (out0 <= 0n || out1 <= 0n) throw new Error("A swap quote is required");
  const cost0 = (budget * targets.amount0) / out0;
  const cost1 = (budget * targets.amount1) / out1;
  if (cost0 + cost1 <= 0n) throw new Error("A swap quote is required");
  let in0 = (budget * cost0) / (cost0 + cost1);
  if (in0 <= 0n) in0 = 1n;
  if (in0 >= budget) in0 = budget - 1n;
  return [await one(pool.token0.address, in0), await one(pool.token1.address, budget - in0)];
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
