import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { createDexRegistry } from "./registry";
import { fakeSolanaModule } from "./__contract__/testing/fake-dex";

describe("isKnownPool", () => {
  it("is true when any module lists the pool", async () => {
    const registry = createDexRegistry([
      fakeSolanaModule,
      {
        ...fakeSolanaModule,
        descriptor: { ...fakeSolanaModule.descriptor, id: "orca-whirlpool", displayName: "Fake second" },
        knownPool: async (poolId: string) => poolId === "known-pool",
      },
    ]);
    expect(await registry.isKnownPool("known-pool")).toBe(true);
    expect(await registry.isKnownPool("other-pool")).toBe(false);
  });
});
