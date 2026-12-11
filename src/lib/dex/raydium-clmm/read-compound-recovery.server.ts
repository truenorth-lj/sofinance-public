import "@/lib/engine-host";
import "server-only";
import { readRecoveryAccounts } from "@sofinance/engine/protocols/raydium/flows/compound-recovery";
import type { ReadCompoundRecoveryAccounts } from "../compound-read";

/** Reads up to two wallet-derived compound source accounts; the engine checks derivation, extensions and authority. */
export const readRaydiumCompoundRecoveryAccounts: ReadCompoundRecoveryAccounts = ({ wallet, compoundAccounts }, connection) =>
  readRecoveryAccounts(connection, wallet, compoundAccounts);
