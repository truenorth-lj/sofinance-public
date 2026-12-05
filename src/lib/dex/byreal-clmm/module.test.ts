import { readFileSync } from "node:fs";
import path from "node:path";
import { beforeEach, describe, expect, it, vi } from "vitest";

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
    flag.money = false;
    expect(byrealClmmModule.enabled!("open")).toBe(false);
    expect(byrealClmmModule.enabled!("add")).toBe(false);
    expect(byrealClmmModule.enabled!("withdraw")).toBe(false);
    expect(byrealClmmModule.enabled!("positions")).toBe(true);
    expect(byrealClmmModule.publicPoolReads?.discovery.enabled()).toBe(false);
    expect(byrealClmmModule.enabled!("claim")).toBe(false);
  });
});
