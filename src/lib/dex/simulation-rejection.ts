import { BYREAL_CLMM_PROGRAM_ID } from "./byreal-clmm/descriptor";
import { METEORA_DLMM_PROGRAM_ID } from "./meteora-dlmm/descriptor";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "./orca-whirlpool/descriptor";
import { RAYDIUM_CLMM_PROGRAM_ID } from "./raydium-clmm/descriptor";

/** User-facing venue names for simulation rejections. Never a hardcoded neighbour DEX. */
export const DEX_VENUE_NAME: Readonly<Record<string, string>> = Object.freeze({
  "byreal-clmm": "Byreal",
  "orca-whirlpool": "Orca",
  "raydium-clmm": "Raydium",
  "meteora-dlmm": "Meteora",
});

const VENUE_BY_PROGRAM: Readonly<Record<string, string>> = Object.freeze({
  [BYREAL_CLMM_PROGRAM_ID]: "Byreal",
  [ORCA_WHIRLPOOL_PROGRAM_ID]: "Orca",
  [RAYDIUM_CLMM_PROGRAM_ID]: "Raydium",
  [METEORA_DLMM_PROGRAM_ID]: "Meteora",
});

export type SimulationRejection = {
  status: 422;
  code: "SIMULATION_REJECTED" | "INSUFFICIENT_FUNDS";
  message: string;
  venue: string;
};

export function venueNameForDex(dex: string | null | undefined): string {
  if (!dex) return "The pool";
  return DEX_VENUE_NAME[dex] ?? "The pool";
}

export function venueNameFromLogs(logs: readonly string[], fallbackDex?: string | null): string {
  // Prefer the program that actually failed. A successful Raydium (or other)
  // Jupiter hop earlier in the same transaction must not rename a later
  // Byreal/Orca increase_liquidity rejection. Scan from the end so the
  // innermost / last venue failure wins.
  for (let index = logs.length - 1; index >= 0; index--) {
    const match = /^Program ([1-9A-HJ-NP-Za-km-z]{32,44}) failed:/.exec(logs[index]!);
    const venue = match ? VENUE_BY_PROGRAM[match[1]!] : undefined;
    if (venue) return venue;
  }
  return venueNameForDex(fallbackDex);
}

function customCode(err: unknown): number | null {
  if (!err || typeof err !== "object" || !("InstructionError" in err)) return null;
  const detail = (err as { InstructionError: unknown }).InstructionError;
  if (!Array.isArray(detail) || detail.length < 2) return null;
  const inner = detail[1];
  if (inner && typeof inner === "object" && "Custom" in inner && typeof (inner as { Custom: unknown }).Custom === "number") {
    return (inner as { Custom: number }).Custom;
  }
  return null;
}

function textOf(err: unknown, logs: readonly string[]): string {
  return `${typeof err === "string" ? err : JSON.stringify(err)} ${logs.join(" ")}`;
}

/** True when a pre-send simulation failed for a deterministic on-chain reason. */
export function isDeterministicSimulationFailure(err: unknown, logs: readonly string[] = []): boolean {
  if (customCode(err) !== null) return true;
  if (err && typeof err === "object" && "InstructionError" in err) return true;
  const text = textOf(err, logs);
  return /insufficient funds|insufficient lamports|InsufficientFundsForFee|custom program error|PriceSlippageCheck|slippage/i.test(text);
}

/**
 * Plain-English reason for a deterministic pre-send simulation rejection.
 * Never describes the failure as a temporary outage and never says it is safe to retry.
 */
export function simulationRejectionMessage(input: {
  venue: string;
  err: unknown;
  logs?: readonly string[];
  what?: string;
}): string {
  const logs = input.logs ?? [];
  const text = textOf(input.err, logs);
  const code = customCode(input.err);
  const venue = input.venue || "The pool";
  const action = input.what === "add" || input.what === "deposit" ? "deposit" : (input.what || "transaction");

  if (code === 6021 || code === 6017 || /PriceSlippageCheck|price\s*slippage|0x1785|0x1781/i.test(text)) {
    return `${venue} rejected this ${action} because the pool price moved near the position's range boundary, so the required token amount exceeded the deposit cap. Nothing was sent.`;
  }
  if (code === 6018 || /AmountExceedsMax|amount.?0.?max|amount.?1.?max|token.?max/i.test(text)) {
    return `${venue} rejected this ${action} because a required token amount exceeded the deposit cap. Nothing was sent.`;
  }
  if (code === 60 || code === 6001 || /slippage/i.test(text)) {
    return `The swap for this ${action} exceeded its slippage limit. Nothing was sent.`;
  }
  if (/insufficient funds|insufficient lamports|InsufficientFundsForFee|custom program error:\s*0x1\b/i.test(text)) {
    return `Insufficient tokens or SOL for this ${action} after swap slippage or fees. Nothing was sent.`;
  }
  if (/out of range|outside.*(range|tick)|InvalidTick|tick.*range/i.test(text)) {
    return `${venue} rejected this ${action} because the pool price is outside the position's range. Nothing was sent.`;
  }
  return `${venue} rejected this ${action} in simulation. Nothing was sent.`;
}

export function classifySimulationRejection(input: {
  dex?: string | null;
  err: unknown;
  logs?: readonly string[];
  what?: string;
}): SimulationRejection | null {
  const logs = input.logs ?? [];
  if (!isDeterministicSimulationFailure(input.err, logs)) return null;
  const venue = venueNameFromLogs(logs, input.dex);
  const message = simulationRejectionMessage({ venue, err: input.err, logs, what: input.what });
  const insufficient = /Insufficient tokens or SOL/i.test(message);
  return {
    status: 422,
    code: insufficient ? "INSUFFICIENT_FUNDS" : "SIMULATION_REJECTED",
    message,
    venue,
  };
}
