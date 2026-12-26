import { DexError } from "@/lib/dex/errors";

const MISSING_FEE_ATA_MESSAGE = /Protocol fee (?:wSOL )?account/i;

function errorCode(error: unknown): string | undefined {
  if (!error || typeof error !== "object") return undefined;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : undefined;
}

function errorName(error: unknown): string | undefined {
  return error instanceof Error ? error.name : undefined;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message;
  return typeof error === "string" ? error : "";
}

/** True when a prepare/quote failed because the fee wallet's pre-created ATA for the input mint is missing. */
export function isMissingFeeAtaError(error: unknown): boolean {
  if (error instanceof DexError && error.code === "INPUT_TOKEN_UNSUPPORTED" && MISSING_FEE_ATA_MESSAGE.test(error.message)) {
    return true;
  }
  if (errorName(error) === "SwapFeeAccountMissingError") return true;
  if (errorCode(error) === "protocol_fee_account_missing") return true;
  return MISSING_FEE_ATA_MESSAGE.test(errorMessage(error));
}

/** Quote-open often returns 200 with `blockedReason` instead of throwing. */
export function isMissingFeeAtaReason(reason: unknown): boolean {
  return typeof reason === "string" && MISSING_FEE_ATA_MESSAGE.test(reason);
}

export type MissingFeeAtaReport = {
  mint?: string;
  route?: string;
  op?: string;
  venue?: string;
};
