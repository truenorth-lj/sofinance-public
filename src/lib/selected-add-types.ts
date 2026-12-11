/** Compile-time add build DTOs; the Raydium builder remains the single source of their field types. */
import type { buildAndSimulateSelectedZap } from "@/lib/dex/raydium-clmm/selected-zap.server";
export type SelectedAddBuild = Awaited<ReturnType<typeof buildAndSimulateSelectedZap>>;
export type SelectedAddBuildOptions = Parameters<typeof buildAndSimulateSelectedZap>[5];
