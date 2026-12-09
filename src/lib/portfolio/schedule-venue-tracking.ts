import type { PositionContext } from "@/lib/position-history-store-types";

/**
 * Remember an open position on `position_history_state` after a performance read.
 * The write is best-effort and does not run on the request path's critical section.
 */
export function scheduleVenueTracking(input: {
  venue: string;
  wallet: string | null;
  context: PositionContext;
  openedAt: Date | null;
}): void {
  void import("@/lib/portfolio/update-position-tracking")
    .then((mod) => mod.trackVenuePosition(input))
    .catch(() => {});
}
