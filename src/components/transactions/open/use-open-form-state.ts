"use client";
import { useCallback, useState } from "react";
import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { EMPTY_POOL_PREVIEW, previewAmountForMint, type PoolPreviewParams } from "@/lib/pool-preview-params";

/** The open form's inputs: the funding asset, the amount, and the range (a preset, custom prices, or band ticks). */
export function useOpenFormState(preview: PoolPreviewParams = EMPTY_POOL_PREVIEW) {
  const [inputMint, setInputMintState] = useState<string | null>(null);
  const [inputKind, setInputKind] = useState<"native" | "token">("token");
  const [amountOverride, setAmountOverride] = useState<string | null>(null);
  const [rangePreset, setRangePreset] = useState<OpenRangePreset>(preview.preset ?? "standard");
  const [centerOnParity, setCenterOnParity] = useState(true);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [tickLower, setTickLower] = useState<number | null>(null);
  const [tickUpper, setTickUpper] = useState<number | null>(null);
  const amount = amountOverride ?? previewAmountForMint(inputMint, preview.amount);
  const setAmount = useCallback((value: string) => { setAmountOverride(value); }, []);
  const setInputMint = useCallback((mint: string | null) => {
    setInputMintState((current) => {
      if (current !== mint) setAmountOverride(null);
      return mint;
    });
  }, []);
  const setBandTicks = useCallback((ticks: { tickLower: number; tickUpper: number } | null) => {
    setTickLower(ticks?.tickLower ?? null);
    setTickUpper(ticks?.tickUpper ?? null);
  }, []);
  /** The wallet scan's default input, or none when the wallet disconnects (the kind is kept). */
  const pickInput = useCallback((pick: { mint: string; kind: "native" | "token" } | null) => {
    if (!pick) { setInputMint(null); return; }
    setInputMint(pick.mint);
    setInputKind(pick.kind);
  }, [setInputMint]);
  return {
    inputMint, inputKind, amount, rangePreset, centerOnParity, minPrice, maxPrice, tickLower, tickUpper,
    setInputMint, setInputKind, setAmount, setRangePreset, setCenterOnParity, setMinPrice, setMaxPrice, setTickLower, setTickUpper,
    setBandTicks, pickInput,
  };
}
