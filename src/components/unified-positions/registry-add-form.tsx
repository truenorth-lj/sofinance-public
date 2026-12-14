"use client";

/**
 * Add to an existing registry position through the shared Add panel.
 * Supported mints come from `descriptor.meta.depositInputs`. Quote, prepare and submit stay on the existing
 * `/api/dex/[dex]/quote-add` and `add` routes. Nothing here names a DEX.
 */
import { useEffect, useMemo, useState } from "react";
import { formatAmount, parseTokenAmount } from "@sofinance/engine/amount";
import { NATIVE_SOL_MINT, USDC_MINT } from "@sofinance/engine/ids";
import type { TokenMetadata } from "@sofinance/engine/token-metadata";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { AddCheckRefusedError, DEPOSIT_MINIMUM_UNAVAILABLE, addMaxAllowanceLamports, addPositionRefLabel, depositInputTokens, depositTooSmallMessage, fetchAddQuote, maxNativeSolAddLamports, type AddQuote, type DexDescriptor } from "@/lib/dex/client";
import { CANCEL_CHECK_PENDING_COPY } from "@/lib/tx-pipeline";
import type { PositionKey, TokenRef, UnifiedPosition } from "@/lib/unified-positions/model";
import { useSolUsdcPrices } from "../use-sol-usdc-price";
import { AddLiquiditySection, addAvailableText } from "../add-liquidity-section";
import { registryAddPreview } from "../add-liquidity-preview";
import { feeCopyFor } from "./registry-tools";

const ADD_CHECK_DEBOUNCE_MS = 400;

/** Spendable raw units for Max and the available line: only native SOL withholds the reserve, fees and new ATA rent. A wSOL token balance is not treated as lamports. */
function spendableDepositRaw(asset: { kind: string; mint: string; balance: string; totalBalance: string }, allowanceLamports: bigint): bigint {
  if (asset.kind === "native") return maxNativeSolAddLamports(BigInt(asset.totalBalance), allowanceLamports);
  return BigInt(asset.balance);
}


function useAddCheck(dexId: string, positionKey: string, owner: string | null, input: { token: string; amountRaw: string } | null, paused: boolean) {
  const key = owner && input ? JSON.stringify({ owner, positionKey, input }) : "";
  const [check, setCheck] = useState<{ key: string; value?: AddQuote; failed?: boolean; refusal?: string } | null>(null);
  useEffect(() => {
    if (!key || paused) return;
    const aborter = new AbortController();
    const timer = window.setTimeout(() => {
      setCheck({ key });
      fetchAddQuote(dexId, JSON.parse(key) as Parameters<typeof fetchAddQuote>[1], aborter.signal)
        .then((value) => setCheck({ key, value }))
        .catch((error: unknown) => {
          if (aborter.signal.aborted) return;
          setCheck({ key, failed: true, ...(error instanceof AddCheckRefusedError ? { refusal: error.message } : {}) });
        });
    }, ADD_CHECK_DEBOUNCE_MS);
    return () => { aborter.abort(); window.clearTimeout(timer); };
  }, [key, dexId, paused]);
  const current = check?.key === key ? check : null;
  return { pending: Boolean(key) && !paused && (!current || (!current.value && !current.failed)), quote: current?.value ?? null, failed: Boolean(current?.failed), refusal: current?.refusal ?? null };
}

type Send = (fields: { descriptor: DexDescriptor; positionKey: PositionKey; input: { token: string; amountRaw: string } }) => void;

type RegistryAddSend = {
  send: Send;
  connected: boolean;
  connect: () => void;
  owner: string | null;
  locked: boolean;
  lockedByOther: boolean;
  cancelPending: boolean;
  status: string;
  signature: string | null;
  error: string | null;
  retryable: boolean;
  retry: () => void;
};

const BUTTON = "inline-flex w-full items-center justify-center gap-2 rounded-full bg-lemon px-5 py-4 text-sm font-semibold text-ink transition-colors hover:bg-[#fff27f]";

