import type { OpenFlowResult, OpenStepId, PermitJson, RhcOpenAttempt, RhcPoolView, WalletBalances } from "@/lib/dex/evm-client";
import type { EvmWallet } from "@/lib/rhc-wallet/evm-session";
import { formatUnits, parseUnits } from "viem";
import { rhcOpenClient } from "./rhc-open-client";

/**
 * Pure view model for the Robinhood Chain Uniswap v4 open panel: amount and balance formatting, tick ranges,
 * response parsing and the gates the view reads. No React, no I/O.
 */

const { SIGNATURE_EXPIRED_MESSAGE } = rhcOpenClient.open;
const { parseRhcOpenAttempt } = rhcOpenClient.attempt;
const { rhcDefaultOpenTicks, rhcRangeSide } = rhcOpenClient.range;

export type RhcWallet = EvmWallet;
export type RhcPrepareRequest = { poolId: string; user: string; depositToken: string; amount: string; tickLower: number; tickUpper: number };
export type RhcSigned = { signature: `0x${string}`; permit: PermitJson };
export type RhcSent = { kind: "approve" | "execute"; hash: string; status: "pending" | "success" | "reverted" | "timeout"; positionId?: string | null };
export type RhcExecResult = Extract<OpenFlowResult, { state: "ready" | "confirm_again" }>;
type RhcTicks = { tickLower: number; tickUpper: number };
export type RhcRangeChange = { fromTick: number; toTick: number; previous: RhcTicks; next: RhcTicks };
/** Receipt poll cadence (tests pass a short one). */
export type RhcReceiptPoll = { intervalMs?: number; timeoutMs?: number };
/** `/api/rhc-univ4-open` response body: a flow result, an error, or unparseable. */
export type RhcOpenResponse = OpenFlowResult | { error?: string } | null;
export type RhcOpenHistory = { attempt: RhcOpenAttempt | null; invalid: boolean };

const RANGE_PRESETS = [10, 30, 100] as const;
export const RHC_DEFAULT_HALF_WIDTH: number = RANGE_PRESETS[0];

export const formatRhcAmount = (raw: string | bigint, decimals: number, digits = 6) => {
  const s = formatUnits(BigInt(raw), decimals);
  const [i, f = ""] = s.split(".");
  const frac = f.slice(0, digits).replace(/0+$/, "");
  return frac ? `${i}.${frac}` : i!;
};

export const formatRhcBalance = (v: bigint, decimals = 18) => { const n = Number(formatUnits(v, decimals)); return n === 0 ? "0" : n < 0.000001 ? "<0.000001" : n.toLocaleString("en-US", { maximumFractionDigits: 6 }); };

/** Raw wallet balance of one pool token (0 when the wallet holds none). */
export const rhcTokenBalance = (balances: WalletBalances, token: { address: string }) => balances.tokens[token.address.toLowerCase()] ?? 0n;

/** Deposit asset options: token symbol, followed by the wallet balance once it is known. */
export function rhcOpenAssets(pool: RhcPoolView, balances: WalletBalances | null) {
  const token0Bal = balances ? formatRhcBalance(rhcTokenBalance(balances, pool.token0), pool.token0.decimals) : null;
  const token1Bal = balances ? formatRhcBalance(rhcTokenBalance(balances, pool.token1), pool.token1.decimals) : null;
  return [
    { id: "0", label: token0Bal ? `${pool.token0.symbol} · ${token0Bal}` : pool.token0.symbol },
    { id: "1", label: token1Bal ? `${pool.token1.symbol} · ${token1Bal}` : pool.token1.symbol },
  ];
}

/** Listed Robinhood Chain pools use tick spacing 1: centre on the current tick, or a moved tick the user confirmed. */
export const rhcOpenTicks = (pool: RhcPoolView, tickOverride: number | null, halfWidth: number) =>
  rhcDefaultOpenTicks({ ...pool, tick: tickOverride ?? pool.tick }, halfWidth);

export function parseRhcDepositAmount(amount: string, decimals: number): bigint {
  let wei: bigint;
  try { wei = parseUnits(amount.trim(), decimals); } catch { throw new Error("Enter a valid amount"); }
  if (wei <= 0n) throw new Error("Enter a valid amount");
  return wei;
}

export const isRhcOpenResult = (body: RhcOpenResponse): body is OpenFlowResult => Boolean(body && "state" in body);
export const rhcResponseError = (body: RhcOpenResponse, fallback: string) => body && "error" in body && body.error ? body.error : fallback;
export const rhcFinalizeFailure = (message: string) => /expired/i.test(message) ? SIGNATURE_EXPIRED_MESSAGE : message;

