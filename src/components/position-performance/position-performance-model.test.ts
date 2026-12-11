import { describe, expect, it } from "vitest";
import {
  applyHistoryRefreshParams,
  decisionMintOf,
  listedPositionsOf,
  performanceContext,
  positionSelectPlaceholder,
  positionsStatusOf,
  resolvePositionSelection,
  type FetchedPositions,
} from "./position-performance-model";

const MINT = "11111111111111111111111111111111";
const listed = { positionMint: "listedMint" } as FetchedPositions["positions"][number];
const fetched: FetchedPositions = { wallet: "walletA", positions: [listed], status: "ready" };

describe("position performance view model", () => {
  it("only lists positions that belong to the connected wallet", () => {
    expect(listedPositionsOf(fetched, "walletA")).toEqual([listed]);
    expect(listedPositionsOf(fetched, "walletB")).toEqual([]);
    expect(listedPositionsOf(null, "walletA")).toEqual([]);
  });

  it("derives the scan status from the connected wallet", () => {
    expect(positionsStatusOf(fetched, undefined)).toBe("idle");
    expect(positionsStatusOf(fetched, "walletA")).toBe("ready");
    expect(positionsStatusOf(fetched, "walletB")).toBe("loading");
    expect(positionsStatusOf({ ...fetched, status: "error" }, "walletA")).toBe("error");
  });

  it("keeps the user's pick only while it still belongs to this wallet and shared selection", () => {
    const base = { connectedAddress: "walletA", embedded: false, selectedMint: "shared", listedPositions: [listed] };
    expect(resolvePositionSelection({ ...base, choice: { value: "mine", wallet: null } }))
      .toEqual({ choiceIsCurrent: true, positionMint: "mine" });
    expect(resolvePositionSelection({ ...base, choice: { value: "mine", wallet: "walletA" } }).positionMint).toBe("mine");
    expect(resolvePositionSelection({ ...base, choice: { value: "mine", wallet: "walletB" } }))
      .toEqual({ choiceIsCurrent: false, positionMint: "shared" });
    expect(resolvePositionSelection({ ...base, selectedMint: undefined, choice: null }).positionMint).toBe("listedMint");
    expect(resolvePositionSelection({ ...base, selectedMint: undefined, listedPositions: [], choice: null }).positionMint).toBe("");
  });

  it("embedded, a pick made under another shared selection is stale", () => {
    const base = { connectedAddress: "walletA", embedded: true, listedPositions: [] };
    expect(resolvePositionSelection({ ...base, selectedMint: "s1", choice: { value: "mine", wallet: null, sharedMint: "s1" } }).choiceIsCurrent).toBe(true);
    expect(resolvePositionSelection({ ...base, selectedMint: "s2", choice: { value: "mine", wallet: null, sharedMint: "s1" } }))
      .toEqual({ choiceIsCurrent: false, positionMint: "s2" });
  });

  it("keys a lookup by the trimmed position and wallet and recognises base58 mints", () => {
    expect(performanceContext(" mint ", " wallet ")).toBe("mint:wallet");
    expect(decisionMintOf(` ${MINT} `)).toBe(MINT);
    expect(decisionMintOf("not a mint")).toBeUndefined();
    expect(decisionMintOf("")).toBeUndefined();
  });

  it("words the select placeholder by scan state", () => {
    expect(positionSelectPlaceholder("loading", 0)).toBe("Loading positions…");
    expect(positionSelectPlaceholder("error", 0)).toBe("Could not load positions — paste a mint");
    expect(positionSelectPlaceholder("ready", 2)).toBe("Select a position NFT");
    expect(positionSelectPlaceholder("ready", 0)).toBe("No CLMM positions on this wallet");
  });

  it("mirrors a pending history refresh onto the request params", () => {
    const params = new URLSearchParams({ positionMint: "m" });
    applyHistoryRefreshParams(params, { version: "v", signatures: ["s1", "s2"] } as never);
    expect(params.get("refreshHistory")).toBe("1");
    expect(params.get("historyAfterSignatures")).toBe("s1,s2");
    applyHistoryRefreshParams(params, { version: "v", signatures: [] } as never);
    expect(params.get("refreshHistory")).toBe("1");
    expect(params.has("historyAfterSignatures")).toBe(false);
    applyHistoryRefreshParams(params, null);
    expect(params.has("refreshHistory")).toBe(false);
    expect(params.toString()).toBe("positionMint=m");
  });
});
