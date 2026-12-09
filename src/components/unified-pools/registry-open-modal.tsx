"use client";

/**
 * Open a new position on a DEX served through the registry (PR10; DESIGN.md §8.y), from the unified pools panel.
 * Everything comes from the descriptor: deposit inputs, the per-position range cap (`meta.maxRangeUnitsPerPosition`),
 * the rent model, the open fee rule and the number of steps. No layer here knows which DEX the pool belongs to.
 *
 * Flow: pick a token (the pool's two or the descriptor's extra inputs; never native SOL) → amount → a preset range
 * (wider than the cap: shown as "not available to open yet") → POST /api/dex/[dex]/quote-open (rent, fee, blocked
 * reason) → each step through `dexTxAdapter("open")` + `useTxPipeline().runSteps`: loading → success / failure with a
 * Solscan link → balances refresh (the pipeline's notice asks every panel to re-read).
 */
import { LoaderCircle } from "lucide-react";
import { useEffect, useMemo, useRef, useState } from "react";
import { OPEN_RANGE_UI_PRESETS } from "@sofinance/engine/open-range-presets";
import { formatAmount, parseTokenAmount } from "@sofinance/engine/amount";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { depositTooSmallMessage, dexTxAdapter, OPEN_RANGES_UNAVAILABLE, openSolNeed, openSolPartsFromQuote, type DexDescriptor, type DexPreparedStep, type DexStepInput, type OpenQuote, type OpenRangePreset, type OpenRanges } from "@/lib/dex/client";
import { createJupiterRelayStore } from "@/lib/jupiter/browser-relay";
import { BALANCES_REFRESH_EVENT } from "@/lib/tx-pipeline";
import { formatAprPct } from "@/lib/range-apr/format";
import { rangeAprPayload } from "@/lib/range-apr/display-policy";
import { pickHighestAprPreset } from "@/lib/range-apr/preset-list";
import type { RangeAprPresetId, PoolRangeAprPayload } from "@/lib/range-apr/types";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import type { TokenRef } from "@/lib/unified-positions/model";
import type { PoolRangeAprState } from "../range-apr/use-pool-range-apr";
import { OpenPositionForm } from "../open-position/open-position-form";
import { useTxPipeline } from "../transactions/use-tx-pipeline";
import { feeCopyFor, openRentLines, TxStatus, tokenAccountRentLine } from "../unified-positions/registry-tools";
import { useWalletConnection } from "../wallet-connection";
import { useTxWallet } from "../use-tx-wallet";
import { OPEN_COPY } from "@/lib/open-copy";
import { useLocale } from "@/i18n/locale-context";
import { unitCenterWithCurrentFallback } from "@/lib/open-range-center";
import { coverageShare } from "@/lib/range-apr/historical-coverage";
import { readSameAssetContext } from "@/lib/range-apr/same-asset-detection";
import { openUnitsForStrategy } from "@/lib/range-apr/same-asset-open-units";
import { useHourlyCloses } from "@/lib/range-apr/use-hourly-closes";
import { useSameAssetStrategy } from "@/lib/range-apr/use-same-asset-strategy";
import { matchWrapPairShape } from "@/lib/rwa-pairing";

/** Slippage for the swap legs of an open (code constant; PR10 rule: no new env flags). */
const OPEN_SLIPPAGE_BPS = 50;
/** Wait after the last keystroke before asking for a quote. */
const QUOTE_DEBOUNCE_MS = 400;
export const NETWORK_FEE_COPY = "Network fee is set by your wallet.";
const SOL_RESERVE_COPY = "Keep some SOL beyond the rent. Your wallet may add a priority fee to each step (often about 0.001–0.002 SOL), and that fee must also fit in your SOL.";
export const SOL_REFUSED_COPY = "SOL can't be used to open a position. Use one of the listed tokens.";
const RANGE_TOO_WIDE_COPY = (units: number, max: number, unit: string) =>
  `Not available to open yet: this range spans ${units} ${unit}s, and one position holds at most ${max}.`;
