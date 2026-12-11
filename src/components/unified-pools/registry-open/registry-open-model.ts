/**
 * Pure view model of the registry open modal: copy constants, preset rows, deposit inputs, amount parsing, the open
 * request, the SOL budget and the asset labels. No React and no I/O; the hooks in this folder feed it.
 */
import { formatAmount, parseTokenAmount } from "@sofinance/engine/amount";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { OPEN_RANGES_UNAVAILABLE, openSolNeed, openSolPartsFromQuote, type DexDescriptor, type OpenQuote, type OpenRangePreset, type OpenRanges } from "@/lib/dex/client";
import { OPEN_COPY } from "@/lib/open-copy";
import { formatAprPct } from "@/lib/range-apr/format";
import { rangeAprPayload } from "@/lib/range-apr/display-policy";
import { pickHighestAprPreset } from "@/lib/range-apr/preset-list";
import type { RangeAprPresetId, PoolRangeAprPayload } from "@/lib/range-apr/types";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import type { TokenRef } from "@/lib/unified-positions/model";
import type { PoolRangeAprState } from "../../range-apr/use-pool-range-apr";

/** Slippage for the swap legs of an open (code constant; PR10 rule: no new env flags). */
const OPEN_SLIPPAGE_BPS = 50;
/** Wait after the last keystroke before asking for a quote. */
export const QUOTE_DEBOUNCE_MS = 400;
export const NETWORK_FEE_COPY = "Network fee is set by your wallet.";
export const SOL_RESERVE_COPY = "Keep some SOL beyond the rent. Your wallet may add a priority fee to each step (often about 0.001–0.002 SOL), and that fee must also fit in your SOL.";
export const SOL_REFUSED_COPY = "SOL can't be used to open a position. Use one of the listed tokens.";
const RANGE_TOO_WIDE_COPY = (units: number, max: number, unit: string) =>
  `Not available to open yet: this range spans ${units} ${unit}s, and one position holds at most ${max}.`;
export const NO_RANGE_FITS_COPY = "No range of this pool fits one position, so it is not available to open yet.";

/** Exact text of a preset's APR when the volume / APR feed has no estimate for it (never 0% or a guess). */
export const APR_UNAVAILABLE = "APR unavailable";

type OpenCopy = (typeof OPEN_COPY)[keyof typeof OPEN_COPY];
export type PresetOption = { id: RangeAprPresetId; units: number; priceLower: number; priceUpper: number; available: boolean; reason: string | null; apr: string };
export type Balances = { sol: bigint | null; byMint: Record<string, string> };
/** The body of POST /api/dex/[dex]/quote-open without the owner (the quote hook adds it). */
type OpenRequest = {
  poolId: string;
  range: { kind: "units"; lower: number; upper: number } | { kind: "preset"; presetId: RangeAprPresetId };
  input: { token: string; amountRaw: string };
  slippageBps: number;
};

/**
 * APR of one server-worked-out preset from the range APR payload. Prefer the same preset id over the same bounds
 * (payload ticks are unit × tick spacing; the upper bound is exclusive). When the live open-ranges bounds have drifted
 * from the snapshot (the price moved), fall back to the same preset id: "Micro" is the same width around the current
 * price. A degraded or missing feed, or a preset with no usable estimate, stays APR_UNAVAILABLE (never 0% or a guess).
 */
const formatOkApr = (estimate: { status: string; aprPct?: number } | undefined): string | null =>
  estimate?.status === "ok" && typeof estimate.aprPct === "number" && Number.isFinite(estimate.aprPct)
    ? `Est. APR ${formatAprPct(estimate.aprPct)}` : null;

function presetApr(preset: OpenRangePreset, apr: PoolRangeAprPayload | Error | null): string {
  if (!apr || apr instanceof Error || apr.sample?.degraded) return APR_UNAVAILABLE;
  const spacing = Math.max(1, apr.pool.tickSpacing);
  const sameBounds = apr.presets?.find((item) => item.id === preset.id && item.tickLower / spacing === preset.lowerUnit && item.tickUpper / spacing - 1 === preset.upperUnit);
  return formatOkApr(sameBounds?.estimate) ?? formatOkApr(apr.presets?.find((item) => item.id === preset.id)?.estimate) ?? APR_UNAVAILABLE;
}

/** The server's preset ranges with their width, whether one position can hold them, and their APR (or APR_UNAVAILABLE). */
export function presetOptions(presets: readonly OpenRangePreset[], descriptor: Pick<DexDescriptor, "meta">, apr: PoolRangeAprPayload | Error | null = null): PresetOption[] {
  const max = descriptor.meta.maxRangeUnitsPerPosition;
  return presets.map((preset) => {
    const available = max === null || preset.units <= max;
    return { id: preset.id, units: preset.units, priceLower: preset.priceLower, priceUpper: preset.priceUpper, available,
      reason: available ? null : RANGE_TOO_WIDE_COPY(preset.units, max!, descriptor.meta.rangeUnit), apr: presetApr(preset, apr) };
  });
}

