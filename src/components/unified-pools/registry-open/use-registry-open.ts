import { useMemo, useRef, useState } from "react";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import { EMPTY_POOL_PREVIEW, previewAmountForMint, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { preferredOpenInputId } from "@/lib/open-preview-amount";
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
import { useOptionalEvmWalletConnection } from "../../evm-wallet-connection";
import { sendEvmCalls } from "@/lib/base-clmm/evm-steps-client";
import { useWalletConnection } from "../../wallet-connection";
import { useEvmBalances } from "./use-evm-balances";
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
  preview?: PoolPreviewParams;
};

/**
 * State of the registry open modal: wallet and balances, the picked token / amount / range, the same-asset strategy,
 * the debounced quote, the SOL budget and the step-by-step submit through `dexTxAdapter("open")` +
 * `useTxPipeline().runSteps`. The modal only lays out what this returns.
 */
export function useRegistryOpen({ pool, descriptor, ranges, apr, preview = EMPTY_POOL_PREVIEW }: RegistryOpenInput) {
  const copy = OPEN_COPY[useLocale()];
  const evmChain = descriptor.meta.evmChainId ?? null;
  const evm = useOptionalEvmWalletConnection();
  const solana = useWalletConnection();
  const txWallet = useTxWallet();
  const adapter = useMemo(() => dexTxAdapter("open"), []);
  const tx = useTxPipeline(adapter, txWallet, { scope: `open:${pool.key}`, inlineErrors: true });
  const relayStore = useRef(createJupiterRelayStore());
  const solanaBalances = useWalletBalances(evmChain ? null : (solana.address || null));
  const payload = ranges instanceof Error ? null : ranges;
  const tokens = useMemo(() => openInputs(pool, descriptor, poolDecimals(pool, payload)), [pool, descriptor, payload]);
  const tokenIds = useMemo(() => tokens.map((item) => item.id), [tokens]);
  const takesSol = takesNativeSol(descriptor);
  const solRefused = refusesSol(pool, descriptor);
  const evmBalances = useEvmBalances(evmChain ? evm?.wallet ?? null : null, tokenIds);
  const balances = evmChain ? evmBalances : solanaBalances;
  const wallet = evmChain ? evm?.wallet?.address : solana.address;
  const connected = evmChain ? Boolean(evm?.wallet) && evm?.chainId === evmChain : solana.connected;
  const connect = () => { if (evmChain) void evm?.connect(evmChain); else solana.connect(); };
  const haveOf = (id: string): string | undefined => walletHolding(id, evmChain ? false : takesSol, balances);
  const presets = useMemo(() => (payload ? presetOptions(payload.presets, descriptor, apr) : []), [payload, descriptor, apr]);
  const [tokenId, setTokenId] = useState("");
  const [presetId, setPresetId] = useState<RangeAprPresetId | "">(preview.preset ?? "");
  const [amountOverride, setAmountOverride] = useState<string | null>(null);
  const [centerOnParity, setCenterOnParity] = useState(true);
  const [evmBusy, setEvmBusy] = useState(false);
  const [evmError, setEvmError] = useState<string | null>(null);
  const centerUnit = payload?.centerUnit ?? payload?.parityUnit;
  const canCenterOnParity = Number.isSafeInteger(centerUnit);
  const token = tokens.find((item) => item.id === tokenId) ?? tokens.find((item) => item.id === preferredOpenInputId(tokens)) ?? tokens[0];
  const amount = amountOverride ?? previewAmountForMint(token?.id, preview.amount);
  const setAmount = (value: string) => { setAmountOverride(value); };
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
  const current = useOpenQuote(descriptor.id, requestKey, wallet, evmChain ? evmBusy : tx.locked);
  const quoted = current?.value ?? null;
  const rent = openRentLines(quoted?.rent);
  const sol = openSolBudget({ quoted, rentLamports: rent.totalLamports, balances,
    nativeDeposit: token?.id === NATIVE_SOL_MINT && takesSol && raw !== null ? raw : 0n });

  const [prepared, setPrepared] = useState<DexPreparedStep["result"] | null>(null);
  const submit = async () => {
    if (!request) return;
    if (evmChain && evm) {
      setEvmBusy(true);
      setEvmError(null);
      try {
        const signer = evm.wallet ?? await evm.connect(evmChain);
        if (evm.chainId !== evmChain) await evm.switchTo(evmChain);
        const signatures: string[] = [];
        let planToken: string | undefined;
        for (let step = 1; step <= descriptor.meta.openSteps.max; step += 1) {
          const response = await fetch(`/api/dex/${encodeURIComponent(descriptor.id)}/open`, {
            method: "POST", headers: { "content-type": "application/json" },
            body: JSON.stringify({ request: { ...request, owner: signer.address }, step, priorSignatures: signatures, ...(planToken ? { planToken } : {}) }),
          });
          const preparedStep = await response.json() as { error?: string; done?: boolean; planToken?: string; prepared?: { kind: string; to: `0x${string}`; data: `0x${string}`; value: string; chainId: number } };
          if (!response.ok || preparedStep.prepared?.kind !== "evm-tx") throw new Error(preparedStep.error || "This open could not be prepared.");
          planToken = preparedStep.planToken;
          const [hash] = await sendEvmCalls({ provider: signer.provider, from: signer.address, switchTo: evm.switchTo, calls: [preparedStep.prepared] });
          signatures.push(hash!);
          if (preparedStep.done) return;
        }
      } catch (error) {
        setEvmError(error instanceof Error && error.message ? error.message : "This open could not be prepared.");
      } finally { setEvmBusy(false); }
      return;
    }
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
  const ready = evmChain
    ? Boolean(connected && request && quoted && !blocked && !tooSmall && !evmBusy)
    : Boolean(connected && request && quoted && !blocked && !tooSmall && !sol.solUnknown && !sol.solShort && !tx.locked && tx.status !== "success");
  const steps = quoted?.steps ?? descriptor.meta.openSteps.max;
  const walletNoteEn = tx.status === "wallet" && prepared ? tokenAccountRentLine(prepared.createsTokenAccounts, (mint) => tokens.find((item) => item.id === mint)?.symbol ?? "token") : null;
  const walletNote = walletNoteEn ? copy.modal.rent(walletNoteEn) : null;
  const stepText = tx.step?.of && tx.step.of > 1 && tx.locked ? copy.modal.step(tx.step.step, tx.step.of) : null;

  return {
    copy, connected, connect, tx, balances, payload, token, tokens, solRefused, presets, preset, pickerSelected, unavailable, aprState,
    amount, problem, canCenterOnParity, centerOnParity, setCenterOnParity, sameAsset, current, quoted, rent, sol,
    blocked, tooSmall, ready, steps, walletNote, stepText, evmError, submit,
    assets: assetOptions(tokens, haveOf),
    rangesError: rangesErrorText(ranges),
    selectToken: (id: string) => {
      if (id !== (token?.id ?? "")) setAmountOverride(null);
      setTokenId(id);
    },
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
