import { describe, expect, it } from "vitest";
import { feedKeysForPreviousGateway, listedSolanaFeedKeys } from "./rwa-listed-feeds";

describe("listedSolanaFeedKeys", () => {
  it("is the Raydium feed plus the Meteora scan feed and the curated Orca and Byreal feeds", () => {
    expect(listedSolanaFeedKeys()).toEqual(["raydium-clmm-rwa-v1", "meteora-dlmm-rwa-v1", "orca-whirlpool-rwa-v1", "byreal-clmm-rwa-v1"]);
  });

  it("drops only the feeds an older gateway build does not know (rollout guard)", () => {
    expect(feedKeysForPreviousGateway(listedSolanaFeedKeys())).toEqual(["raydium-clmm-rwa-v1", "meteora-dlmm-rwa-v1"]);
    expect(feedKeysForPreviousGateway(["raydium-clmm-rwa-v1"])).toEqual(["raydium-clmm-rwa-v1"]);
  });
});