function inputUsd(mint: string, prices: { rate: number | null; usdcUsd: number | null }): number | null {
  if (mint === USDC_MINT) return prices.usdcUsd ?? 1;
  if (mint === NATIVE_SOL_MINT) return prices.rate;
  return null;
}

export function RegistryAddForm({
  position, descriptor, assets = [], metadata = {}, symbolOf, op,
}: {
  position: UnifiedPosition;
  descriptor: DexDescriptor;
  assets?: readonly WalletAsset[];
  metadata?: Record<string, TokenMetadata>;
  symbolOf: (token: TokenRef) => string;
  op: RegistryAddSend;
}) {
  const prices = useSolUsdcPrices();
  const copy = OPEN_COPY[useLocale()];
  const allowance = useMemo(
    () => addMaxAllowanceLamports([position.tokenA.id, position.tokenB.id], assets),
    [position.tokenA.id, position.tokenB.id, assets],
  );
  const tokens = useMemo(() => depositInputTokens(descriptor.meta.depositInputs, position), [descriptor, position]);
  const supported = useMemo(() => new Set(tokens.map((token) => token.id)), [tokens]);
  const unsupportedMints = useMemo(() => new Set(assets.filter((asset) => !supported.has(asset.mint)).map((asset) => asset.mint)), [assets, supported]);
  const held = useMemo(() => assets.filter((asset) => asset.eligible && supported.has(asset.mint)), [assets, supported]);
  const defaultAsset = tokens.map((token) => held.find((asset) => asset.mint === token.id)).find(Boolean) ?? null;
  const [pick, setPick] = useState<{ key: string; kind: WalletAsset["kind"]; mint: string } | null>(null);
  const [amountState, setAmountState] = useState<{ key: string; kind: string; mint: string; amount: string }>({ key: "", kind: "", mint: "", amount: "" });
  const picked = pick?.key === position.key ? pick : null;
  const selected = (picked && held.find((asset) => asset.kind === picked.kind && asset.mint === picked.mint)) ?? defaultAsset ?? undefined;
  const mint = selected?.mint ?? "";
  const amount = amountState.key === position.key && amountState.kind === (selected?.kind ?? "") && amountState.mint === mint ? amountState.amount : "";
  const setAmount = (next: string) => { if (selected) setAmountState({ key: position.key, kind: selected.kind, mint, amount: next }); };
  const token = tokens.find((item) => item.id === mint);
  const symbol = selected ? symbolOf({ id: selected.mint, symbol: token?.symbol ?? null, decimals: selected.decimals }) : token ? symbolOf(token) : "Input asset";
  let raw: bigint | null = null;
  let problem = "";
  if (token && amount.trim()) {
    try { raw = parseTokenAmount(amount.trim(), token.decimals); } catch { problem = `Enter an amount with at most ${token.decimals} decimals.`; }
    if (raw !== null && raw <= 0n) { problem = "Enter an amount above zero."; raw = null; }
    if (raw !== null && selected && raw > spendableDepositRaw(selected, allowance)) {
      if (selected.kind === "native") {
        problem = copy.modal.addSolShortfall(formatAmount(selected.totalBalance, token.decimals));
      } else {
        problem = copy.modal.notEnough(symbol, formatAmount(selected.balance, token.decimals));
      }
      raw = null;
    }
  }
  const input = token && raw !== null ? { token: token.id, amountRaw: raw.toString() } : null;
  const check = useAddCheck(descriptor.id, position.key, op.connected ? op.owner : null, input, op.locked);
  // A refusal says why (and a retry cannot help); any other failed check is "try again", never skipped.
  const tooSmall = !token ? null : check.failed ? (check.refusal ?? DEPOSIT_MINIMUM_UNAVAILABLE)
    : depositTooSmallMessage(check.quote?.depositMinimum, { id: token.id, decimals: token.decimals, symbol });
  const submit = () => {
    if (!op.connected) { op.connect(); return; }
    if (!token || raw === null || tooSmall || check.pending || op.locked) return;
    op.send({ descriptor, positionKey: position.key, input: { token: token.id, amountRaw: raw.toString() } });
  };
  const actionLoading = op.connected && (op.locked || (check.pending && !tooSmall));
  const buttonLabel = !op.connected ? "Connect wallet"
    : op.status === "preparing" ? "Preparing latest transaction…"
    : op.status === "wallet" ? "Confirm in your wallet…"
    : op.status === "checking" ? "Checking Solana…"
    : op.status === "confirming" ? "Confirming on Solana…"
    : op.status === "expiring" ? CANCEL_CHECK_PENDING_COPY
    : op.cancelPending ? CANCEL_CHECK_PENDING_COPY
    : check.pending ? "Estimating liquidity…"
    : "Add liquidity";
  const attemptStatus = op.status === "success" ? "success"
    : op.status === "failed" ? "failed"
    : op.status === "confirming" || op.status === "checking" ? "pending" : "";
  const lockNote = op.lockedByOther
    ? (op.cancelPending ? CANCEL_CHECK_PENDING_COPY : "Another transaction on this position is still in progress. This unlocks when it finishes.")
    : "";
  const pair = `${symbolOf(position.tokenA)} and ${symbolOf(position.tokenB)}`;
  const slippage = descriptor.meta.addUi?.fixedSwapSlippage ?? null;
  const feeLine = feeCopyFor(descriptor, "add", "into the pool tokens", copy === OPEN_COPY.en ? "en" : "zh-hans");
  const amountLabel = token && raw !== null ? `${formatAmount(raw.toString(), token.decimals)} ${symbol}` : null;
  return <AddLiquiditySection
    hidden={false}
    testId="registry-add"
    description={<>Adds liquidity to this position at its current price range. We swap part of your input into {pair} as needed. {feeLine}</>}
    assetOptions={[...assets]}
    selectedAsset={selected}
    metadata={metadata}
    busy={op.locked}
    onSelectAsset={(kind, next) => { if (!supported.has(next) || !held.some((asset) => asset.kind === kind && asset.mint === next)) return; setPick({ key: position.key, kind, mint: next }); }}
    unsupportedMints={unsupportedMints}
    inputUsdPerRawUnit={selected ? inputUsd(selected.mint, prices) : null}
    amount={amount}
    onChangeAmount={setAmount}
    onFillMax={() => { if (selected && token) setAmount(formatAmount(spendableDepositRaw(selected, allowance).toString(), token.decimals, token.decimals)); }}
    inputLabel={symbol}
    amountDisabled={op.locked || !selected}
    availableText={selected ? addAvailableText(spendableDepositRaw(selected, allowance).toString(), selected.decimals) : null}
    priceTolerance={null}
    fixedSlippage={slippage}
    actionDisabled={op.connected && (op.locked || raw === null || Boolean(tooSmall) || check.pending)}
    actionLoading={actionLoading}
    buttonClass={`${BUTTON} ${actionLoading ? "cursor-wait disabled:opacity-100" : "disabled:cursor-not-allowed disabled:opacity-40"}`}
    buttonLabel={buttonLabel}
    onPrimaryAction={submit}
    onReprepare={op.retry}
    addStatus={lockNote}
    connected={op.connected}
    connectionError=""
    displayError={problem || tooSmall || (op.status === "failed" ? op.error : "") || ""}
    alertTestId={tooSmall ? "registry-add-too-small" : undefined}
    showQuoteRecalculate={false}
    onRetryCalculation={() => undefined}
    reprepare={op.status === "failed" && op.retryable}
    preview={registryAddPreview({ pending: check.pending && !op.locked, amountLabel, slippage })}
    showTransactionCard={Boolean(op.signature)}
    attempt={op.signature ? { signature: op.signature, positionMint: position.nativeId } : null}
    positionRefLabel={addPositionRefLabel(descriptor.meta.positionCosigner)}
    visibleAttempt={null}
    attemptStatus={attemptStatus}
  />;
}
