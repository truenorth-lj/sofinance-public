/**
 * Fees liquidity providers keep from a day's gross fees. One place so the daily APR series
 * (Meteora, Raydium, and any other DEX that uses this math) nets the protocol share the same way
 * the range / card APR already does.
 *
 * Prefer a published protocol-fee amount when the source gives one (Meteora volume/history
 * `protocol_fees`). Otherwise apply a known protocol share or LP fraction. When the split is
 * unknown, return the gross amount with `netted: false` so callers can label the series clearly
 * rather than guessing.
 */

function nonNegative(value: number | null | undefined): number | null {
  return typeof value === "number" && Number.isFinite(value) && value >= 0 ? value : null;
}

/**
 * True when the source published the protocol's cut for the day (a finite, non-negative `protocol_fees`). Only then is a
 * Meteora day known net of the protocol fee: a share from `protocol_fee_pct` or inferred from other days can understate
 * the real cut (53oy reports 5% while its published days take about 9–10%).
 */
export function hasPublishedProtocolFees(protocolFeesUsd: number | null | undefined): boolean {
  return nonNegative(protocolFeesUsd) !== null;
}

export type LpNetFeesInput = {
  feesUsd: number;
  /** Protocol's cut in USD, when the source publishes it (e.g. Meteora `protocol_fees`). */
  protocolFeesUsd?: number | null;
  /**
   * Protocol's share of fees as a fraction (0.05 = 5%), used when `protocolFeesUsd` is missing
   * (e.g. Meteora `protocol_fee_pct / 100`).
   */
  protocolFeeShare?: number | null;
  /**
   * Share of fees LPs keep (0–1), used when neither a protocol amount nor a protocol share is
   * known (e.g. Raydium / Orca `lpFeeFraction`).
   */
  lpFeeFraction?: number | null;
};

export type LpNetFees = {
  feesUsd: number;
  /** False when the protocol split was unknown and `feesUsd` is still gross. */
  netted: boolean;
  /** LP share actually applied (1 when left gross). */
  lpShare: number;
};

export function lpNetFees(input: LpNetFeesInput): LpNetFees {
  const fees = nonNegative(input.feesUsd) ?? 0;
  const protocolFees = nonNegative(input.protocolFeesUsd);
  if (protocolFees !== null) {
    const net = Math.max(0, fees - protocolFees);
    return { feesUsd: net, netted: true, lpShare: fees > 0 ? net / fees : 1 };
  }
  const share = nonNegative(input.protocolFeeShare);
  if (share !== null && share <= 1) {
    const lpShare = 1 - share;
    return { feesUsd: fees * lpShare, netted: true, lpShare };
  }
  const fraction = nonNegative(input.lpFeeFraction);
  if (fraction !== null && fraction <= 1) {
    return { feesUsd: fees * fraction, netted: true, lpShare: fraction };
  }
  return { feesUsd: fees, netted: false, lpShare: 1 };
}
