import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { JupiterHttpError, JupiterUnavailableError } from "@sofinance/engine/jupiter/errors";
import { JUPITER_API_HOST } from "@sofinance/engine/jupiter/urls";
import { RpcHttpError } from "@sofinance/engine/rpc/errors";
import { CompoundSendError } from "../public-error";
import { applyStableFingerprint, fingerprintForApiError, upstreamHostForError } from "./fingerprint";

describe("upstreamHostForError", () => {
  it("uses the Jupiter API host for Jupiter errors and solana-rpc when the RPC message has no host", () => {
    expect(upstreamHostForError(new JupiterHttpError(429, "/swap/v1/quote"))).toBe(JUPITER_API_HOST);
    expect(upstreamHostForError(new JupiterUnavailableError())).toBe(JUPITER_API_HOST);
    expect(upstreamHostForError(new RpcHttpError(429, "RPC HTTP 429"))).toBe("solana-rpc");
  });

  it("reads a hostname from an RPC URL and strips credentials", () => {
    expect(upstreamHostForError(new Error("failed https://user:secret@mainnet.helius-rpc.com/v0/KEY"))).toBe("mainnet.helius-rpc.com");
  });

  it("unwraps CompoundSendError", () => {
    expect(upstreamHostForError(new CompoundSendError(new JupiterHttpError(429, "/swap/v1/quote")))).toBe(JUPITER_API_HOST);
  });
});

describe("fingerprintForApiError", () => {
  it("groups upstream 429s by host and route", () => {
    expect(fingerprintForApiError(new JupiterHttpError(429, "/swap/v1/quote"), "/api/selected-quote"))
      .toEqual(["upstream-429", JUPITER_API_HOST, "/api/selected-quote"]);
    expect(fingerprintForApiError(new RpcHttpError(429, "RPC HTTP 429"), "/api/wallet"))
      .toEqual(["upstream-429", "solana-rpc", "/api/wallet"]);
  });

  it("does not fingerprint a non-429 API error", () => {
    expect(fingerprintForApiError(new JupiterHttpError(503, "/swap/v1/quote"), "/api/selected-quote")).toBeUndefined();
    expect(fingerprintForApiError(new Error("Wallet scan failed"), "/api/wallet")).toBeUndefined();
  });
});

describe("applyStableFingerprint", () => {
  it("groups 429 events that already carry route and host tags", () => {
    const event = applyStableFingerprint({
      tags: { route: "/api/selected-quote", http_status: "429", upstream_host: JUPITER_API_HOST },
      exception: { values: [{ type: "JupiterHttpError", value: "Jupiter HTTP 429" }] },
    } as unknown as ErrorEvent);
    expect(event.fingerprint).toEqual(["upstream-429", JUPITER_API_HOST, "/api/selected-quote"]);
  });

  it("groups React #418 hydration errors by route", () => {
    const event = applyStableFingerprint({
      tags: { route: "/" },
      exception: { values: [{ type: "Error", value: "Minified React error #418; visit https://react.dev/errors/418" }] },
    } as unknown as ErrorEvent);
    expect(event.fingerprint).toEqual(["react-hydration", "418", "/"]);
  });

  it("keeps an existing fingerprint and ignores ordinary errors", () => {
    const kept = applyStableFingerprint({
      fingerprint: ["tx-client-failure", "open", "expired"],
      tags: { route: "/api/wallet", http_status: "429" },
      exception: { values: [{ type: "Error", value: "RPC HTTP 429" }] },
    } as unknown as ErrorEvent);
    expect(kept.fingerprint).toEqual(["tx-client-failure", "open", "expired"]);
    const ordinary = applyStableFingerprint({
      tags: { route: "/api/wallet" },
      exception: { values: [{ type: "Error", value: "Wallet scan failed" }] },
    } as unknown as ErrorEvent);
    expect(ordinary.fingerprint).toBeUndefined();
  });

  it("never throws on a hostile event", () => {
    const hostile = { get exception(): never { throw new Error("boom"); } } as unknown as ErrorEvent;
    expect(applyStableFingerprint(hostile)).toBe(hostile);
  });
});
