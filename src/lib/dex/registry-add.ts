import type { BuildAdd } from "./add-prepare";
import type { ValidateSignedAdd } from "./add-submit";
import type { QuoteAdd, ReadAddState } from "./selected-read";
import { DexUnsupportedError } from "./errors";
import type { DexRegistry } from "./registry";
import { nativePositionCapabilities, type DexModuleLookup } from "./registry-lookup";

/** Adding to a position: build, signed-add validation, quote and state. */
export function buildAddRegistry(lookup: DexModuleLookup): Pick<DexRegistry, "buildAdd" | "validateSignedAdd" | "quoteAdd" | "readAddState"> {
  return {
    async buildAdd(id: string, ...args: Parameters<BuildAdd>) {
      const entry = lookup.module(id);
      if (!entry || !nativePositionCapabilities(entry).deposit.supported || !entry.buildAdd) throw new DexUnsupportedError();
      const [command, options] = args;
      // A module may lazy-load before reading these values; retain the initiating preview/build terms.
      return entry.buildAdd({ ...command, selection: { ...command.selection } }, options ? { ...options } : undefined);
    },
    async validateSignedAdd(id: string, command: Parameters<ValidateSignedAdd>[0],
      connection: Parameters<ValidateSignedAdd>[1], profile: Parameters<ValidateSignedAdd>[2]) {
      const entry = lookup.module(id);
      // Existing signed operations still require full validation when new deposits are disabled.
      // This binding is not an authorization bypass: the trusted caller verifies the permit/message first.
      if (!entry?.validateSignedAdd) throw new DexUnsupportedError();
      return entry.validateSignedAdd({ ...command, permitInput: structuredClone(command.permitInput) }, connection, profile);
    },
    async quoteAdd(id: string, command: Parameters<QuoteAdd>[0], context?: Parameters<QuoteAdd>[1]) {
      const entry = lookup.module(id);
      if (!entry || !nativePositionCapabilities(entry).deposit.supported || !entry.quoteAdd) throw new DexUnsupportedError();
      // Keep request identity stable while retaining the shared signal, budget and connection.
      const input = { ...command, selection: { ...command.selection } };
      const scope = context ? { ...context } : undefined;
      scope?.signal.throwIfAborted();
      const quote = await entry.quoteAdd(input, scope);
      scope?.signal.throwIfAborted();
      return quote;
    },
    async readAddState(id: string, command: Parameters<ReadAddState>[0]) {
      const entry = lookup.module(id);
      // State remains readable for diagnostics and recovery when new deposits are unavailable.
      if (!entry?.readAddState) throw new DexUnsupportedError();
      return entry.readAddState({ ...command, selection: { ...command.selection } });
    },
  };
}
