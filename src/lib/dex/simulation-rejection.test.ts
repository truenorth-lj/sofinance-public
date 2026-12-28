import { describe, expect, it } from "vitest";
import { BYREAL_CLMM_PROGRAM_ID as ENGINE_BYREAL_PROGRAM_ID } from "@sofinance/engine/protocols/byreal/constants";
import { METEORA_DLMM_PROGRAM_ID as ENGINE_METEORA_PROGRAM_ID } from "@sofinance/engine/protocols/meteora/constants";
import { ORCA_WHIRLPOOL_PROGRAM_ID as ENGINE_ORCA_PROGRAM_ID } from "@sofinance/engine/protocols/orca/constants";
import { RAYDIUM_CLMM_PROGRAM_ID as ENGINE_RAYDIUM_PROGRAM_ID } from "@sofinance/engine/ids";
import { BYREAL_CLMM_PROGRAM_ID } from "./byreal-clmm/descriptor";
import { METEORA_DLMM_PROGRAM_ID } from "./meteora-dlmm/descriptor";
import { ORCA_WHIRLPOOL_PROGRAM_ID } from "./orca-whirlpool/descriptor";
import { RAYDIUM_CLMM_PROGRAM_ID } from "./raydium-clmm/descriptor";
import { classifySimulationRejection, simulationRejectionMessage, venueNameFromLogs } from "./simulation-rejection";
import { SimulationFailedError } from "./swap-sim-retry";
import { DexError } from "./errors";

const err6021 = { InstructionError: [3, { Custom: 6021 }] };
const err6017 = { InstructionError: [3, { Custom: 6017 }] };

describe("simulation rejection copy", () => {
  it("keeps descriptor program ids aligned with the engine constants", () => {
    expect(BYREAL_CLMM_PROGRAM_ID).toBe(ENGINE_BYREAL_PROGRAM_ID);
    expect(ORCA_WHIRLPOOL_PROGRAM_ID).toBe(ENGINE_ORCA_PROGRAM_ID);
    expect(RAYDIUM_CLMM_PROGRAM_ID).toBe(ENGINE_RAYDIUM_PROGRAM_ID.toBase58());
    expect(METEORA_DLMM_PROGRAM_ID).toBe(ENGINE_METEORA_PROGRAM_ID);
  });

  it("names Byreal, Orca and Raydium from the failing program and states the range-edge reason", () => {
    for (const [program, venue, dex, err] of [
      [BYREAL_CLMM_PROGRAM_ID, "Byreal", "byreal-clmm", err6021],
      [ORCA_WHIRLPOOL_PROGRAM_ID, "Orca", "orca-whirlpool", err6021],
      [RAYDIUM_CLMM_PROGRAM_ID, "Raydium", "raydium-clmm", err6017],
    ] as const) {
      const logs = [`Program ${program} failed: custom program error: 0x1785`, "Program log: PriceSlippageCheck"];
      expect(venueNameFromLogs(logs, dex)).toBe(venue);
      const rejection = classifySimulationRejection({ dex, err, logs, what: "add" });
      expect(rejection).toMatchObject({ status: 422, code: "SIMULATION_REJECTED", venue });
      expect(rejection!.message).toContain(`${venue} rejected this deposit`);
      expect(rejection!.message).toMatch(/range boundary/);
      expect(rejection!.message).toMatch(/deposit cap/);
      expect(rejection!.message).toMatch(/Nothing was sent/);
      expect(rejection!.message).not.toMatch(/temporarily unavailable|safe to retry|Raydium rejected the liquidity change/i);
      if (venue !== "Raydium") expect(rejection!.message).not.toMatch(/Raydium/);
    }
  });

  it("does not treat an RPC-style unknown simulation error as a deterministic rejection", () => {
    expect(classifySimulationRejection({ dex: "byreal-clmm", err: "AccountNotFound", logs: [] })).toBeNull();
  });

  it("SimulationFailedError for 6021 is SIMULATION_REJECTED, not UPSTREAM", () => {
    const error = new SimulationFailedError("add", err6021, [
      `Program ${BYREAL_CLMM_PROGRAM_ID} failed: custom program error: 0x1785`,
      "Program log: AnchorError: PriceSlippageCheck",
    ], "byreal-clmm");
    expect(error).toBeInstanceOf(DexError);
    expect(error.code).toBe("SIMULATION_REJECTED");
    expect(error.message).toMatch(/^Byreal rejected this deposit/);
    expect(error.message).not.toMatch(/temporarily unavailable|safe to retry/);
  });

  it("explains a generic PriceSlippageCheck without naming the wrong DEX", () => {
    expect(simulationRejectionMessage({ venue: "Orca", err: err6021, logs: ["PriceSlippageCheck"], what: "add" }))
      .toMatch(/^Orca rejected this deposit/);
  });

  it("names Byreal when a Raydium swap hop succeeded and Byreal increase_liquidity then failed 6021", () => {
    const logs = [
      `Program ${RAYDIUM_CLMM_PROGRAM_ID} invoke [2]`,
      `Program ${RAYDIUM_CLMM_PROGRAM_ID} success`,
      `Program ${BYREAL_CLMM_PROGRAM_ID} invoke [1]`,
      "Program log: AnchorError: PriceSlippageCheck",
      `Program ${BYREAL_CLMM_PROGRAM_ID} failed: custom program error: 0x1785`,
    ];
    expect(venueNameFromLogs(logs, "byreal-clmm")).toBe("Byreal");
    const rejection = classifySimulationRejection({ dex: "byreal-clmm", err: err6021, logs, what: "add" });
    expect(rejection).toMatchObject({ status: 422, venue: "Byreal" });
    expect(rejection!.message).toMatch(/^Byreal rejected this deposit/);
    expect(rejection!.message).not.toMatch(/Raydium/);
  });
});
