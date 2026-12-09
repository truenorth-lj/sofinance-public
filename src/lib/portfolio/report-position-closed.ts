/** Tell the server a full withdraw or close landed. The server re-checks the signature. Never blocks the toast. */
export function reportPositionClosed(positionMint: string, wallet: string, signature: string): void {
  if (!signature) return;
  void fetch("/api/position-closed", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ positionMint, wallet, signature }),
  }).catch(() => undefined);
}