/**
 * Initial Create-position range: Best among enabled presets (same ranking as RangePresetPicker),
 * otherwise the first enabled preset. A Best that is over the venue cap is ignored.
 */
export function preferredOpenPresetId(
  presets: readonly PresetOption[],
  apr: PoolRangeAprPayload | Error | null,
): RangeAprPresetId | "" {
  const available = presets.filter((item) => item.available);
  if (!available.length) return "";
  const first = available[0]!.id;
  if (!apr || apr instanceof Error || apr.sample?.degraded) return first;
  const blocked = new Set(presets.filter((item) => !item.available).map((item) => item.id));
  const priced = apr.model?.bins ? rangeAprPayload(apr, null) : apr;
  const winner = pickHighestAprPreset(priced.presets.filter((item) => !blocked.has(item.id)));
  return winner && available.some((item) => item.id === winner.id) ? winner.id : first;
}

/**
 * Tokens the open accepts: the pool's two plus the descriptor's extra inputs. Native SOL (the wrapped SOL mint id) is
 * offered only when the descriptor lists it as an input; it then also stands for a pool's own wSOL side.
 */
export function openInputs(pool: Pick<UnifiedPool, "mintA" | "mintB" | "symbolA" | "symbolB">, descriptor: Pick<DexDescriptor, "meta">,
  decimals: { a: number; b: number } | null): TokenRef[] {
  const list: TokenRef[] = [];
  const { poolTokens, extra } = descriptor.meta.depositInputs;
  if (poolTokens && decimals) list.push({ id: pool.mintA, symbol: pool.symbolA, decimals: decimals.a }, { id: pool.mintB, symbol: pool.symbolB, decimals: decimals.b });
  for (const token of extra) if (!list.some((item) => item.id === token.id)) list.push(token);
  return extra.some((token) => token.id === NATIVE_SOL_MINT) ? list : list.filter((token) => token.id !== NATIVE_SOL_MINT);
}

/** Both pool decimals from the open-ranges payload, or null until the payload has them. */
export function poolDecimals(pool: Pick<UnifiedPool, "mintA" | "mintB">, payload: OpenRanges | null): { a: number; b: number } | null {
  return payload && payload.decimals[pool.mintA] !== undefined && payload.decimals[pool.mintB] !== undefined
    ? { a: payload.decimals[pool.mintA]!, b: payload.decimals[pool.mintB]! } : null;
}

/** Whether the descriptor lists native SOL as a deposit input. */
export const takesNativeSol = (descriptor: Pick<DexDescriptor, "meta">): boolean =>
  descriptor.meta.depositInputs.extra.some((item) => item.id === NATIVE_SOL_MINT);

/** A SOL-side pool whose descriptor does not take native SOL: the modal says SOL can't be used. */
export const refusesSol = (pool: Pick<UnifiedPool, "mintA" | "mintB">, descriptor: Pick<DexDescriptor, "meta">): boolean =>
  !takesNativeSol(descriptor) && descriptor.meta.depositInputs.poolTokens && (pool.mintA === NATIVE_SOL_MINT || pool.mintB === NATIVE_SOL_MINT);

/** What the wallet holds of an input: native SOL from the SOL balance (the open also pays its rent and fees from it). */
export function walletHolding(id: string, takesSol: boolean, balances: Balances | null): string | undefined {
  return id === NATIVE_SOL_MINT && takesSol
    ? (balances?.sol !== null && balances?.sol !== undefined ? balances.sol.toString() : undefined)
    : balances?.byMint[id];
}

/** Disabled presets with the reason the picker shows for each. */
export function unavailableReasons(presets: readonly PresetOption[]): Partial<Record<RangeAprPresetId, string>> {
  const next: Partial<Record<RangeAprPresetId, string>> = {};
  for (const item of presets) if (!item.available && item.reason) next[item.id] = item.reason;
  return next;
}

/** The range picker's APR state: loading while null, the error's message, or the payload. */
export function aprStateOf(apr: PoolRangeAprPayload | Error | null): PoolRangeAprState {
  return !apr ? { status: "loading" }
    : apr instanceof Error ? { status: "error", message: apr.message }
    : { status: "ready", data: apr };
}

