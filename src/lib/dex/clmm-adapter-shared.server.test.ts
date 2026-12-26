import { describe, expect, it, vi } from "vitest";
import { Keypair } from "@solana/web3.js";

vi.mock("server-only", () => ({}));

import { DexError } from "./errors";
import {
  CLMM_RANGE_STATUS, createdList, createClmmDexErrorMapper, createClmmGuarded, createClmmNativeIdOf, scrubEndpoint,
} from "./clmm-adapter-shared.server";

describe("CLMM adapter shared helpers", () => {
  it("maps snapshot range sides onto the unified row", () => {
    expect(CLMM_RANGE_STATUS).toEqual({ inside: "in", below: "below", above: "above" });
  });

  it("lists created token accounts only when the step creates some", () => {
    expect(createdList([])).toEqual({});
    expect(createdList([{ mint: "mint", rentLamports: 12n }])).toEqual({ createsTokenAccounts: [{ mint: "mint", rentLamports: "12" }] });
  });

  it("parses a venue position key and keeps that venue's copy", () => {
    const mint = Keypair.generate().publicKey.toBase58();
    const nativeIdOf = createClmmNativeIdOf("orca-whirlpool", {
      notThisVenue: "That position key is not an Orca position.",
      invalidAddress: "That Orca position key is not a valid Solana address.",
    });
    expect(nativeIdOf(`orca-whirlpool:${mint}`)).toBe(mint);
    expect(() => nativeIdOf("byreal-clmm:abc")).toThrow("That position key is not an Orca position.");
    expect(() => nativeIdOf("orca-whirlpool:not-base58!")).toThrow("That Orca position key is not a valid Solana address.");
  });

  it("scrubs endpoint URLs and maps shared plus venue-specific errors", async () => {
    expect(scrubEndpoint("failed https://rpc.example/secret")).toBe("failed [endpoint]");
    const map = createClmmDexErrorMapper({
      completedMessage: (message) => `The Orca request could not be completed: ${message}`,
      extra: (error) => (error instanceof Error && error.message === "pool closed" ? new DexError("UNSUPPORTED", error.message) : undefined),
    });
    expect(map(new DexError("INVALID_REQUEST", "bad"))).toMatchObject({ code: "INVALID_REQUEST", message: "bad" });
    const relay = new Error("missing");
    relay.name = "JupiterRelayMissingError";
    expect(map(relay)).toBe(relay);
    const fee = new Error("no fee account");
    fee.name = "SwapFeeAccountMissingError";
    expect(map(fee)).toMatchObject({ code: "INPUT_TOKEN_UNSUPPORTED", message: "no fee account" });
    expect(map(new Error("pool closed"))).toMatchObject({ code: "UNSUPPORTED", message: "pool closed" });
    expect(map(new Error("rpc https://example.invalid/key"))).toMatchObject({
      code: "UPSTREAM", message: "The Orca request could not be completed: rpc [endpoint]",
    });

    const guarded = createClmmGuarded(map);
    await expect(guarded(async () => "ok")).resolves.toBe("ok");
    await expect(guarded(async () => { throw new Error("boom"); })).rejects.toMatchObject({ code: "UPSTREAM" });
  });
});
