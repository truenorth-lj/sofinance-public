import { describe, expect, it } from "vitest";
import type { OpenSubmitStage } from "../open/use-open-submission";
import { inFlightStage, isTxFlowStage, TX_FLOW_STAGES, txFlowBusy, txFlowCloseLocked, txFlowStageOf } from "./tx-flow-stage";

// Every stage an open (and its SOL swap step) can be in. A new stage fails the exhaustiveness check below.
const OPEN_STAGES = ["swap-preparing", "swap-wallet", "swap-checking", "swap-broadcasting", "swap-pending",
  "preparing", "wallet", "checking", "broadcasting", "pending", "confirmed", "failed", "expired", "manual-review", null,
] as const satisfies readonly OpenSubmitStage[];
type Missing = Exclude<OpenSubmitStage, (typeof OPEN_STAGES)[number]>;
const exhaustive: [Missing] extends [never] ? true : Missing = true;

// The open controller's previous inline definitions, kept verbatim as the reference.
const previousBusy = (operationStage: OpenSubmitStage) => operationStage === "preparing" || operationStage === "wallet" || operationStage === "checking" || operationStage === "broadcasting" ||
  operationStage === "swap-preparing" || operationStage === "swap-wallet" || operationStage === "swap-checking" || operationStage === "swap-broadcasting" ||
  operationStage === "swap-pending";
const previousCloseLocked = (operationStage: OpenSubmitStage) => operationStage === "preparing" || operationStage === "wallet" || operationStage === "broadcasting" ||
  operationStage === "swap-preparing" || operationStage === "swap-wallet" || operationStage === "swap-broadcasting";

describe("tx-flow stage machine", () => {
  it("covers every open stage", () => expect(exhaustive).toBe(true));

  it.each(OPEN_STAGES)("busy and close lock for %s match the open controller's previous rules", (stage) => {
    expect(txFlowBusy(stage)).toBe(previousBusy(stage));
    expect(txFlowCloseLocked(stage)).toBe(previousCloseLocked(stage));
  });

  it("knows the in-flight stages of either step", () => {
    expect(TX_FLOW_STAGES).toEqual(["preparing", "wallet", "checking", "broadcasting"]);
    expect(isTxFlowStage("wallet")).toBe(true);
    expect(isTxFlowStage("swap-wallet")).toBe(false);
    expect(isTxFlowStage(null)).toBe(false);
    expect(inFlightStage("swap-broadcasting")).toBe("broadcasting");
    expect(inFlightStage("swap-pending")).toBeNull();
    expect(inFlightStage("confirmed")).toBeNull();
  });

  it("shows pipeline stages the way the open flow always did", () => {
    // Previous mapping: stage === "confirming" ? "broadcasting" : stage === "expiring" ? "checking" : stage
    expect(txFlowStageOf("preparing")).toBe("preparing");
    expect(txFlowStageOf("wallet")).toBe("wallet");
    expect(txFlowStageOf("checking")).toBe("checking");
    expect(txFlowStageOf("expiring")).toBe("checking");
    expect(txFlowStageOf("confirming")).toBe("broadcasting");
  });
});
