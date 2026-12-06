import type { ParsedTransactionWithMeta } from "@solana/web3.js";
import { BYREAL_CLMM_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { parsePositionCashflowEvents, type PositionCashflowEvent, type PositionEventContext } from "@/lib/position-performance-events";

/**
 * Byreal's CLMM is a Raydium CLMM fork: it emits the same Anchor events (`CreatePersonalPositionEvent`, `IncreaseLiquidityEvent`,
 * `DecreaseLiquidityEvent`, which carries the fee amounts, so a claim is a decrease of 0 liquidity), checked on live SPCX positions
 * (open range, add and claim amounts match the transfers). So the shared ledger parser is reused. Two guards stay Byreal's own,
 * because that parser's truncated-log recovery only knows Raydium's program id:
 *   - a transaction with truncated logs is refused, never read as the prefix of its events;
 *   - events count only when a Byreal instruction in the same transaction names this position account (an event line alone could
 *     be emitted by anything).
 */
export function parseByrealPositionCashflowEvents(
  logs: readonly string[] | null | undefined,
  transaction: ParsedTransactionWithMeta | undefined,
  context: PositionEventContext,
): PositionCashflowEvent[] {
  if (!transaction?.meta || transaction.meta.err) return [];
  if (logs?.includes("Log truncated")) {
    throw new Error("Byreal position history is incomplete: transaction logs were truncated. Performance cannot be calculated reliably.");
  }
  const instructions = [
    ...transaction.transaction.message.instructions,
    ...(transaction.meta.innerInstructions ?? []).flatMap((group) => group.instructions),
  ];
  const touches = instructions.some((instruction) => instruction.programId.toBase58() === BYREAL_CLMM_PROGRAM_ID
    && "accounts" in instruction && instruction.accounts.some((account) => account.toBase58() === context.positionAccount || account.toBase58() === context.positionMint));
  return touches ? parsePositionCashflowEvents(logs, transaction, context) : [];
}