/**
 * The prepare response was priced at another tick, so its range differs from the one previewed: the user has to
 * confirm the moved range before anything is signed. Null when the range is unchanged.
 */
export function rhcRangeChange(pool: RhcPoolView, halfWidth: number, ticks: RhcTicks & { center: number }, body: OpenFlowResult): RhcRangeChange | null {
  const planTick = "plan" in body && typeof body.plan.tick === "number" ? body.plan.tick : null;
  if (planTick === null) return null;
  const next = rhcDefaultOpenTicks({ ...pool, tick: planTick }, halfWidth);
  if (!next || (next.tickLower === ticks.tickLower && next.tickUpper === ticks.tickUpper)) return null;
  return { fromTick: ticks.center, toTick: planTick, previous: { tickLower: ticks.tickLower, tickUpper: ticks.tickUpper }, next };
}

/** First step after a prepare: approve when the token needs an allowance, otherwise sign. */
export const rhcFirstStep = (result: OpenFlowResult): OpenStepId | null =>
  result.state === "needs_signature" ? (result.approvalTx ? "approve" : "sign") : null;

/** `eth_accounts` still reports the connected address first. */
export const rhcWalletAccountMatches = (accounts: unknown, address: string) =>
  Array.isArray(accounts) && typeof accounts[0] === "string" && accounts[0].toLowerCase() === address.toLowerCase();

export const isRhcSignature = (signature: unknown): signature is `0x${string}` =>
  typeof signature === "string" && /^0x[0-9a-fA-F]{130}$/.test(signature);

export const rhcErrorMessage = (e: unknown, fallback: string) => e instanceof Error ? e.message : fallback;

/** The stored open attempt for this wallet; an unreadable or malformed record blocks new opens. */
export function rhcOpenHistory(raw: string | null, wallet: RhcWallet | null): RhcOpenHistory {
  try { return { attempt: wallet ? parseRhcOpenAttempt(raw, wallet.address) : null, invalid: false }; }
  catch { return { attempt: null, invalid: true }; }
}

/** Approval step visibility and the step whose button is live (none while busy, pending or after a wallet change). */
export function rhcOpenStepView({ result, step, busy, hasPending, walletChanged }: {
  result: OpenFlowResult | null; step: OpenStepId | null; busy: boolean; hasPending: boolean; walletChanged: boolean;
}) {
  return {
    needsApproval: result?.state === "needs_signature" && result.approvalTx !== null,
    current: busy || hasPending || walletChanged ? null : step,
  };
}

/** Where the current tick sits against the range about to be opened; null until both are known. */
export function rhcOpenRangeSide({ pool, halfWidth, tickOverride, rangeChanged, result }: {
  pool: RhcPoolView; halfWidth: number; tickOverride: number | null; rangeChanged: RhcRangeChange | null; result: OpenFlowResult | null;
}) {
  const ticks = rangeChanged?.next ?? rhcOpenTicks(pool, tickOverride, halfWidth);
  const currentTick = rangeChanged?.toTick ?? (result && "plan" in result && typeof result.plan.tick === "number" ? result.plan.tick : (tickOverride ?? pool.tick));
  if (!ticks || currentTick === null) return null;
  return rhcRangeSide(currentTick, ticks.tickLower, ticks.tickUpper);
}

export function rhcOpenSubmitDisabled({ wallet, busy, hasPending, walletChanged, pool, rangeChanged }: {
  wallet: RhcWallet | null; busy: boolean; hasPending: boolean; walletChanged: boolean; pool: RhcPoolView; rangeChanged: RhcRangeChange | null;
}) {
  return !wallet || busy || hasPending || walletChanged || pool.status !== "listed" || pool.tick === null || rangeChanged !== null;
}

/** Deposit and counter token of a previewed plan, and the gas figure shown (estimate when present, else simulation). */
export function rhcOpenPreviewView(result: Exclude<OpenFlowResult, { state: "failed" }>, pool: RhcPoolView) {
  const plan = result.plan;
  const z = plan.depositToken.toLowerCase() === pool.token0.address.toLowerCase();
  const gas = "gas" in result ? result.gas.limit : result.simulation.gasUsed;
  return { plan, tokenIn: z ? pool.token0 : pool.token1, tokenOut: z ? pool.token1 : pool.token0, gas, simulatedOnly: !("gas" in result) };
}
