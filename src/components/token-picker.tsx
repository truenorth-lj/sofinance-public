"use client";
import "@/lib/engine-host";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Search, ShieldCheck, X } from "lucide-react";
import { formatAmount } from "@sofinance/engine/amount";
import { NATIVE_SOL_MINT } from "@sofinance/engine/ids";
import type { TokenMetadata } from "@sofinance/engine/token-metadata";
import type { WalletAsset } from "@sofinance/engine/wallet-types";
import { TokenIcon } from "./token-icon";
import { shortAddress } from "@/lib/format/address";
import { rawAmountUsdLabel } from "@/lib/format/token-usd";
import { balanceSymbol } from "@/lib/position-label";

const short = shortAddress;
const displayBalance = (asset: WalletAsset) => {
  const balance = formatAmount(asset.balance, asset.decimals);
  return balance === "0" && BigInt(asset.balance) > 0n ? "<0.000001" : balance;
};

export function assetMetadata(asset: WalletAsset, metadata: Record<string, TokenMetadata>) {
  const item = metadata[asset.mint];
  return item && item.decimals === asset.decimals &&
    (asset.kind === "native" || !item.tokenProgram || item.tokenProgram === asset.tokenProgram) ? item : null;
}

export function assetSymbol(asset: WalletAsset, item: TokenMetadata | null) {
  return balanceSymbol(asset.mint, asset.kind, item?.symbol || short(asset.mint));
}

function assetName(asset: WalletAsset, item: TokenMetadata | null) {
  return asset.kind === "native" ? "Solana" : item?.name || "Name not indexed";
}

