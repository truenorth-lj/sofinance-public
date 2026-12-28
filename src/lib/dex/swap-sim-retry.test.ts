import { describe, expect, it, vi } from "vitest";
import { DexError } from "./errors";
import {
  failingAmmProgram, failingInstructionIndex, JUPITER_V6_PROGRAM_ID, mergeExcludeDexes, SIMULATION_LOG_TAIL, SimulationFailedError,
  simulationFailureLog, swapLegFailure, withSwapLegSimulationRetry,
} from "./swap-sim-retry";

const CU = "ComputeBudget111111111111111111111111111111";
const WHIRLPOOL = "whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc";
const BISONFI = "BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi";
const UNKNOWN_AMM = "DRVSpZ2YUYYKgZP8XtLhAGtT1zYSCKzeHfb4DgRnrgqD";
/** The Orca 2/2 layout: compute limit, leg A, leg B, increase_liquidity_v2. */
const PROGRAMS = [CU, JUPITER_V6_PROGRAM_ID, JUPITER_V6_PROGRAM_ID, WHIRLPOOL];

const legLogs = (amm: string, code: string) => [
  `Program ${JUPITER_V6_PROGRAM_ID} invoke [1]`, "Program log: Instruction: RouteV2", `Program ${amm} invoke [2]`,
  `Program ${amm} failed: custom program error: ${code}`, `Program ${JUPITER_V6_PROGRAM_ID} consumed 1054 of 1352003 compute units`,
  `Program ${JUPITER_V6_PROGRAM_ID} failed: custom program error: ${code}`,
];
const legFailure = (amm = BISONFI, index = 2) => new SimulationFailedError("deposit", { InstructionError: [index, { Custom: 60 }] }, legLogs(amm, "0x3c"));

function harness(results: (Error | "ok")[]) {
  const builds: (string | undefined)[] = [];
  const simulations: number[] = [];
  const log = vi.fn();
  const run = () => withSwapLegSimulationRetry({
    dex: "orca-whirlpool", op: "open-2/2", log,
    build: async (excludeDexes) => { builds.push(excludeDexes); return { built: builds.length, programIds: PROGRAMS }; },
    simulate: async (built: number) => {
      simulations.push(built);
      const next = results.shift();
      if (next instanceof Error) throw next;
      return { unitsConsumed: 1 };
    },
  });
  return { run, builds, simulations, log };
}

describe("SimulationFailedError", () => {
  it("maps a deterministic simulation rejection to 422 with a plain reason, and keeps unknown failures as UPSTREAM", () => {
    const error = legFailure();
    expect(error).toBeInstanceOf(DexError);
    expect(error.code).toBe("SIMULATION_REJECTED");
    expect(error.message).toBe("The swap for this deposit exceeded its slippage limit. Nothing was sent.");
    expect(error.message).not.toMatch(/temporarily unavailable|safe to retry/i);
    expect(error.instructionIndex).toBe(2);
    const unknown = new SimulationFailedError("add", "AccountNotFound", []);
    expect(unknown.code).toBe("UPSTREAM");
    expect(unknown.message).toBe("The add transaction failed in simulation, so nothing was sent: \"AccountNotFound\"; no logs");
  });

  it("reads the failing instruction and the innermost failing program", () => {
    expect(failingInstructionIndex({ InstructionError: [3, { Custom: 3007 }] })).toBe(3);
    expect(failingInstructionIndex("AccountNotFound")).toBeNull();
    expect(failingAmmProgram(legLogs(BISONFI, "0x3c"))).toBe(BISONFI);
    // Jupiter's own error (e.g. slippage 6001) names no AMM.
    expect(failingAmmProgram([`Program ${JUPITER_V6_PROGRAM_ID} failed: custom program error: 0x1771`])).toBeNull();
  });

  it("is a swap-leg failure only when the failing instruction is a Jupiter leg", () => {
    expect(swapLegFailure(legFailure(), PROGRAMS)).toEqual({ instructionIndex: 2, ammProgram: BISONFI, excludeDex: "BisonFi" });
    expect(swapLegFailure(legFailure(UNKNOWN_AMM), PROGRAMS)).toEqual({ instructionIndex: 2, ammProgram: UNKNOWN_AMM, excludeDex: null });
    expect(swapLegFailure(new SimulationFailedError("deposit", { InstructionError: [3, { Custom: 3007 }] }, []), PROGRAMS)).toBeNull();
    expect(swapLegFailure(new SimulationFailedError("deposit", "BlockhashNotFound", []), PROGRAMS)).toBeNull();
  });

  it("merges excludeDexes lists without duplicates", () => {
    expect(mergeExcludeDexes(undefined, "BisonFi")).toBe("BisonFi");
    expect(mergeExcludeDexes("OpenBook,Phoenix", "Phoenix", " BisonFi ")).toBe("OpenBook,Phoenix,BisonFi");
    expect(mergeExcludeDexes(undefined, "")).toBeUndefined();
  });
});

