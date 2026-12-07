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

  it("covers every route op, including claim, compound and performance (the Portfolio and Performance tab read it)", () => {
    expect([...BYREAL_READ_OPS, ...BYREAL_MONEY_OPS].sort()).toEqual([...ROUTE_OPS].sort());
  });

  it("keeps serving positions and performance when money ops are off, so a wallet still sees its position and figures", () => {
    flag.money = false;
    expect(byrealClmmModule.enabled!("performance")).toBe(true);
    expect(byrealClmmModule.enabled!("positions")).toBe(true);
  });

  it("reports performance as supported read-only too (Portfolio prepares its reader from it)", async () => {
    const { byrealClmmDescriptorFor } = await import("./descriptor");
    expect(byrealClmmDescriptorFor(false).capabilities.performance.supported).toBe(true);
    expect(byrealClmmDescriptorFor(true).capabilities.performance.supported).toBe(true);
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

  it("serves the daily APR series for the listed pool while the flag is on, and not otherwise", async () => {
    const series = await import("./daily-apr.server");
    const spy = vi.spyOn(series, "byrealPoolDailyApr").mockResolvedValue({ poolId: "p" } as never);
    flag.money = true;
    expect(await byrealClmmModule.poolDailyApr!("7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN")).toEqual({ poolId: "p" });
    // The stored daily TVL reader is wired in, so each day uses the TVL the cron saved for it.
    expect(spy).toHaveBeenCalledWith("7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN", { storedTvl: (await import("./tvl.server")).storedByrealTvl });
    flag.money = false;
    spy.mockClear();
    expect(await byrealClmmModule.poolDailyApr!("7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN")).toBeNull();
    expect(spy).not.toHaveBeenCalled();
    spy.mockRestore();
  });

  it("supports Plan with the 80% LP fee share while money ops are on, and not when they are off", async () => {
    const { byrealClmmDescriptorFor } = await import("./descriptor");
    const on = byrealClmmDescriptorFor(true);
    expect(on.capabilities.plan.supported).toBe(true);
    expect(on.meta.planLpFeeShare).toBe(0.8);
    expect(byrealClmmDescriptorFor(false).capabilities.plan.supported).toBe(false);
  });
});

describe("Byreal range APR client policy", () => {
  it("reads the saved snapshot for listed rows and the live route for the rest, like Orca and Meteora", async () => {
    const { rangeAprRequestTarget } = await import("../range-apr-client-policy");
    const pool = "7u3Sxhz2dpBTk7P9fgsnTeHA1rv2Es5R5rewaW7iNJnN";
    expect(rangeAprRequestTarget(pool, "byreal-clmm", { rwaList: true }).url).toBe(`/api/pool-range-apr?poolId=${pool}`);
    expect(rangeAprRequestTarget(pool, "byreal-clmm").url).toBe(`/api/protocol-pools/range-apr?protocol=byreal-clmm&poolId=${pool}`);
  });
});
