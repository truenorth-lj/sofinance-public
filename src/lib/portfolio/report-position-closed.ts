/** Tell the server a full withdraw or close landed. Never blocks the confirmation toast. */
export function reportPositionClosed(positionMint: string, wallet: string): void {
  void fetch("/api/position-closed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ positionMint, wallet }),
  }).catch(() => undefined);
}
