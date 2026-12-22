/**
 * Engine message when a pool asset, position NFT, or input mint account is missing
 * on-chain, or is not owned by Token / Token-2022. This is invalid selection or
 * chain state, not a server failure: answer 409 and keep it out of error monitoring.
 */
export const MINT_UNAVAILABLE_MESSAGE =
  "Pool asset or NFT mint does not exist or token program mismatch";
export const MINT_UNAVAILABLE_CODE = "mint_unavailable";

export function isMintUnavailableError(error: unknown): boolean {
  return error instanceof Error && error.message === MINT_UNAVAILABLE_MESSAGE;
}
