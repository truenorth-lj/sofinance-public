
export function formatUsdcValue(value: number | null): string {
  if (value === null || !Number.isFinite(value) || value < 0) return "USDC estimate unavailable";
  if (value === 0) return "0 USDC";
  if (value < 0.000001) return "< 0.000001 USDC";
  return `${value.toFixed(value < 0.01 ? 6 : 4).replace(/0+$/, "").replace(/\.$/, "")} USDC`;
}
