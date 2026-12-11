import type { BuildCompound, BuildCompoundRecovery } from "./compound-prepare";
import type { ReadCompoundState, ConfirmCompound, ImportCompoundReceipt, VerifyCompoundReceipt, ReadCompoundRecoveryAccounts } from "./compound-read";
import type { ValidateSignedCompound } from "./compound-submit";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import { nativePositionCapabilities, type DexModuleLookup } from "./registry-lookup";

/** Compounding: build and recovery, signed-compound validation, plus readback, confirmation, receipt import and cleanup reads. */
export function buildCompoundRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "buildCompound" | "buildCompoundRecovery" | "validateSignedCompound" | "readCompoundState" | "confirmCompound"
  | "importCompoundReceipt" | "verifyCompoundReceipt" | "readCompoundRecoveryAccounts"> {
  return {
    async buildCompound(id: string, command: Parameters<BuildCompound>[0]) {
      const entry = lookup.module(id);
      if (!entry || !nativePositionCapabilities(entry).compound.supported
        || !entry.buildCompound) throw new DexUnsupportedError();
      return entry.buildCompound(structuredClone(command));
    },
    async buildCompoundRecovery(id: string, command: Parameters<BuildCompoundRecovery>[0]) {
      const entry = lookup.module(id);
      // Recovery must remain usable when new compounding is disabled.
      if (!entry?.buildCompoundRecovery) throw new DexUnsupportedError();
      return entry.buildCompoundRecovery(structuredClone(command));
    },
    async validateSignedCompound(id: string, command: Parameters<ValidateSignedCompound>[0], connection: Parameters<ValidateSignedCompound>[1]) {
      const entry = lookup.module(id);
      // A signed compound is still fully validated when new compounding is disabled; the caller verifies the permit first.
      if (!entry?.validateSignedCompound) throw new DexUnsupportedError();
      return entry.validateSignedCompound({ ...command, summary: structuredClone(command.summary) }, connection);
    },
    async readCompoundState(id: string, command: Parameters<ReadCompoundState>[0], connection: Parameters<ReadCompoundState>[1]) {
      const entry = lookup.module(id);
      if (!entry?.readCompoundState) throw new DexUnsupportedError();
      return entry.readCompoundState({ ...command }, connection);
    },
    async confirmCompound(id: string, command: Parameters<ConfirmCompound>[0], connection: Parameters<ConfirmCompound>[1]) {
      const entry = lookup.module(id);
      if (!entry?.confirmCompound) throw new DexUnsupportedError();
      return entry.confirmCompound(structuredClone(command), connection);
    },
    async importCompoundReceipt(id: string, command: Parameters<ImportCompoundReceipt>[0], connection: Parameters<ImportCompoundReceipt>[1]) {
      const entry = lookup.module(id);
      if (!entry?.importCompoundReceipt) throw new DexUnsupportedError();
      return entry.importCompoundReceipt({ ...command }, connection);
    },
    async verifyCompoundReceipt(id: string, command: Parameters<VerifyCompoundReceipt>[0], connection: Parameters<VerifyCompoundReceipt>[1]) {
      const entry = lookup.module(id);
      if (!entry?.verifyCompoundReceipt) throw new DexUnsupportedError();
      return entry.verifyCompoundReceipt({ ...command }, connection);
    },
    async readCompoundRecoveryAccounts(id: string, command: Parameters<ReadCompoundRecoveryAccounts>[0],
      connection: Parameters<ReadCompoundRecoveryAccounts>[1]) {
      const entry = lookup.module(id);
      // Cleanup of earlier compounds must remain usable when new compounding is disabled.
      if (!entry?.readCompoundRecoveryAccounts) throw new DexUnsupportedError();
      return entry.readCompoundRecoveryAccounts(structuredClone(command), connection);
    },
  };
}
