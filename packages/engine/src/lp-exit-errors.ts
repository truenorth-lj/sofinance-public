/** Public code for a Raydium position (or its pool) that is missing, closed, or not a CLMM account. */
export const POSITION_NOT_FOUND_CODE = "position_not_found";

/** Shown on the exit-preview 404. No account dumps, no program ids. */
export const POSITION_NOT_FOUND_MESSAGE = "This position could not be found or is already closed.";

/**
 * The on-chain account for this exit preview is missing, owned by the wrong program, or
 * has the wrong discriminator (closed / never a Raydium CLMM position).
 */
export class PositionAccountInvalidError extends Error {
  readonly code = POSITION_NOT_FOUND_CODE;
  readonly account: string;
  constructor(account: string) {
    super(POSITION_NOT_FOUND_MESSAGE);
    this.name = "PositionAccountInvalidError";
    this.account = account;
  }
}
