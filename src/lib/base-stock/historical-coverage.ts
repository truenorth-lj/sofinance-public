/**
 * Coverage bands for a "historical average" range. Pure: no venue, no network.
 * Ported from the same-asset historical-average coverage (hourly-close centre,
 * Tight / Standard / Wide = the narrowest multiplicative band around that centre).
 * The centre is the average of the closes that remain after session filters.
 * The band maths is shared with the same-asset presets in `@/lib/hourly-closes/coverage`.
 */

import { hourlyClosesInWindow } from "@/lib/hourly-closes/coverage";

export {
  averageClose,
  coverageShare,
  narrowestCenteredBand,
  seriesIsFresh,
  type HistoryWindow,
  type HourlyClose,
} from "@/lib/hourly-closes/coverage";

/** Hourly closes (time kept, so session filters can use it) in the window ending at `endSeconds`. */
export const closesInWindow = hourlyClosesInWindow;
