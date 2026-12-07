/**
 * The open-request range for a same-asset strategy.
 * Bins stay bin ids from the venue. Ticks stay CLMM ticks. A missing bin band is not filled in with ticks.
 */
export function openUnitsForStrategy(input: {
  rangeUnit: "tick" | "bin";
  ticks: { tickLower: number; tickUpper: number } | null;
  bins: { lower: number; upper: number } | null;
}): { kind: "units"; lower: number; upper: number } | null {
  if (input.rangeUnit === "bin") {
    return input.bins ? { kind: "units", lower: input.bins.lower, upper: input.bins.upper } : null;
  }
  return input.ticks ? { kind: "units", lower: input.ticks.tickLower, upper: input.ticks.tickUpper } : null;
}