describe("withSwapLegSimulationRetry", () => {
  it("first simulation passes: one build, one simulation, no retry, nothing logged", async () => {
    const h = harness(["ok"]);
    await expect(h.run()).resolves.toMatchObject({ built: 1, retried: false, excluded: null });
    expect(h.builds).toEqual([undefined]);
    expect(h.simulations).toEqual([1]);
    expect(h.log).not.toHaveBeenCalled();
  });

  it("a swap-leg failure re-quotes exactly once, without the failing AMM, and uses the second build", async () => {
    const h = harness([legFailure(), "ok"]);
    await expect(h.run()).resolves.toMatchObject({ built: 2, retried: true, excluded: "BisonFi" });
    expect(h.builds).toEqual([undefined, "BisonFi"]);
    expect(h.simulations).toEqual([1, 2]);
    expect(h.log).toHaveBeenCalledTimes(1);
    expect(h.log.mock.calls[0]![0]).toMatchObject({ event: "dex_simulation_failed", attempt: 1, swapLeg: true, ammProgram: BISONFI, excludeDex: "BisonFi", retrying: true });
  });

  it("an AMM it can't name still gets the one fresh quote, excluding nothing", async () => {
    const h = harness([legFailure(UNKNOWN_AMM), "ok"]);
    await expect(h.run()).resolves.toMatchObject({ retried: true, excluded: null });
    expect(h.builds).toEqual([undefined, undefined]);
  });

  it("stops after one retry: a second failure is thrown as is, with no third build", async () => {
    const second = legFailure(UNKNOWN_AMM, 1);
    const h = harness([legFailure(), second, "ok"]);
    await expect(h.run()).rejects.toBe(second);
    expect(h.builds).toHaveLength(2);
    expect(h.simulations).toEqual([1, 2]);
    expect(h.log).toHaveBeenCalledTimes(2);
    expect(h.log.mock.calls[1]![0]).toMatchObject({ attempt: 2, retrying: false });
  });

  it("a failure outside the swap legs (the deposit itself) is not retried", async () => {
    const deposit = new SimulationFailedError("deposit", { InstructionError: [3, { Custom: 6017 }] }, [`Program ${WHIRLPOOL} failed: custom program error: 0x1781`]);
    const h = harness([deposit, "ok"]);
    await expect(h.run()).rejects.toBe(deposit);
    expect(h.builds).toEqual([undefined]);
    expect(h.log).toHaveBeenCalledTimes(1);
    expect(h.log.mock.calls[0]![0]).toMatchObject({ swapLeg: false, retrying: false, instruction: 3 });
  });

  it("a transaction-level failure (no instruction) is not retried", async () => {
    const h = harness([new SimulationFailedError("deposit", "InsufficientFundsForFee", []), "ok"]);
    await expect(h.run()).rejects.toBeInstanceOf(SimulationFailedError);
    expect(h.builds).toHaveLength(1);
  });

  it("other errors (a check after simulation, an RPC error) pass through untouched and are not logged as simulations", async () => {
    const other = new DexError("UPSTREAM", "The deposit simulation added no liquidity to the position, so nothing was sent.");
    const h = harness([other]);
    await expect(h.run()).rejects.toBe(other);
    expect(h.builds).toHaveLength(1);
    expect(h.log).not.toHaveBeenCalled();
  });
});

describe("simulationFailureLog", () => {
  it("logs the error, instruction and the program-log tail only, each line capped", () => {
    const long = `Program log: ${"x".repeat(500)}`;
    const logs = [...Array.from({ length: 20 }, (_, i) => `Program log: line ${i}`), long, ...legLogs(BISONFI, "0x3c")];
    const error = new SimulationFailedError("deposit", { InstructionError: [2, { Custom: 60 }] }, logs);
    const entry = simulationFailureLog(error, { dex: "orca-whirlpool", op: "open-2/2", attempt: 1, failure: swapLegFailure(error, PROGRAMS), retrying: true });
    expect(Object.keys(entry).sort()).toEqual(["ammProgram", "attempt", "dex", "err", "event", "excludeDex", "instruction", "logs", "op", "retrying", "step", "swapLeg"]);
    expect(entry.logs).toHaveLength(SIMULATION_LOG_TAIL);
    expect(entry.logs.at(-1)).toBe(`Program ${JUPITER_V6_PROGRAM_ID} failed: custom program error: 0x3c`);
    expect(entry.logs.every((line) => line.length <= 300)).toBe(true);
    expect(entry.err).toEqual({ InstructionError: [2, { Custom: 60 }] });
  });

  it("the default logger writes one JSON line through console.warn", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    await expect(withSwapLegSimulationRetry({
      dex: "orca-whirlpool", op: "add",
      build: async () => ({ built: 1, programIds: PROGRAMS }),
      simulate: async () => { throw new SimulationFailedError("add", { InstructionError: [3, { Custom: 1 }] }, ["Program log: x"]); },
    })).rejects.toBeInstanceOf(SimulationFailedError);
    expect(warn).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(warn.mock.calls[0]![0]))).toMatchObject({ event: "dex_simulation_failed", op: "add", step: "add" });
    warn.mockRestore();
  });
});
