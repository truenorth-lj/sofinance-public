import type { BuildWithdrawal } from "./withdraw-prepare";
import type { ReadWithdrawalStatus } from "./withdraw-status";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import { nativePositionCapabilities, type DexModuleLookup } from "./registry-lookup";

/** Withdrawing: build and status readback. */
export function buildWithdrawRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "buildWithdrawal" | "readWithdrawalStatus"> {
  return {
    async buildWithdrawal(id: string, input: Parameters<BuildWithdrawal>[0], preview?: boolean) {
      const entry = lookup.module(id);
      // Native capabilities describe these compatibility contracts; generic capabilities
      // describe DexAdapter/StepResult. Neither record enables generic HTTP routes.
      if (!entry?.buildWithdrawal) throw new DexUnsupportedError();
      const command = structuredClone(input);
      // Stage 2 converts an already-landed withdrawal. The engine still requires
      // the signed first-stage permit and a matching finalized receipt; the stage
      // label alone cannot authorize it or remove any more liquidity.
      if (!nativePositionCapabilities(entry).withdraw.supported && command?.stage !== "swap") throw new DexUnsupportedError();
      return entry.buildWithdrawal(command, preview);
    },
    async readWithdrawalStatus(id: string, command: Parameters<ReadWithdrawalStatus>[0]) {
      const entry = lookup.module(id);
      // Pending withdrawals must remain reconcilable when new preparation is disabled.
      if (!entry?.readWithdrawalStatus) throw new DexUnsupportedError();
      return entry.readWithdrawalStatus(structuredClone(command));
    },
  };
}
