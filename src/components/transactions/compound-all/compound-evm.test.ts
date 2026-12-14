import { beforeEach, describe, expect, it, vi } from "vitest";
import type { CompoundAllRow } from "@/lib/compound-all/state";
import type { PositionKey } from "@/lib/unified-positions/model";

const sendEvmCalls = vi.hoisted(() => vi.fn(async () => ["0xhash"]));
vi.mock("@/lib/base-clmm/evm-steps-client", () => ({ sendEvmCalls }));
vi.mock("@/lib/engine-host", () => ({}));

import { createCompoundAllRunner } from "@/lib/compound-all/runner";
import { compoundEvmPosition } from "./compound-all-executors";

function row(key: string, dex: CompoundAllRow["dex"]): CompoundAllRow {
  return {
    key: key as PositionKey, dex, flow: "evm-registry", positionId: key, partToWallet: false, selected: true, status: "queued", attempts: 0,
  };
}

const evm = {
  provider: { request: vi.fn() },
  from: "0x2222222222222222222222222222222222222222" as const,
  switchTo: vi.fn(async () => undefined),
};
const context = { isCurrent: () => true, onStage: () => undefined };

beforeEach(() => { sendEvmCalls.mockClear(); evm.switchTo.mockClear(); });

describe("compoundEvmPosition", () => {
  it("signs every compound step and switches to the call's chain", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce({ ok: true, json: async () => ({ done: false, planToken: "pinned-compound", prepared: { kind: "evm-tx", to: "0x827922686190790b37229fd06084350E74485b72", data: "0x01", value: "0", chainId: 8453 } }) })
      .mockResolvedValueOnce({ ok: true, json: async () => ({ done: true, planToken: "pinned-compound", prepared: { kind: "evm-tx", to: "0x827922686190790b37229fd06084350E74485b72", data: "0x02", value: "0", chainId: 8453 } }) });
    vi.stubGlobal("fetch", fetchMock);
    const outcome = await compoundEvmPosition(row("aerodrome-slipstream:7", "aerodrome-slipstream"), context, evm);
    expect(outcome).toEqual({ status: "done", signature: "0xhash" });
    expect(sendEvmCalls).toHaveBeenCalledTimes(2);
    expect(evm.switchTo).toHaveBeenCalledWith(8453);
    const bodies = fetchMock.mock.calls.map((call) => JSON.parse(String((call[1] as RequestInit).body)) as { step: number; priorSignatures: string[]; planToken?: string });
    expect(bodies.map((body) => body.step)).toEqual([1, 2]);
    expect(bodies[0]?.planToken).toBeUndefined();
    expect(bodies[1]?.planToken).toBe("pinned-compound");
    expect(bodies[1]?.priorSignatures).toEqual(["0xhash"]);
  });

  it("compounds each selected position on its own", async () => {
    vi.stubGlobal("fetch", vi.fn(async () => ({
      ok: true, json: async () => ({ done: true, prepared: { kind: "evm-tx", to: "0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1", data: "0x03", value: "0", chainId: 8453 } }),
    })));
    const first = await compoundEvmPosition(row("uniswap-v3-base:1", "uniswap-v3-base"), context, evm);
    const second = await compoundEvmPosition(row("uniswap-v3-base:2", "uniswap-v3-base"), context, evm);
    expect(first.status).toBe("done");
    expect(second.status).toBe("done");
    expect(sendEvmCalls).toHaveBeenCalledTimes(2);
  });

  it("compounds two Base positions through the compound-all runner", async () => {
    const keys: string[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      keys.push(String(JSON.parse(String(init?.body)).positionKey));
      return { ok: true, json: async () => ({ done: true, prepared: { kind: "evm-tx", to: "0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1", data: "0x03", value: "0", chainId: 8453 } }) };
    }));
    const runner = createCompoundAllRunner(
      [
        { key: "uniswap-v3-base:1" as CompoundAllRow["key"], dex: "uniswap-v3-base", flow: "evm-registry", positionId: "1" },
        { key: "aerodrome-slipstream:2" as CompoundAllRow["key"], dex: "aerodrome-slipstream", flow: "evm-registry", positionId: "2" },
      ],
      { runRow: (row, ctx) => compoundEvmPosition(row, ctx, evm), runCleanup: async () => ({ status: "done" }) },
    );
    const state = await runner.start();
    expect(state.phase).toBe("finished");
    expect(state.rows.map((row) => row.status)).toEqual(["done", "done"]);
    expect(keys).toEqual(["uniswap-v3-base:1", "aerodrome-slipstream:2"]);
    expect(sendEvmCalls).toHaveBeenCalledTimes(2);
  });

  it("passes the pinned plan through every step of a compound-all sequence", async () => {
    const bodies: { step: number; planToken?: string }[] = [];
    vi.stubGlobal("fetch", vi.fn(async (_url: string, init?: RequestInit) => {
      const body = JSON.parse(String(init?.body)) as { step: number; planToken?: string };
      bodies.push(body);
      return {
        ok: true,
        json: async () => ({
          done: body.step === 4, planToken: "compound-pin",
          prepared: { kind: "evm-tx", to: "0x03a520b32C04BF3bEEf7BEb72E919cf822Ed34f1", data: "0x03", value: "0", chainId: 8453 },
        }),
      };
    }));
    const runner = createCompoundAllRunner(
      [{ key: "uniswap-v3-base:1" as CompoundAllRow["key"], dex: "uniswap-v3-base", flow: "evm-registry", positionId: "1" }],
      { runRow: (row, ctx) => compoundEvmPosition(row, ctx, evm), runCleanup: async () => ({ status: "done" }) },
    );
    const state = await runner.start();
    expect(state.rows.map((row) => row.status)).toEqual(["done"]);
    expect(bodies.map((body) => body.step)).toEqual([1, 2, 3, 4]);
    expect(bodies[0]?.planToken).toBeUndefined();
    expect(bodies.slice(1).every((body) => body.planToken === "compound-pin")).toBe(true);
  });
});