export const NO_RANGE_FITS_COPY = "No range of this pool fits one position, so it is not available to open yet.";

/** Exact text of a preset's APR when the volume / APR feed has no estimate for it (never 0% or a guess). */
export const APR_UNAVAILABLE = "APR unavailable";

export type PresetOption = { id: RangeAprPresetId; units: number; priceLower: number; priceUpper: number; available: boolean; reason: string | null; apr: string };

/**
 * APR of one server-worked-out preset from the range APR payload. Prefer the same preset id over the same bounds
 * (payload ticks are unit × tick spacing; the upper bound is exclusive). When the live open-ranges bounds have drifted
 * from the snapshot (the price moved), fall back to the same preset id: "Micro" is the same width around the current
 * price. A degraded or missing feed, or a preset with no usable estimate, stays APR_UNAVAILABLE (never 0% or a guess).
 */
const formatOkApr = (estimate: { status: string; aprPct?: number } | undefined): string | null =>
  estimate?.status === "ok" && typeof estimate.aprPct === "number" && Number.isFinite(estimate.aprPct)
    ? `Est. APR ${formatAprPct(estimate.aprPct)}` : null;

export function presetApr(preset: OpenRangePreset, apr: PoolRangeAprPayload | Error | null): string {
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

type Balances = { sol: bigint | null; byMint: Record<string, string> };
type WalletAssets = { assets?: { mint: string; kind: string; balance: string }[] };
const solText = (lamports: bigint) => (Number(lamports) / 1e9).toFixed(4);
/** The SOL-short message: what the open needs (rent, network fees, temporary swap accounts, reserve), what the wallet has, and what is missing. */
const solShortCopy = (need: bigint, have: bigint, copy = OPEN_COPY.en) => copy.modal.solShort(solText(need), solText(have), solText(need - have));
const price = (value: number) => (value >= 1 ? value.toPrecision(6) : value.toPrecision(4));

function useWalletBalances(wallet: string | null): Balances | null {
  const [balances, setBalances] = useState<{ wallet: string; value: Balances } | null>(null);
  useEffect(() => {
    if (!wallet) return;
    let live = true;
    const read = () => void fetch(`/api/wallet?wallet=${encodeURIComponent(wallet)}`, { cache: "no-store" })
      .then(async (response) => (response.ok ? await response.json() as WalletAssets : null))
      .then((found) => {
        if (!live || !found?.assets) return;
        const byMint: Record<string, string> = {};
        let sol: bigint | null = null;
        for (const asset of found.assets) {
          if (asset.kind === "native") sol = /^\d+$/.test(asset.balance) ? BigInt(asset.balance) : null;
          else byMint[asset.mint] = asset.balance;
        }
        setBalances({ wallet, value: { sol, byMint } });
      })
      .catch(() => { /* balances stay unknown; the server still checks */ });
    read();
    window.addEventListener(BALANCES_REFRESH_EVENT, read);
    return () => { live = false; window.removeEventListener(BALANCES_REFRESH_EVENT, read); };
  }, [wallet]);
  return balances && balances.wallet === wallet ? balances.value : null;
}

export type RegistryOpenModalProps = {
  pool: UnifiedPool;
  descriptor: DexDescriptor;
  /** The server's preset ranges (POST /api/dex/[dex]/open-ranges); null while they load, an Error when they could not be worked out. */
  ranges: OpenRanges | Error | null;
  /** Optional APR estimates for those ranges; null / Error → every preset reads APR_UNAVAILABLE and opening still works. */
  apr?: PoolRangeAprPayload | Error | null;
  onClose: () => void;
};

export function RegistryOpenModal({ pool, descriptor, ranges, apr = null, onClose }: RegistryOpenModalProps) {
  const copy = OPEN_COPY[useLocale()];
  const { address: wallet, connected, connect } = useWalletConnection();
  const txWallet = useTxWallet();
  const adapter = useMemo(() => dexTxAdapter("open"), []);
  const tx = useTxPipeline(adapter, txWallet, { scope: `open:${pool.key}`, inlineErrors: true });
  const relayStore = useRef(createJupiterRelayStore());
  const balances = useWalletBalances(wallet || null);
  const payload = ranges instanceof Error ? null : ranges;
  const tokens = useMemo(() => openInputs(pool, descriptor, payload && payload.decimals[pool.mintA] !== undefined && payload.decimals[pool.mintB] !== undefined
    ? { a: payload.decimals[pool.mintA]!, b: payload.decimals[pool.mintB]! } : null), [pool, descriptor, payload]);
  const takesSol = descriptor.meta.depositInputs.extra.some((item) => item.id === NATIVE_SOL_MINT);
  const solRefused = !takesSol && descriptor.meta.depositInputs.poolTokens && (pool.mintA === NATIVE_SOL_MINT || pool.mintB === NATIVE_SOL_MINT);
  // What the wallet holds of an input: native SOL from the SOL balance (the open also pays its rent and fees from it).
  const haveOf = (id: string): string | undefined => (id === NATIVE_SOL_MINT && takesSol
    ? (balances?.sol !== null && balances?.sol !== undefined ? balances.sol.toString() : undefined)
    : balances?.byMint[id]);
  const presets = useMemo(() => (payload ? presetOptions(payload.presets, descriptor, apr) : []), [payload, descriptor, apr]);
  const [tokenId, setTokenId] = useState("");
  const [presetId, setPresetId] = useState<RangeAprPresetId | "">("");
  const [amount, setAmount] = useState("");
  const [centerOnParity, setCenterOnParity] = useState(true);
  const centerUnit = payload?.centerUnit ?? payload?.parityUnit;
  const canCenterOnParity = Number.isSafeInteger(centerUnit);
  const token = tokens.find((item) => item.id === tokenId) ?? tokens[0];
  const preferred = useMemo(() => preferredOpenPresetId(presets, apr), [presets, apr]);
  const preset = presets.find((item) => item.id === presetId && item.available)
    ?? presets.find((item) => item.id === preferred && item.available)
    ?? presets.find((item) => item.available);
  const unavailable = useMemo(() => {
    const next: Partial<Record<RangeAprPresetId, string>> = {};
    for (const item of presets) if (!item.available && item.reason) next[item.id] = item.reason;
    return next;
  }, [presets]);
  const aprState: PoolRangeAprState = !apr ? { status: "loading" }
    : apr instanceof Error ? { status: "error", message: apr.message }
    : { status: "ready", data: apr };
  const pickerSelected = preset?.id ?? "standard";
  
  // Same-asset presets need the range-APR UI price, not the open-ranges quote and not `model.currentSqrt` (a float; BN throws on it).
  const sameAssetContext = useMemo(() => {
    if (!apr || apr instanceof Error || !apr.pool) return null;
    return readSameAssetContext(
      { symbolA: pool.symbolA, symbolB: pool.symbolB, multiplierA: pool.multiplierA, multiplierB: pool.multiplierB },
      apr,
    );
  }, [pool.symbolA, pool.symbolB, pool.multiplierA, pool.multiplierB, apr]);
  const quotedWidth = preset?.id ?? pickerSelected;
  const sameAssetPair = matchWrapPairShape(pool.symbolA, pool.symbolB).matched;
  const hourlyCloses = useHourlyCloses(sameAssetPair ? pool.poolAddress : null, pool.mintA, pool.mintB, sameAssetPair);
  const strategy = useSameAssetStrategy(sameAssetContext, quotedWidth, () => {}, () => {}, undefined, hourlyCloses);
  const bandInput = (width: "micro" | "tight" | "standard" | "wide") => {
    const raw = strategy.historicalBands?.[width];
    return {
      strategy: strategy.sameAssetStrategy,
      width,
      marketPrice: sameAssetContext?.marketPriceBPerA ?? 0,
      fairPrice: sameAssetContext?.fairPriceBPerA ?? 0,
      step: sameAssetContext?.tickSpacing ?? 0,
      decimalsA: sameAssetContext?.decimalsA ?? 0,
      decimalsB: sameAssetContext?.decimalsB ?? 0,
      ...(strategy.sameAssetStrategy === "historical-average" && raw
        ? { priceLower: raw.rawLower, priceUpper: raw.rawUpper, centerPrice: raw.center }
        : {}),
    };
  };
  const strategyUnits = sameAssetContext && preset
    ? openUnitsForStrategy({
      rangeUnit: descriptor.meta.rangeUnit,
      ticks: strategy.range,
      bins: descriptor.meta.priceBandToUnits && (preset.id === "micro" || preset.id === "tight" || preset.id === "standard" || preset.id === "wide")
        ? descriptor.meta.priceBandToUnits(bandInput(preset.id))
        : null,
    })
    : null;
  const coverageByWidth = (() => {
    if (!sameAssetContext || strategy.sameAssetStrategy !== "historical-average" || !strategy.historicalBands) return strategy.coverageByWidth;
    const snap = descriptor.meta.priceBandToUnits;
    if (!snap) return strategy.coverageByWidth;
    const widths = ["micro", "tight", "standard", "wide"] as const;
    return Object.fromEntries(widths.map((width) => {
      const units = snap(bandInput(width));
      const share = units.priceLower !== undefined && units.priceUpper !== undefined
        ? coverageShare(strategy.windowCloses, units.priceLower, units.priceUpper)
        : strategy.historicalBands![width].coverage;
      return [width, share];
    })) as typeof strategy.coverageByWidth;
  })();
  const displayBands = (() => {
    if (strategy.sameAssetStrategy !== "historical-average" || !strategy.historicalBands || !sameAssetContext) return null;
    const widths = ["micro", "tight", "standard", "wide"] as const;
    const snap = descriptor.meta.priceBandToUnits;
    return Object.fromEntries(widths.map((width) => {
      const raw = strategy.historicalBands![width];
      const units = snap?.(bandInput(width));
      return [width, {
        priceLower: units?.priceLower ?? raw.priceLower,
        priceUpper: units?.priceUpper ?? raw.priceUpper,
        tickLower: units?.lower ?? raw.tickLower,
        tickUpper: units?.upper ?? raw.tickUpper,
        capped: units?.capped === true,
      }];
    }));
  })();
  const headlineRange = strategyUnits && sameAssetContext
    ? descriptor.meta.rangeUnit === "bin"
      ? { tickLower: strategyUnits.lower * sameAssetContext.tickSpacing, tickUpper: (strategyUnits.upper + 1) * sameAssetContext.tickSpacing }
      : { tickLower: strategyUnits.lower, tickUpper: strategyUnits.upper }
    : null;

  let raw: bigint | null = null;
  let problem = "";
  if (token && amount.trim()) {
    try { raw = parseTokenAmount(amount.trim(), token.decimals); } catch { problem = copy.modal.decimals(token.decimals); }
    if (raw !== null && raw <= 0n) { problem = copy.modal.aboveZero; raw = null; }
    const have = haveOf(token.id);
    if (raw !== null && have !== undefined && raw > BigInt(have)) { problem = copy.modal.notEnough(String(token.symbol), formatAmount(have, token.decimals)); raw = null; }
  }

  const usedCenter = canCenterOnParity && preset && centerOnParity
    ? unitCenterWithCurrentFallback(
      centerUnit!,
      Number.isSafeInteger(payload?.currentUnit) ? payload!.currentUnit! : centerUnit!,
      preset.units,
    )
    : null;
  const parityLower = usedCenter !== null && preset ? usedCenter - Math.floor(preset.units / 2) : null;
  // A same-asset strategy is the request range. It is not also recentered on the fair-price checkbox.
  const strategyRange = sameAssetContext ? strategyUnits : null;
  const fallbackRange = preset
    ? (parityLower !== null
      ? { kind: "units" as const, lower: parityLower, upper: parityLower + preset.units - 1 }
      : { kind: "preset" as const, presetId: preset.id })
    : null;
  const request = token && preset && raw !== null && (strategyRange ?? (!sameAssetContext ? fallbackRange : null))
    ? { poolId: pool.poolAddress, range: (strategyRange ?? fallbackRange)!, input: { token: token.id, amountRaw: raw.toString() }, slippageBps: OPEN_SLIPPAGE_BPS }
    : null;
  const requestKey = request ? JSON.stringify(request) : "";
  const [quote, setQuote] = useState<{ key: string; value?: OpenQuote; error?: string } | null>(null);
  useEffect(() => {
    if (!requestKey || !wallet || tx.locked) return;
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      setQuote({ key: requestKey });
      void fetch(`/api/dex/${encodeURIComponent(descriptor.id)}/quote-open`, {
        method: "POST", headers: { "Content-Type": "application/json" }, signal: aborter.signal,
        body: JSON.stringify({ request: { ...JSON.parse(requestKey), owner: wallet } }),
      }).then(async (response) => {
        const body = await response.json().catch(() => null) as (OpenQuote & { error?: string }) | null;
        if (!response.ok || !body) throw new Error(body?.error || `The quote could not be loaded (server error ${response.status}). Try again in a moment.`);
        setQuote({ key: requestKey, value: body });
      }).catch((error: unknown) => {
        if (aborter.signal.aborted) return;
        setQuote({ key: requestKey, error: error instanceof Error ? error.message : "The quote could not be loaded. Try again in a moment." });
      });
    }, QUOTE_DEBOUNCE_MS);
    return () => { aborter.abort(); window.clearTimeout(timer); };
  }, [requestKey, wallet, descriptor.id, tx.locked]);
  const current = quote && quote.key === requestKey ? quote : null;
  const quoted = current?.value ?? null;
  const rent = openRentLines(quoted?.rent);
  // Same parts the server's INSUFFICIENT_FUNDS check adds (openSolNeed): rent + network fees + swap accounts + reserve.
  // A quote without those parts can't be priced: block Open with the reason instead of counting the rent only.
  const solParts = quoted ? openSolPartsFromQuote(rent.totalLamports, quoted.sol) : null;
  const solUnknown = solParts && !solParts.ok && !quoted?.blockedReason ? solParts.reason : null;
  const solNeed = solParts?.ok ? openSolNeed(solParts.parts) : 0n;
  // Native SOL input: the deposit comes out of the same SOL as the rent and fees.
  const solDeposit = token?.id === NATIVE_SOL_MINT && takesSol && raw !== null ? raw : 0n;
  const solShort = Boolean(solParts?.ok && !quoted?.blockedReason && balances?.sol !== null && balances?.sol !== undefined && balances.sol < solNeed + solDeposit);

  const [prepared, setPrepared] = useState<DexPreparedStep["result"] | null>(null);
  const submit = async () => {
    if (!request) return;
    const inputFor = (step: number, priorSignatures: string[], planToken?: string) => ({
      descriptor, request, relayStore: relayStore.current, beforeWallet: setPrepared,
      context: { step, priorSignatures, ...(planToken ? { planToken } : {}) },
    }) as DexStepInput<"open">;
    setPrepared(null);
    await tx.runSteps(inputFor(1, []), {
      progress: (step) => ({ step: step.result.step, of: step.result.of }),
      next: (sent, earlier) => {
        setPrepared(null);
        const { done, step, planToken } = sent.prepared.result;
        return done ? null : inputFor(step + 1, [...earlier, sent].map((item) => item.signature), planToken);
      },
    });
  };

  const blocked = quoted?.blockedReason ?? null;
  // Shared "too small for this range" rule (same as Add): the quote says the amount would round to 0 in some step.
  const tooSmall = blocked ? null : depositTooSmallMessage(quoted?.depositMinimum, token);
  const ready = Boolean(connected && request && quoted && !blocked && !tooSmall && !solUnknown && !solShort && !tx.locked && tx.status !== "success");
  const steps = quoted?.steps ?? descriptor.meta.openSteps.max;
  const walletNoteEn = tx.status === "wallet" && prepared ? tokenAccountRentLine(prepared.createsTokenAccounts, (mint) => tokens.find((item) => item.id === mint)?.symbol ?? "token") : null;
  const walletNote = walletNoteEn ? copy.modal.rent(walletNoteEn) : null;
  const stepText = tx.step?.of && tx.step.of > 1 && tx.locked ? copy.modal.step(tx.step.step, tx.step.of) : null;

  const assets = tokens.map((item) => {
    const have = haveOf(item.id);
    const symbol = item.symbol || "token";
    return {
      id: item.id,
      label: have !== undefined ? `${symbol} · ${formatAmount(have, item.decimals)}` : symbol,
    };
  });
  const rangesError = ranges instanceof Error
    ? (ranges.message === OPEN_RANGES_UNAVAILABLE ? ranges.message
      : `This pool's price ranges could not be worked out, so it can't be opened right now: ${ranges.message}`)
    : null;

  return <div data-testid="registry-open-modal">
    <OpenPositionForm
      labelledBy="registry-open-heading"
      pairLabel={pool.pairLabel}
      venueName={descriptor.displayName}
      explainer={copy.modal.explainer}
      closeLocked={tx.closeLocked}
      onClose={onClose}
      assets={assets}
      assetId={token?.id ?? ""}
      onAssetChange={(id) => { setTokenId(id); setAmount(""); }}
      assetSelectId="registry-open-token"
      assetDisabled={tx.locked}
      assetNote={solRefused ? <p data-testid="registry-open-sol" className="mt-2 text-xs text-smoke">{copy.modal.solRefused}</p> : null}
      amount={amount}
      onAmountChange={setAmount}
      amountInputId="registry-open-amount"
      amountDisabled={tx.locked}
      amountProblem={problem ? <p role="alert" className="mt-2 text-xs text-cream/80">{problem}</p> : null}
      onFillMax={() => {
        const have = token ? haveOf(token.id) : undefined;
        if (!token || !have) return;
        // Native SOL keeps what the open itself needs (rent, fees, reserve) once the quote has priced it.
        const max = token.id === NATIVE_SOL_MINT && takesSol ? BigInt(have) - solNeed : BigInt(have);
        if (max > 0n) setAmount(formatAmount(max.toString(), token.decimals, token.decimals).replace(/,/g, ""));
      }}
      maxDisabled={tx.locked}
      range={{
        presets: OPEN_RANGE_UI_PRESETS,
        selected: pickerSelected,
        onSelect: (id) => { if (id !== "custom") setPresetId(id); },
        minPrice: "",
        maxPrice: "",
        onMinPrice: () => {},
        onMaxPrice: () => {},
        apr: aprState,
        quotedRange: quoted?.range.tickLower !== undefined && quoted.range.tickUpper !== undefined
          ? { tickLower: quoted.range.tickLower, tickUpper: quoted.range.tickUpper }
          : null,
        capitalUsd: null,
        showCustom: false,
        unavailable,
        sameAssetContext,
        sameAssetStrategy: strategy.sameAssetStrategy,
        applyStrategy: strategy.applyStrategy,
        historyWindow: strategy.historyWindow,
        onHistoryWindow: strategy.setHistoryWindow,
        windowReady: strategy.windowReady,
        coverageByWidth,
        displayBands,
        strategyRange: headlineRange,
        showBinCap: descriptor.meta.maxRangeUnitsPerPosition === 70
          && (Object.keys(unavailable).length > 0 || Object.values(displayBands ?? {}).some((band) => band.capped)),
      }}
      parityCenter={sameAssetContext || canCenterOnParity ? {
        checked: sameAssetContext ? strategy.centerOnFair : centerOnParity,
        onChange: sameAssetContext
          ? (checked) => strategy.applyStrategy(checked ? "fair-centered" : "market-centered")
          : setCenterOnParity,
        disabled: tx.locked,
        mintA: pool.mintA,
        mintB: pool.mintB,
      } : undefined}
      rangeHint={!rangesError && payload && presets.length > 0 && !presets.some((item) => item.available)
        ? <p role="alert" className="mt-2 text-sm text-cream/80">{copy.modal.noRangeFits}</p>
        : null}
      notes={<>
        {rangesError ? <p role="alert" data-testid="registry-open-ranges-error" className="mt-4 text-sm text-cream/80">{copy.reason(rangesError)}</p> : null}
        {!rangesError && !payload ? <p role="status" className="mt-4 flex items-center gap-2 text-sm text-cream/80"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />{copy.modal.loadingRanges}</p> : null}
        <div className="mt-5 space-y-2 rounded-2xl border border-white/10 bg-white/[0.04] p-3 text-xs text-cream/80" data-testid="registry-open-costs">
          {current && !current.value && !current.error ? <p role="status" className="flex items-center gap-2"><LoaderCircle aria-hidden="true" className="size-4 animate-spin" />{copy.modal.gettingQuote}</p> : null}
          {current?.error ? <p role="alert">{copy.reason(current.error)}</p> : null}
          {quoted ? <p>{copy.modal.range(price(quoted.range.lowerPrice), price(quoted.range.upperPrice), quoted.range.units, descriptor.meta.rangeUnit)}</p> : null}
          {quoted?.rangeSide ? <p data-testid="registry-open-range-status" title={copy.modal.statusTitle}>{copy.modal.status(quoted.rangeSide)}</p> : null}
          {rent.lines.length ? rent.lines.map((line) => <p key={line}>{copy.modal.rent(line)}</p>) : descriptor.meta.rent ? <p>{copy.modal.rent(descriptor.meta.rent.disclosure)}</p> : null}
          <p>{copy === OPEN_COPY.en ? feeCopyFor(descriptor, "open", "into the pool tokens") : copy.modal.feeLine(descriptor.meta.feePolicy.open, "into the pool tokens")}{quoted && token && /^\d+$/.test(quoted.platformFeeRaw) && quoted.platformFeeRaw !== "0" ? copy.modal.feeAbout(formatAmount(quoted.platformFeeRaw, token.decimals), String(token.symbol)) : ""}</p>
          <p>{copy === OPEN_COPY.en ? `${NETWORK_FEE_COPY} ${SOL_RESERVE_COPY}` : `${copy.modal.networkFee}${copy.modal.solReserve}`}</p>
          {steps > 1 ? <p>{copy.modal.approveSteps(steps)}</p> : null}
          {solUnknown ? <p role="alert" data-testid="registry-open-sol-unknown">{copy.reason(solUnknown)}</p> : null}
          {solShort ? <p role="alert" data-testid="registry-open-sol-short">{solShortCopy(solNeed + solDeposit, balances!.sol!, copy)}</p> : null}
          {blocked ? <p role="alert" data-testid="registry-open-blocked">{copy.reason(blocked)}</p> : null}
          {tooSmall ? <p role="alert" data-testid="registry-open-too-small">{copy.reason(tooSmall)}</p> : null}
        </div>
        <TxStatus tx={tx} walletNote={walletNote} successText={copy.modal.success} />
      </>}
      connected={connected}
      onConnect={connect}
      submitLabel={stepText ? `${stepText}…` : copy.modal.create}
      onSubmit={() => { void submit(); }}
      submitDisabled={!ready}
      submitBusy={tx.locked}
      submitBusyLabel={stepText ? `${stepText}…` : copy.modal.create}
      submitTestId="registry-open-submit"
    />
  </div>;
}
