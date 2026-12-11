import { describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));

import { NO_FEE_POLICY } from "../fees";
import { createByrealClmmAdapter } from "./adapter.server";
import { buildByrealReadMethods } from "./adapter-reads.server";
import { buildByrealOpenMethods } from "./adapter-open.server";
import { buildByrealPositionOpMethods } from "./adapter-position-ops.server";
import type { ByrealAdapterContext } from "./adapter-shared.server";

/** The adapter's methods before it was split into method groups. */
const METHODS = ["descriptor", "fees", "listPositions", "readPosition", "performance", "quoteOpen", "openRanges", "previewWithdraw", "prepareOpen", "quoteAdd", "prepareAdd", "prepareWithdraw", "prepareClaim", "prepareCompound", "prepareRecovery"];

describe("Byreal CLMM adapter method groups", () => {
  it("serve every method exactly once, and the frozen adapter has the same keys as before the split", () => {
    // The builders only close over the context; nothing reads it until a method is called.
    const context = {} as ByrealAdapterContext;
    const groups = [buildByrealReadMethods(context), buildByrealOpenMethods(context), buildByrealPositionOpMethods(context)].map((group) => Object.keys(group));
    const owned = groups.flat();
    expect(new Set(owned).size).toBe(owned.length);
    const adapter = createByrealClmmAdapter({ feePolicy: NO_FEE_POLICY });
    expect(Object.isFrozen(adapter)).toBe(true);
    expect(Object.keys(adapter).sort()).toEqual([...METHODS].sort());
    expect(["descriptor", "fees", ...owned].sort()).toEqual([...METHODS].sort());
  });
});
