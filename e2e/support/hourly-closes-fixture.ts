/**
 * Hermetic stand-in for GeckoTerminal hourly OHLCV (currency=token), already oriented to B per A.
 * The last 168 hours sit on 1, with a few hours at 1.01 and 0.99. Older hours sit at 1.02, so the
 * 30-day average is above the 7-day average. Times are relative to `nowSeconds`.
 */
export function hermeticHourlyCloses(nowSeconds = Math.floor(Date.now() / 1000)) {
  const closes: { time: number; close: number }[] = [];
  for (let hourAgo = 1; hourAgo <= 720; hourAgo++) {
    const close = hourAgo <= 168
      ? (hourAgo % 20 === 0 ? 1.01 : hourAgo % 20 === 10 ? 0.99 : 1)
      : 1.02;
    closes.push({ time: nowSeconds - hourAgo * 3_600, close });
  }
  return closes;
}