/** The typed amount in raw units, or the problem with it (decimals, zero, more than the wallet holds). */
export function parseOpenAmount(amount: string, token: TokenRef | undefined, have: string | undefined, copy: OpenCopy): { raw: bigint | null; problem: string } {
  let raw: bigint | null = null;
  let problem = "";
  if (token && amount.trim()) {
    try { raw = parseTokenAmount(amount.trim(), token.decimals); } catch { problem = copy.modal.decimals(token.decimals); }
    if (raw !== null && raw <= 0n) { problem = copy.modal.aboveZero; raw = null; }
    if (raw !== null && have !== undefined && raw > BigInt(have)) { problem = copy.modal.notEnough(String(token.symbol), formatAmount(have, token.decimals)); raw = null; }
  }
  return { raw, problem };
}

/** The preset range, or explicit units when it is recentred on the fair price (parity) unit. */
export function fallbackOpenRange(preset: PresetOption | undefined, usedCenter: number | null): OpenRequest["range"] | null {
  const parityLower = usedCenter !== null && preset ? usedCenter - Math.floor(preset.units / 2) : null;
  return preset
    ? (parityLower !== null
      ? { kind: "units" as const, lower: parityLower, upper: parityLower + preset.units - 1 }
      : { kind: "preset" as const, presetId: preset.id })
    : null;
}

/**
 * The quote / open request. A same-asset strategy is the request range (it is not also recentred on the fair-price
 * checkbox); a same-asset pool without a strategy range has no request.
 */
export function openRequestFor(input: {
  poolId: string; token: TokenRef | undefined; preset: PresetOption | undefined; raw: bigint | null;
  sameAsset: boolean; strategyUnits: OpenRequest["range"] | null; fallback: OpenRequest["range"] | null;
}): OpenRequest | null {
  const strategyRange = input.sameAsset ? input.strategyUnits : null;
  const range = strategyRange ?? (!input.sameAsset ? input.fallback : null);
  return input.token && input.preset && input.raw !== null && range
    ? { poolId: input.poolId, range, input: { token: input.token.id, amountRaw: input.raw.toString() }, slippageBps: OPEN_SLIPPAGE_BPS }
    : null;
}

/**
 * The SOL the open needs against the wallet: the same parts the server's INSUFFICIENT_FUNDS check adds (openSolNeed:
 * rent + network fees + swap accounts + reserve), plus a native SOL deposit, which comes out of the same SOL. A quote
 * without those parts can't be priced: Open is blocked with the reason instead of counting the rent only.
 */
export function openSolBudget(input: {
  quoted: OpenQuote | null; rentLamports: bigint; balances: Balances | null; nativeDeposit: bigint;
}): { solUnknown: string | null; solNeed: bigint; solDeposit: bigint; solShort: boolean } {
  const { quoted, balances } = input;
  const solParts = quoted ? openSolPartsFromQuote(input.rentLamports, quoted.sol) : null;
  const solUnknown = solParts && !solParts.ok && !quoted?.blockedReason ? solParts.reason : null;
  const solNeed = solParts?.ok ? openSolNeed(solParts.parts) : 0n;
  const solDeposit = input.nativeDeposit;
  const solShort = Boolean(solParts?.ok && !quoted?.blockedReason && balances?.sol !== null && balances?.sol !== undefined && balances.sol < solNeed + solDeposit);
  return { solUnknown, solNeed, solDeposit, solShort };
}

/** The Max button's amount: the whole holding, or native SOL less what the open itself needs once quoted. */
export function maxFillAmount(token: TokenRef | undefined, have: string | undefined, takesSol: boolean, solNeed: bigint): string | null {
  if (!token || !have) return null;
  const max = token.id === NATIVE_SOL_MINT && takesSol ? BigInt(have) - solNeed : BigInt(have);
  return max > 0n ? formatAmount(max.toString(), token.decimals, token.decimals).replace(/,/g, "") : null;
}

/** The asset select's options: symbol plus the wallet holding when known. */
export function assetOptions(tokens: readonly TokenRef[], haveOf: (id: string) => string | undefined): { id: string; label: string }[] {
  return tokens.map((item) => {
    const have = haveOf(item.id);
    const symbol = item.symbol || "token";
    return {
      id: item.id,
      label: have !== undefined ? `${symbol} · ${formatAmount(have, item.decimals)}` : symbol,
    };
  });
}

/** Why the price ranges could not be worked out, or null when they are loading or loaded. */
export function rangesErrorText(ranges: OpenRanges | Error | null): string | null {
  return ranges instanceof Error
    ? (ranges.message === OPEN_RANGES_UNAVAILABLE ? ranges.message
      : `This pool's price ranges could not be worked out, so it can't be opened right now: ${ranges.message}`)
    : null;
}

const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);
/** The SOL-short message: what the open needs (rent, network fees, temporary swap accounts, reserve), what the wallet has, and what is missing. */
export const solShortCopy = (need: bigint, have: bigint, copy: OpenCopy = OPEN_COPY.en) => copy.modal.solShort(solText(need), solText(have), solText(need - have));
export const priceText = (value: number) => (value >= 1 ? value.toPrecision(6) : value.toPrecision(4));
