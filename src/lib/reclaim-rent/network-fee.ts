import { CLEANUP_PRIORITY_MAX_LAMPORTS, SIGNATURE_BASE_FEE_LAMPORTS } from "@sofinance/engine/tx-priority-fee";

/**
 * Upper bound of the Solana network fee of one Reclaim rent transaction, in lamports. The transaction carries one
 * signature (the wallet's), whose base fee is SIGNATURE_BASE_FEE_LAMPORTS, plus the priority fee the builder adds,
 * which cleanupComputeUnitPrice caps at CLEANUP_PRIORITY_MAX_LAMPORTS. A wallet may add its own priority fee on top;
 * that is shown and approved in the wallet.
 */
const RECLAIM_MAX_NETWORK_FEE_LAMPORTS = SIGNATURE_BASE_FEE_LAMPORTS + CLEANUP_PRIORITY_MAX_LAMPORTS;

/** The bound as a plain SOL string, e.g. "0.000055". */
export const reclaimMaxNetworkFeeSol = () => (RECLAIM_MAX_NETWORK_FEE_LAMPORTS / 1e9).toFixed(6);
