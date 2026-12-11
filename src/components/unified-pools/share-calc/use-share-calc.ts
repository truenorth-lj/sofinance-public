"use client";

import Decimal from "decimal.js";
import { useEffect, useMemo, useRef, useState } from "react";
import { DEFAULT_PLAN_DAYS } from "@/lib/lp-plan-intent";
import { parsePlanAssetAmount, planAssetAmounts } from "@/lib/lp-plan-shares";
import { CALC_COPY } from "@/lib/calc-copy";
import { useLocale } from "@/i18n/locale-context";
import { poolPlanBasis } from "../../plan/pool-plan-basis";
import { POOL_YIELD_NO_DAYS, usePoolYield } from "../../plan/use-pool-yield";
import type { OpenAction } from "../pool-list";
import { shareCalcProjection, type ShareCalcPool } from "./share-calc-model";

/**
 * State of the Calculate dialog: the pool's yield and projection basis, the amount and horizon, the Escape handler and
 * the close button's focus, and what to show while there are no numbers yet.
 */
export function useShareCalc({ pool, open, onClose }: { pool: ShareCalcPool; open: OpenAction; onClose: () => void }) {
  const copy = CALC_COPY[useLocale()];
  const rangeLabel = copy.range;
  const poolYield = usePoolYield(pool.poolAddress);
  const basis = useMemo(() => poolPlanBasis(pool, poolYield), [pool, poolYield]);
  const { symbols, shareSymbol, assetSymbol, unit, notice, best, terms, exit } = basis;
  const { presets, defaultAmount } = planAssetAmounts(shareSymbol);
  const [amountText, setAmountText] = useState<string>(defaultAmount);
  const [days, setDays] = useState<number>(DEFAULT_PLAN_DAYS);
  const [now] = useState(() => Date.now());
  const amount = parsePlanAssetAmount(amountText);
  const closeRef = useRef<HTMLButtonElement>(null);
  const holdLabel = shareSymbol ?? (symbols ? `${symbols.wrappedSymbol} + ${symbols.plainSymbol}` : pool.pairLabel);
  const projection = useMemo(() => (amount ? shareCalcProjection(basis, amount, days) : null), [basis, amount, days]);

  useEffect(() => {
    closeRef.current?.focus();
    const onKey = (event: KeyboardEvent) => { if (event.key === "Escape" && !event.defaultPrevented) onClose(); };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, [onClose]);

  const waiting = !amount
    ? copy.enterAmount(assetSymbol)
    : notice?.kind === "hide"
      ? copy.notice(notice)
      : poolYield.status === "unavailable"
      ? copy.dataReason(poolYield.reason, poolYield.reason === POOL_YIELD_NO_DAYS)
      : copy.reading;
  // Opening from here closes this dialog first, so the open flow is never stacked under it.
  const openFromHere: OpenAction = open.kind === "open" ? { kind: "open", onOpen: () => { onClose(); open.onOpen(); } } : open;
  const plan = projection?.best ?? null;
  const ahead = plan ? new Decimal(plan.vsHold).gte(0) : true;

  return {
    copy, rangeLabel, closeRef,
    amount, amountText, setAmountText, presets, days, setDays, now,
    assetSymbol, shareSymbol, holdLabel, unit, notice, best, terms, exit,
    projection, plan, ahead, waiting, openFromHere,
  };
}

/** The dialog's state, as its views read it. */
export type ShareCalc = ReturnType<typeof useShareCalc>;
