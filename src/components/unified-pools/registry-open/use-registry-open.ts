import { useMemo, useRef, useState } from "react";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { depositTooSmallMessage, dexTxAdapter, type DexDescriptor, type DexPreparedStep, type DexStepInput, type OpenRanges } from "@/lib/dex/client";
import { createJupiterRelayStore } from "@/lib/jupiter/browser-relay";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { unitCenterWithCurrentFallback } from "@/lib/open-range-center";
import type { PoolRangeAprPayload, RangeAprPresetId } from "@/lib/range-apr/types";
import type { UnifiedPool } from "@/lib/unified-pools/model";
import { useTxPipeline } from "../../transactions/use-tx-pipeline";
import { openRentLines, tokenAccountRentLine } from "../../unified-positions/registry-tools";
import { useTxWallet } from "../../use-tx-wallet";
import { useWalletConnection } from "../../wallet-connection";
import { assetOptions, aprStateOf, fallbackOpenRange, maxFillAmount, openInputs, openRequestFor, openSolBudget, parseOpenAmount, poolDecimals,
  preferredOpenPresetId, presetOptions, rangesErrorText, refusesSol, takesNativeSol, unavailableReasons, walletHolding } from "./registry-open-model";
import { useOpenQuote } from "./use-open-quote";
import { useSameAssetRange } from "./use-same-asset-range";
import { useWalletBalances } from "./use-wallet-balances";

type RegistryOpenInput = {
  pool: UnifiedPool;
  descriptor: DexDescriptor;
  ranges: OpenRanges | Error | null;
  apr: PoolRangeAprPayload | Error | null;
};

/**
 * State of the registry open modal: wallet and balances, the picked token / amount / range, the same-asset strategy,
 * the debounced quote, the SOL budget and the step-by-step submit through `dexTxAdapter("open")` +
 * `useTxPipeline().runSteps`. The modal only lays out what this returns.
 */
export function useRegistryOpen({ pool, descriptor, ranges, apr }: RegistryOpenInput) {
  const copy = OPEN_COPY[useLocale()];
  const { address: wallet, connected, connect } = useWalletConnection();
  const txWallet = useTxWallet();
  const adapter = useMemo(() => dexTxAdapter("open"), []);
  const tx = useTxPipeline(adapter, txWallet, { scope: `open:${pool.key}`, inlineErrors: true });
  const relayStore = useRef(createJupiterRelayStore());
  const balances = useWalletBalances(wallet || null);
  const payload = ranges instanceof Error ? null : ranges;
  const tokens = useMemo(() => openInputs(pool, descriptor, poolDecimals(pool, payload)), [pool, descriptor, payload]);
  const takesSol = takesNativeSol(descriptor);
  const solRefused = refusesSol(pool, descriptor);
  const haveOf = (id: string): string | undefined => walletHolding(id, takesSol, balances);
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
  const unavailable = useMemo(() => unavailableReasons(presets), [presets]);
  const aprState = aprStateOf(apr);
  const pickerSelected = preset?.id ?? "standard";
  const sameAsset = useSameAssetRange(pool, descriptor, apr, preset?.id, preset?.id ?? pickerSelected);

  const { raw, problem } = parseOpenAmount(amount, token, token ? haveOf(token.id) : undefined, copy);
  const usedCenter = canCenterOnParity && preset && centerOnParity
    ? unitCenterWithCurrentFallback(
      centerUnit!,
      Number.isSafeInteger(payload?.currentUnit) ? payload!.currentUnit! : centerUnit!,
      preset.units,
    )
    : null;
  const request = openRequestFor({ poolId: pool.poolAddress, token, preset, raw, sameAsset: Boolean(sameAsset.sameAssetContext),
    strategyUnits: sameAsset.strategyUnits, fallback: fallbackOpenRange(preset, usedCenter) });
  const requestKey = request ? JSON.stringify(request) : "";
  const current = useOpenQuote(descriptor.id, requestKey, wallet, tx.locked);
  const quoted = current?.value ?? null;
  const rent = openRentLines(quoted?.rent);
  const sol = openSolBudget({ quoted, rentLamports: rent.totalLamports, balances,
    nativeDeposit: token?.id === NATIVE_SOL_MINT && takesSol && raw !== null ? raw : 0n });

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
  const ready = Boolean(connected && request && quoted && !blocked && !tooSmall && !sol.solUnknown && !sol.solShort && !tx.locked && tx.status !== "success");
  const steps = quoted?.steps ?? descriptor.meta.openSteps.max;
  const walletNoteEn = tx.status === "wallet" && prepared ? tokenAccountRentLine(prepared.createsTokenAccounts, (mint) => tokens.find((item) => item.id === mint)?.symbol ?? "token") : null;
  const walletNote = walletNoteEn ? copy.modal.rent(walletNoteEn) : null;
  const stepText = tx.step?.of && tx.step.of > 1 && tx.locked ? copy.modal.step(tx.step.step, tx.step.of) : null;

  return {
    copy, connected, connect, tx, balances, payload, token, tokens, solRefused, presets, preset, pickerSelected, unavailable, aprState,
    amount, problem, canCenterOnParity, centerOnParity, setCenterOnParity, sameAsset, current, quoted, rent, sol,
    blocked, tooSmall, ready, steps, walletNote, stepText, submit,
    assets: assetOptions(tokens, haveOf),
    rangesError: rangesErrorText(ranges),
    selectToken: (id: string) => { setTokenId(id); setAmount(""); },
    setAmount,
    selectPreset: (id: RangeAprPresetId | "custom") => { if (id !== "custom") setPresetId(id); },
    fillMax: () => {
      // Native SOL keeps what the open itself needs (rent, fees, reserve) once the quote has priced it.
      const max = maxFillAmount(token, token ? haveOf(token.id) : undefined, takesSol, sol.solNeed);
      if (max !== null) setAmount(max);
    },
  };
}

export type RegistryOpenState = ReturnType<typeof useRegistryOpen>;
