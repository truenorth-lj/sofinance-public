import type { BuildCompound, BuildCompoundRecovery } from "./compound-prepare";
import type { ReadCompoundState, ConfirmCompound, ImportCompoundReceipt } from "./compound-read";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import { nativePositionCapabilities, type DexModuleLookup } from "./registry-lookup";

/** Compounding: build and recovery, plus readback, confirmation and receipt import. */
export function buildCompoundRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "buildCompound" | "buildCompoundRecovery" | "readCompoundState" | "confirmCompound" | "importCompoundReceipt"> {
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
  };
}
