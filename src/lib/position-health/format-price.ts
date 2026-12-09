/**
 * Format a price with `sig` significant figures, expanded (never scientific notation), keeping trailing zeros
 * that are significant. `0.9` at 4 sig figs is `"0.9000"`, not `"0.9"` and not `"0.90000"`.
 */
export function formatSigFigs(value: number, sig = 4): string {
  if (!Number.isFinite(value)) return "";
  const negative = value < 0;
  const abs = Math.abs(value);
  if (abs === 0) return "0";
  const plain = expandPrecision(abs.toPrecision(sig));
  return negative ? `-${plain}` : plain;
}

/** Turn `9.850e+4` into `98500` without dropping the zeros `toPrecision` counted. */
function expandPrecision(text: string): string {
  const match = /^(\d+(?:\.\d+)?)[eE]([+-]?\d+)$/.exec(text);
  if (!match) return text;
  const [whole = "0", frac = ""] = match[1]!.split(".");
  const digits = whole + frac;
  const point = whole.length + Number(match[2]);
  if (point <= 0) return `0.${"0".repeat(-point)}${digits}`;
  if (point >= digits.length) return digits + "0".repeat(point - digits.length);
  return `${digits.slice(0, point)}.${digits.slice(point)}`;
}
