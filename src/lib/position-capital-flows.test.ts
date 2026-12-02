import { describe, expect, it } from "vitest";
import { capitalFlowsFromHistory, capitalTimelineFromHistory } from "./position-capital-flows";

const POSITION = "Pos11111111111111111111111111111111111111";
const POOL = "Pool1111111111111111111111111111111111111";
const T0 = 1_790_985_600;
const open = { kind: "open" as const, poolState: POOL, nftOwner: "Own", tickLower: 0, tickUpper: 10, liquidity: "1", amountA: "5", amountB: "100" };
const add = { kind: "increase" as const, positionNftMint: POSITION, liquidity: "1", amountA: "0", amountB: "50" };
const collectOnly = { kind: "decrease" as const, positionNftMint: POSITION, liquidity: "0", principalA: "0", principalB: "0", feeA: "1", feeB: "2" };
const remove = { kind: "decrease" as const, positionNftMint: POSITION, liquidity: "1", principalA: "5", principalB: "150", feeA: "0", feeB: "0" };

describe("capitalFlowsFromHistory", () => {
  it("keeps deposits and principal withdrawals, drops fee-only collects, and never invents flows", () => {
    const flows = capitalFlowsFromHistory(
      [{ blockTime: T0, events: [open] }, { blockTime: T0 + 10, events: [collectOnly] }, { blockTime: T0 + 20, events: [add] }, { blockTime: T0 + 30, events: [remove] }],
      POSITION, POOL, T0);
    expect(flows.map((f) => f.time)).toEqual([T0, T0 + 20, T0 + 30]);
    expect(flows[0]).toMatchObject({ deposited: { a: 5n, b: 100n }, withdrawnPrincipal: { a: 0n, b: 0n } });
    expect(flows[2]).toMatchObject({ withdrawnPrincipal: { a: 5n, b: 150n } });
  });

  it("places an event without a block time at the previous event time instead of dropping its deposit", () => {
    const flows = capitalFlowsFromHistory([{ blockTime: T0, events: [open] }, { blockTime: null, events: [add] }], POSITION, POOL, T0);
    expect(flows).toHaveLength(2);
    expect(flows[1]!.time).toBe(T0);
  });

  it("ignores events of other positions / pools", () => {
    const other = { ...add, positionNftMint: "Other" };
    expect(capitalFlowsFromHistory([{ blockTime: T0, events: [other, { ...open, poolState: "Elsewhere" }] }], POSITION, POOL, T0)).toEqual([]);
  });
});

describe("capitalTimelineFromHistory", () => {
  const history = [{ blockTime: T0, events: [open] }, { blockTime: T0 + 86_400, events: [remove] }];
  it("runs to the evaluation time for a position with liquidity", () => {
    expect(capitalTimelineFromHistory({ history, positionMint: POSITION, poolId: POOL, openedAt: T0, evaluatedAt: T0 + 10 * 86_400, liquidityEmpty: false })?.endSeconds)
      .toBe(T0 + 10 * 86_400);
  });
  it("ends at the last principal flow for an emptied position", () => {
    expect(capitalTimelineFromHistory({ history, positionMint: POSITION, poolId: POOL, openedAt: T0, evaluatedAt: T0 + 10 * 86_400, liquidityEmpty: true })?.endSeconds)
      .toBe(T0 + 86_400);
  });
  it("is null without an open time", () => {
    expect(capitalTimelineFromHistory({ history, positionMint: POSITION, poolId: POOL, openedAt: null, evaluatedAt: T0, liquidityEmpty: false })).toBeNull();
  });
});
