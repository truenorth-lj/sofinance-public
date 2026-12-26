"use client";
import { useCallback, useState } from "react";
import type { OpenRangePreset } from "@sofinance/engine/open-range-presets";
import { DEFAULT_OPEN_PREVIEW_AMOUNT } from "@/lib/open-preview-amount";

/** The open form's inputs: the funding asset, the amount, and the range (a preset, custom prices, or band ticks). */
export function useOpenFormState() {
  const [inputMint, setInputMint] = useState<string | null>(null);
  const [inputKind, setInputKind] = useState<"native" | "token">("token");
  const [amount, setAmount] = useState(DEFAULT_OPEN_PREVIEW_AMOUNT);
  const [rangePreset, setRangePreset] = useState<OpenRangePreset>("standard");
  const [centerOnParity, setCenterOnParity] = useState(true);
  const [minPrice, setMinPrice] = useState("");
  const [maxPrice, setMaxPrice] = useState("");
  const [tickLower, setTickLower] = useState<number | null>(null);
  const [tickUpper, setTickUpper] = useState<number | null>(null);
  const setBandTicks = useCallback((ticks: { tickLower: number; tickUpper: number } | null) => {
    setTickLower(ticks?.tickLower ?? null);
    setTickUpper(ticks?.tickUpper ?? null);
  }, []);
  /** The wallet scan's default input, or none when the wallet disconnects (the kind is kept). */
  const pickInput = useCallback((pick: { mint: string; kind: "native" | "token" } | null) => {
    if (!pick) { setInputMint(null); return; }
    setInputMint(pick.mint);
    setInputKind(pick.kind);
  }, []);
  return {
    inputMint, inputKind, amount, rangePreset, centerOnParity, minPrice, maxPrice, tickLower, tickUpper,
    setInputMint, setInputKind, setAmount, setRangePreset, setCenterOnParity, setMinPrice, setMaxPrice, setTickLower, setTickUpper,
    setBandTicks, pickInput,
  };
}