function AssetRow({ asset, item, selected, onSelect, blockedLabel }: {
  asset: WalletAsset; item: TokenMetadata | null; selected: boolean; onSelect: () => void;
  /** Set on rows the product does not accept yet. Hover and AT read this; the row cannot be chosen. */
  blockedLabel?: string;
}) {
  const symbol = assetSymbol(asset, item);
  const content = <>
    <TokenIcon symbol={symbol} icon={item?.icon || null} />
    <span className="min-w-0 flex-1 text-left">
      <span className="flex min-w-0 flex-wrap items-center gap-1.5">
        <span className="truncate text-sm font-semibold text-cream sm:text-base">{symbol}</span>
        {item?.isVerified && <ShieldCheck className="h-4 w-4 shrink-0 text-smoke" aria-label="Jupiter verified" />}
      </span>
      <span className="mt-0.5 block truncate text-xs text-smoke">{assetName(asset, item)} · {short(asset.mint)}</span>
      {!asset.eligible && !blockedLabel && <span className="mt-1 block text-xs leading-4 text-smoke">{asset.reason || "Not available for deposit"}</span>}
    </span>
    <span className="shrink-0 text-right" title={formatAmount(asset.balance, asset.decimals, asset.decimals)}><span className="block text-sm font-medium tabular-nums text-cream/90">{displayBalance(asset)}</span>{selected && <Check className="ml-auto mt-1 h-4 w-4 text-cream" />}</span>
  </>;
  const rowProps = { "data-kind": asset.kind, "data-mint": asset.mint };
  if (asset.eligible && !blockedLabel) {
    return <button type="button" {...rowProps} onClick={onSelect} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 text-left transition-colors hover:bg-white/[0.04] focus-visible:outline-2 focus-visible:outline-white/30 ${selected ? "bg-white/[0.06]" : ""}`}>{content}</button>;
  }
  return (
    <div {...rowProps} aria-disabled="true" title={blockedLabel} className={`flex w-full items-center gap-3 rounded-2xl px-3 py-3 opacity-60${blockedLabel ? " cursor-not-allowed" : ""}`}>
      {content}
      {blockedLabel ? <span className="sr-only">{blockedLabel}</span> : null}
    </div>
  );
}

function exactBalance(asset: WalletAsset) {
  return formatAmount(asset.balance, asset.decimals, asset.decimals);
}

export function TokenPicker({ assets, selectedAsset, metadata, disabled, onSelect, inputUsdPerRawUnit, id, labelledBy = "asset-label", placeholder, unsupportedMints, unsupportedLabel = "Not supported yet" }: {
  assets: WalletAsset[]; selectedAsset: WalletAsset | undefined; metadata: Record<string, TokenMetadata>;
  disabled: boolean; onSelect: (kind: WalletAsset["kind"], mint: string) => void;
  inputUsdPerRawUnit?: number | null;
  /** Associates the trigger with an external field label (`htmlFor`). */
  id?: string;
  labelledBy?: string;
  /** Shown when the wallet has assets but none is selected. */
  placeholder?: string;
  /**
   * Wallet mints listed after the selectable ones, dimmed, and not choosable.
   * Omit it when every eligible wallet asset can be added (the selected Raydium flow). Pass it when deposit inputs are a closed set.
   */
  unsupportedMints?: ReadonlySet<string>;
  /** Hover `title` and accessible name for an unsupported row. English unless the caller localizes it. */
  unsupportedLabel?: string;
}) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const dialogRef = useRef<HTMLDialogElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    const dialog = dialogRef.current;
    if (!dialog) return;
    if (open && !dialog.open) { dialog.showModal(); searchRef.current?.focus(); }
    if (!open && dialog.open) dialog.close();
  }, [open]);
  const search = query.trim().toLowerCase();
  const matching = assets.filter((asset) => {
    const item = assetMetadata(asset, metadata);
    const aliases = asset.kind === "token" && asset.mint === NATIVE_SOL_MINT ? "WSOL wrapped SOL" : "";
    return !search || [asset.mint, assetSymbol(asset, item), assetName(asset, item), asset.reason || "", aliases]
      .some((value) => value.toLowerCase().includes(search));
  });
  const isUnsupported = (asset: WalletAsset) => unsupportedMints?.has(asset.mint) ?? false;
  const usable = matching.filter((asset) => asset.eligible && !isUnsupported(asset));
  const unavailable = matching.filter((asset) => !asset.eligible && !isUnsupported(asset));
  const unsupported = matching.filter(isUnsupported);
  const selectedItem = selectedAsset ? assetMetadata(selectedAsset, metadata) : null;
  const selectedBalanceUsd = selectedAsset && inputUsdPerRawUnit !== null && inputUsdPerRawUnit !== undefined
    ? rawAmountUsdLabel(selectedAsset.balance, selectedAsset.decimals, inputUsdPerRawUnit)
    : null;
  return <>
    <button ref={triggerRef} id={id} type="button" aria-labelledby={labelledBy} aria-haspopup="dialog" aria-expanded={open}
      disabled={disabled} onClick={() => setOpen(true)}
      className="mt-2 flex min-h-20 w-full items-center gap-3 rounded-2xl border border-white/12 bg-char px-4 py-3 text-left transition-colors hover:border-white/20 focus-visible:outline-2 focus-visible:outline-white/30 disabled:cursor-not-allowed disabled:opacity-50">
      {selectedAsset ? <><TokenIcon symbol={assetSymbol(selectedAsset, selectedItem)} icon={selectedItem?.icon || null} />
        <span className="min-w-0 flex-1"><span className="block truncate text-base font-semibold text-cream">{assetSymbol(selectedAsset, selectedItem)}</span><span className="block truncate text-xs text-smoke">{assetName(selectedAsset, selectedItem)} · {short(selectedAsset.mint)}</span></span>
        <span className="hidden shrink-0 text-right text-xs text-smoke sm:block" title={formatAmount(selectedAsset.balance, selectedAsset.decimals, selectedAsset.decimals)}>Balance<span className="mt-1 block text-sm font-semibold tabular-nums text-cream/90">{displayBalance(selectedAsset)}</span>{selectedBalanceUsd && <span className="mt-0.5 block text-xs tabular-nums text-smoke/70">{selectedBalanceUsd}</span>}</span>
      </> : <span className="min-w-0 flex-1 truncate text-sm text-smoke">{assets.length ? (placeholder ?? "Select wallet asset") : "No wallet assets found"}</span>}
      <ChevronDown className="h-4 w-4 shrink-0 text-smoke" />
    </button>
    <dialog ref={dialogRef} aria-labelledby="asset-dialog-title" onClose={() => { setOpen(false); setQuery(""); triggerRef.current?.focus(); }}
      onClick={(event) => { if (event.target === event.currentTarget) setOpen(false); }}
      className="fixed inset-x-0 bottom-0 top-auto m-0 max-h-[85dvh] w-full max-w-[100vw] overflow-hidden rounded-t-[20px] border border-white/12 bg-canvas p-0 text-cream shadow-2xl shadow-black/60 backdrop:bg-black/80 backdrop:backdrop-blur-sm sm:inset-0 sm:m-auto sm:max-h-[78vh] sm:max-w-xl sm:rounded-[28px]">
      <div className="flex max-h-[85dvh] flex-col sm:max-h-[78vh]">
        <div className="border-b border-white/12 px-5 pb-4 pt-5 sm:px-6">
          <div className="flex items-start justify-between gap-4"><div><h2 id="asset-dialog-title" className="text-lg font-semibold text-cream">Select input asset</h2><p className="mt-1 text-xs text-smoke">Only listing assets discovered in this wallet; verify name and mint.</p></div><button type="button" aria-label="Close asset selection" onClick={() => setOpen(false)} className="rounded-full p-2 text-smoke hover:bg-white/[0.06] hover:text-cream"><X className="h-5 w-5" /></button></div>
          <div className="mt-5 flex items-center gap-3 rounded-2xl border border-white/12 bg-char px-3.5 py-2.5 focus-within:border-white/20"><Search className="h-4 w-4 shrink-0 text-smoke" /><input ref={searchRef} type="search" aria-label="Search assets" placeholder="Search name、symbol or mint" value={query} onChange={(event) => setQuery(event.target.value)} className="min-w-0 flex-1 bg-transparent text-base sm:text-sm text-cream outline-none placeholder:text-smoke/70" /></div>
        </div>
        <div className="min-h-0 overflow-y-auto overscroll-contain px-2 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] pt-3 sm:px-3 sm:pb-5">
          {usable.length > 0 && <><p className="px-3 pb-1 pt-2 text-[11px] font-semibold uppercase tracking-[0.16em] text-smoke/70">Available for input · {usable.length}</p>{usable.map((asset) => <AssetRow key={`${asset.kind}:${asset.mint}`} asset={asset} item={assetMetadata(asset, metadata)} selected={selectedAsset?.mint === asset.mint && selectedAsset.kind === asset.kind} onSelect={() => { onSelect(asset.kind, asset.mint); setOpen(false); }} />)}</>}
          {unavailable.length > 0 && <><p className="px-3 pb-1 pt-5 text-[11px] font-semibold uppercase tracking-[0.16em] text-smoke/70">Not available for deposit · {unavailable.length}</p>{unavailable.map((asset) => <AssetRow key={`${asset.kind}:${asset.mint}`} asset={asset} item={assetMetadata(asset, metadata)} selected={false} onSelect={() => undefined} />)}</>}
          {unsupported.length > 0 && <div className="pt-2">{unsupported.map((asset) => <AssetRow key={`${asset.kind}:${asset.mint}`} asset={asset} item={assetMetadata(asset, metadata)} selected={false} blockedLabel={unsupportedLabel} onSelect={() => undefined} />)}</div>}
          {!matching.length && <p className="px-3 py-12 text-center text-sm text-smoke">No wallet assets matching search criteria</p>}
        </div>
      </div>
    </dialog>
    {selectedAsset && <details className="mt-2 text-[11px] leading-5 text-smoke/70">
      <summary className="cursor-pointer">Asset address and balance source</summary>
      <p className="mt-2 break-all">Mint {selectedAsset.mint} · Available for input ATA/SOL balance {exactBalance(selectedAsset)}{typeof selectedAsset.totalBalance === "string" && selectedAsset.totalBalance !== selectedAsset.balance ? `; wallet total holdings ${formatAmount(selectedAsset.totalBalance, selectedAsset.decimals, selectedAsset.decimals)}` : ""}</p>
    </details>}
  </>;
}
