// MCP open tools (and so /sign links) refuse native SOL while SOL_INPUT_ENABLED is false.
// The shipped flag is on; this suite pins it off to keep the switch covered.
import { beforeEach, describe, expect, it, vi } from "vitest";
const backend = vi.hoisted(() => ({ openQuote: vi.fn(), openBuild: vi.fn() }));
vi.mock("server-only", () => ({}));
vi.mock("@/lib/feature-flags", async (importOriginal) => ({
  ...await importOriginal<typeof import("@/lib/feature-flags")>(),
  SOL_INPUT_ENABLED: false,
}));
vi.mock("@sofinance/engine/protocols/raydium/flows/open-quote", () => ({ getOpenPositionQuoteBundle: backend.openQuote }));
vi.mock("@sofinance/engine/protocols/raydium/flows/open-atomic", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@sofinance/engine/protocols/raydium/flows/open-atomic")>()),
  buildAndSimulateOpenPosition: backend.openBuild,
}));
import { prepareOpenPosition, quoteOpenPosition } from "./tools";
import { prepareOpenPositionSchema, quoteOpenPositionSchema } from "./schemas";
import { VALID_ARGS } from "./test-support/dispatch-fixtures";
import { SIGNING_SECRET } from "@/lib/test-support/send-fixtures";

const NOTE = "SOL deposits are temporarily unavailable — please use another token.";

beforeEach(() => {
  vi.stubEnv("JUPITER_API_KEY", SIGNING_SECRET);
  backend.openQuote.mockReset();
  backend.openBuild.mockReset();
});

describe("MCP open tools with native SOL input", () => {
  it("lp_open_quote rejects before quoting", async () => {
    await expect(quoteOpenPosition(quoteOpenPositionSchema.parse({ ...VALID_ARGS.lp_open_quote, inputKind: "native" })))
      .rejects.toThrow(NOTE);
    expect(backend.openQuote).not.toHaveBeenCalled();
  });

  it("lp_open_prepare rejects before building a transaction or sign link", async () => {
    await expect(prepareOpenPosition(prepareOpenPositionSchema.parse({ ...VALID_ARGS.lp_open_prepare, inputKind: "native" })))
      .rejects.toThrow(NOTE);
    expect(backend.openBuild).not.toHaveBeenCalled();
  });
});
