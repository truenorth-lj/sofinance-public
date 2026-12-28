/**
 * One bounded retry when a deposit's pre-send simulation fails inside a Jupiter swap leg (Orca Open 2/2 and Add,
 * Round 3 live test 12/01: `InstructionError: [2, Custom: 60]` on the second leg). The route Jupiter returned can go
 * stale or hit an AMM that refuses the swap; a fresh quote (without that AMM when the program logs name it) usually
 * clears it. Exactly one retry, then the plain failure. Routing only: the slippage limit, the platform fee rate and the
 * fee guards are the caller's and are not touched here. Pure (no RPC, no env); the caller compiles and simulates.
 */
import { DexError } from "./errors";
import { classifySimulationRejection } from "./simulation-rejection";

export const JUPITER_V6_PROGRAM_ID = "JUP6LkbZbjS1jKKwapdHNy74zcZ3tLUZoi5QNyVTaV4";

/**
 * AMM programs seen inside our Jupiter legs → Jupiter's `excludeDexes` label. A program not listed here is not
 * "identifiable": the retry still re-quotes, it just excludes nothing.
 */
const JUPITER_DEX_LABELS: Readonly<Record<string, string>> = Object.freeze({
  whirLbMiicVdio4qvUfM5KAg6Ct8VwpYzGff3uctyCc: "Whirlpool",
  CAMMCzo5YL8w4VFF8KVHrK22GGUsp5VTaW7grrKgrWqK: "Raydium CLMM",
  CPMMoo8L3F4NbTegBCKVNunggL7H1ZpdTHKxQB5qKP1C: "Raydium CP",
  "675kPX9MHTjS2zt1qfr1NYHuzeLXfQM9H24wFSUt1Mp8": "Raydium",
  LBUZKhRxPF3XUpBCjp4YzTKgLccjZhTSDM9YuVaPwxo: "Meteora DLMM",
  REALQqNEomY6cQGZJUGwywTBD2UmDT32rZcNnfxQ5N2: "Byreal",
  BiSoNHVpsVZW2F7rx2eQ59yQwKxzU5NvBcmKshCSUypi: "BisonFi",
});

/** How many log lines the server log keeps (the tail, where the failing program is). */
export const SIMULATION_LOG_TAIL = 12;

/** A pre-send simulation that returned an error: venue-accurate reason for deterministic rejections, plus what the retry needs. */
export class SimulationFailedError extends DexError {
  readonly instructionIndex: number | null;
  constructor(readonly what: string, readonly err: unknown, readonly logs: readonly string[], dex?: string) {
    const rejection = classifySimulationRejection({ dex, err, logs, what });
    super(
      rejection?.code ?? "UPSTREAM",
      rejection?.message ?? `The ${what} transaction failed in simulation, so nothing was sent: ${JSON.stringify(err)}; ${logs.slice(-4).join(" | ") || "no logs"}`,
    );
    this.name = "SimulationFailedError";
    this.instructionIndex = failingInstructionIndex(err);
  }
}

/** `{ InstructionError: [index, …] }` → index; anything else (e.g. `AccountNotFound`) → null. */
export function failingInstructionIndex(err: unknown): number | null {
  if (!err || typeof err !== "object" || !("InstructionError" in err)) return null;
  const detail = (err as { InstructionError: unknown }).InstructionError;
  return Array.isArray(detail) && Number.isInteger(detail[0]) ? Number(detail[0]) : null;
}

/** The innermost program that failed: the first `Program X failed:` line that is not Jupiter itself (failures bubble up). */
export function failingAmmProgram(logs: readonly string[]): string | null {
  for (const line of logs) {
    const match = /^Program ([1-9A-HJ-NP-Za-km-z]{32,44}) failed:/.exec(line);
    if (match && match[1] !== JUPITER_V6_PROGRAM_ID) return match[1]!;
  }
  return null;
}

type SwapLegFailure = { instructionIndex: number; ammProgram: string | null; excludeDex: string | null };

/**
 * Whether a failed simulation failed on a Jupiter swap leg of `programIds` (the transaction's top-level program per
 * instruction). Null when it failed elsewhere (the deposit itself, an ATA create, …): those are not retried.
 */
export function swapLegFailure(error: SimulationFailedError, programIds: readonly string[]): SwapLegFailure | null {
  const index = error.instructionIndex;
  if (index === null || programIds[index] !== JUPITER_V6_PROGRAM_ID) return null;
  const ammProgram = failingAmmProgram(error.logs);
  return { instructionIndex: index, ammProgram, excludeDex: ammProgram ? JUPITER_DEX_LABELS[ammProgram] ?? null : null };
}

/** Joins Jupiter `excludeDexes` lists (comma-separated labels), without duplicates. */
export function mergeExcludeDexes(...lists: (string | null | undefined)[]): string | undefined {
  const labels = [...new Set(lists.flatMap((list) => (list ?? "").split(",")).map((label) => label.trim()).filter(Boolean))];
  return labels.length ? labels.join(",") : undefined;
}

/** The structured server log line for a failed pre-send simulation: program logs only (no keys, no RPC endpoint). */
export function simulationFailureLog(error: SimulationFailedError, context: { dex: string; op: string; attempt: number; failure: SwapLegFailure | null; retrying: boolean }) {
  return {
    event: "dex_simulation_failed", dex: context.dex, op: context.op, step: error.what, attempt: context.attempt,
    err: error.err, instruction: error.instructionIndex, swapLeg: Boolean(context.failure),
    ammProgram: context.failure?.ammProgram ?? null, excludeDex: context.failure?.excludeDex ?? null, retrying: context.retrying,
    logs: error.logs.slice(-SIMULATION_LOG_TAIL).map((line) => line.slice(0, 300)),
  };
}

type SwapSimAttempt<B> = { built: B; programIds: readonly string[] };

/**
 * Build → simulate; when the simulation fails on a Jupiter swap leg, build once more with a fresh quote (excluding the
 * failing AMM when identifiable) and simulate again. At most 2 builds and 2 simulations. Any other error, a non-swap
 * failure, or a second failure is rethrown unchanged. Every failed simulation is logged through `log`.
 */
export async function withSwapLegSimulationRetry<B, S>(input: {
  dex: string; op: string;
  build: (excludeDexes: string | undefined) => Promise<SwapSimAttempt<B>>;
  simulate: (built: B) => Promise<S>;
  log?: (entry: ReturnType<typeof simulationFailureLog>) => void;
}): Promise<{ built: B; sim: S; retried: boolean; excluded: string | null }> {
  // eslint-disable-next-line no-console
  const log = input.log ?? ((entry) => console.warn(JSON.stringify(entry)));
  const first = await input.build(undefined);
  try {
    return { built: first.built, sim: await input.simulate(first.built), retried: false, excluded: null };
  } catch (error) {
    if (!(error instanceof SimulationFailedError)) throw error;
    const failure = swapLegFailure(error, first.programIds);
    log(simulationFailureLog(error, { dex: input.dex, op: input.op, attempt: 1, failure, retrying: Boolean(failure) }));
    if (!failure) throw error;
    const second = await input.build(failure.excludeDex ?? undefined);
    try {
      return { built: second.built, sim: await input.simulate(second.built), retried: true, excluded: failure.excludeDex };
    } catch (again) {
      if (again instanceof SimulationFailedError) {
        log(simulationFailureLog(again, { dex: input.dex, op: input.op, attempt: 2, failure: swapLegFailure(again, second.programIds), retrying: false }));
      }
      throw again;
    }
  }
}
