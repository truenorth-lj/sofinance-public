/** The pool an open targets, as the open modal and controller see it. */
export type OpenPositionPair = {
  poolAddress: string;
  mintA: string;
  mintB: string;
  symbolA: string;
  symbolB: string;
  wrappedSymbol: string;
  plainSymbol: string;
  feeTierBps: number | null;
  token2022A: boolean;
  token2022B: boolean;
  freezeRisk: boolean;
  /** Scaled-ui multipliers. Absent means 1, the same default the other venues use when a mint has none. */
  multiplierA?: number;
  multiplierB?: number;
};
