import { afterEach, describe, expect, it, vi } from "vitest";
import { activeConnectedPositions, scanConnectedWalletPositions } from "./connected-wallet-positions";

const OWNER = "Wallet1111111111111111111111111111111111111";

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("scanConnectedWalletPositions", () => {
  it("lists Raydium and registry positions and treats liquidity 0 as closed", async () => {
    vi.stubGlobal("fetch", vi.fn(async (input: RequestInfo | URL) => {
      const url = String(input);
      if (url.startsWith("/api/wallet")) {
        return Response.json({
          positions: [
            { positionMint: "OpenMint", poolId: "pool-a", liquidity: "10" },
            { positionMint: "ClosedMint", poolId: "pool-b", liquidity: "0" },
          ],
        });
      }
      if (url.includes("/positions")) return Response.json({ positions: [] });
      return Response.json({ error: "unexpected" }, { status: 500 });
    }));
    const result = await scanConnectedWalletPositions(OWNER);
    expect(result.error).toBeNull();
    expect(result.positions.map((position) => position.key)).toEqual([
      "raydium-clmm:OpenMint",
      "raydium-clmm:ClosedMint",
    ]);
    expect(activeConnectedPositions(result.positions).map((position) => position.key)).toEqual(["raydium-clmm:OpenMint"]);
  });

  it("returns an error instead of an empty list when the wallet scan fails", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => Response.json({ error: "nope" }, { status: 503 })));
    const result = await scanConnectedWalletPositions(OWNER);
    expect(result.error).toBeTruthy();
    expect(result.positions).toEqual([]);
  });
});
