// Orca's op gate vs the generic `/api/dex/[dex]/[op]` route: every op the route serves is either a read op (served
// everywhere) or a money op (served only where the code flag is on). A route op missing from both lists 404s for Orca
// (the 12/01 live test: `quote-add` was missing, so Add could never enable).
import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const flag = vi.hoisted(() => ({ money: true }));
vi.mock("@/lib/protocol-flags", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/protocol-flags")>(),
  isOrcaMoneyOpsEnabled: () => flag.money,
}));

import { ORCA_MONEY_OPS, ORCA_READ_OPS, orcaWhirlpoolModule } from "./module";

/** The ops the generic route dispatches (its `case "op":` labels), read from the route source so a new op can't drift. */
const ROUTE_OPS = [...readFileSync(path.join(process.cwd(), "src/app/api/dex/[dex]/[op]/route.ts"), "utf8").matchAll(/^\s*case "([a-z-]+)":/gm)]
  .map((match) => match[1]!).sort();

describe("Orca module op gate", () => {
  beforeEach(() => { flag.money = true; });

  it("reads the route's ops", () => {
    expect(ROUTE_OPS).toEqual(["add", "claim", "compound", "open", "open-ranges", "performance", "positions", "quote-add", "quote-open", "recovery", "withdraw"]);
  });

  it("covers every route op as either a read op or a money op", () => {
    expect([...ORCA_READ_OPS, ...ORCA_MONEY_OPS].sort()).toEqual(ROUTE_OPS);
  });

  it("serves quote-add exactly when it serves add (flag on and off)", () => {
    for (const money of [true, false]) {
      flag.money = money;
      expect(orcaWhirlpoolModule.enabled!("quote-add")).toBe(orcaWhirlpoolModule.enabled!("add"));
      expect(orcaWhirlpoolModule.enabled!("quote-open")).toBe(orcaWhirlpoolModule.enabled!("open"));
    }
  });

  it("flag on: every route op is served", () => {
    for (const op of ROUTE_OPS) expect(orcaWhirlpoolModule.enabled!(op), op).toBe(true);
  });

  it("flag off (production today): only the read ops are served", () => {
    flag.money = false;
    expect(ROUTE_OPS.filter((op) => orcaWhirlpoolModule.enabled!(op))).toEqual(["performance", "positions"]);
  });

  it("an unknown op is never served", () => {
    expect(orcaWhirlpoolModule.enabled!("__proto__")).toBe(false);
    expect(orcaWhirlpoolModule.enabled!("sign")).toBe(false);
  });
});

describe("Orca daily APR series (module poolDailyApr)", () => {
  it("answers through the daily-apr module with the stored-TVL reader, for the curated pools only", async () => {
    const series = await import("./daily-apr.server");
    const spy = vi.spyOn(series, "orcaPoolDailyApr").mockResolvedValue({ poolId: "p" } as never);
    expect(await orcaWhirlpoolModule.poolDailyApr!("F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm")).toEqual({ poolId: "p" });
    expect(spy).toHaveBeenCalledWith("F4nKWCptpuhXPhCaFFyWsiqNsUvVd6xVaE4HKpxmUADm", { storedTvl: expect.any(Function) });
    spy.mockRestore();
    expect(await orcaWhirlpoolModule.poolDailyApr!("11111111111111111111111111111111")).toBeNull();
  });
});
