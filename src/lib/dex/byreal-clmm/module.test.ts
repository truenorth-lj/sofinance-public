import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("server-only", () => ({}));
const flag = vi.hoisted(() => ({ money: true }));
vi.mock("@/lib/protocol-flags", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/protocol-flags")>(),
  isByrealMoneyOpsEnabled: () => flag.money,
}));

import { BYREAL_MONEY_OPS, BYREAL_READ_OPS, byrealClmmModule } from "./module";

const ROUTE_OPS = [...readFileSync(path.join(process.cwd(), "src/app/api/dex/[dex]/[op]/route.ts"), "utf8").matchAll(/^\s*case "([a-z-]+)":/gm)]
  .map((match) => match[1]!);

describe("Byreal module op gate", () => {
  beforeEach(() => { flag.money = true; });

  it("covers the route ops it serves, and leaves claim and compound off", () => {
    expect([...BYREAL_READ_OPS, ...BYREAL_MONEY_OPS].sort()).toEqual(
      ROUTE_OPS.filter((op) => op !== "claim" && op !== "compound" && op !== "performance").sort(),
    );
  });

  it("serves money ops only while the flag is on, and always serves positions", () => {
    flag.money = true;
    expect(byrealClmmModule.enabled!("open")).toBe(true);
    expect(byrealClmmModule.enabled!("quote-open")).toBe(true);
    expect(byrealClmmModule.publicPoolReads?.discovery.enabled()).toBe(true);
    expect(byrealClmmModule.publicPoolReads?.rangeApr.enabled()).toBe(true);
    flag.money = false;
    expect(byrealClmmModule.enabled!("open")).toBe(false);
    expect(byrealClmmModule.enabled!("add")).toBe(false);
    expect(byrealClmmModule.enabled!("withdraw")).toBe(false);
    expect(byrealClmmModule.enabled!("positions")).toBe(true);
    expect(byrealClmmModule.publicPoolReads?.discovery.enabled()).toBe(false);
    expect(byrealClmmModule.publicPoolReads?.rangeApr.enabled()).toBe(false);
    expect(byrealClmmModule.enabled!("claim")).toBe(false);
  });

  it("serves range APR for the listed pool only, through the protocol reader", async () => {
    const reader = await import("./range-apr.server");
    const spy = vi.spyOn(reader, "fetchByrealRangeApr").mockResolvedValue({ poolId: "p" } as never);
    const read = byrealClmmModule.publicPoolReads!.rangeApr.read;
    expect(await read("5MBpNcWTqiWy3pZX17pYfgP2ZxrSkok4naQWLj3XLDLY")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    expect(await read("7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN")).toEqual({ poolId: "p" });
    expect(spy).toHaveBeenCalledWith("7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN");
    spy.mockRestore();
  });
});
