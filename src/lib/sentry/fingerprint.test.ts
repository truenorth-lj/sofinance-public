import { describe, expect, it } from "vitest";
import type { ErrorEvent } from "@sentry/nextjs";
import { JupiterHttpError, JupiterUnavailableError } from "@sofinance/engine/jupiter/errors";
import { JUPITER_API_HOST } from "@sofinance/engine/jupiter/urls";
import { RpcHttpError, RpcUnavailableError } from "@sofinance/engine/rpc/errors";
import { CompoundSendError } from "../public-error";
import { applyStableFingerprint, fingerprintForApiError, scrubLeakedRpcHost, upstreamHostForError } from "./fingerprint";

describe("upstreamHostForError", () => {
  it("uses the Jupiter API host for Jupiter errors and solana-rpc when the RPC message has no host", () => {
    expect(upstreamHostForError(new JupiterHttpError(429, "/swap/v1/quote"))).toBe(JUPITER_API_HOST);
    expect(upstreamHostForError(new JupiterUnavailableError())).toBe(JUPITER_API_HOST);
    expect(upstreamHostForError(new RpcHttpError(429, "RPC HTTP 429"))).toBe("solana-rpc");
  });

  it("returns solana-rpc for RPC errors even when the message or cause contains a private RPC URL", () => {
    const privateUrl = "https://user:secret@private-node.rpc.internal/v0/KEY";
    expect(upstreamHostForError(new RpcHttpError(429, `RPC HTTP 429 ${privateUrl}`))).toBe("solana-rpc");
    expect(upstreamHostForError(new RpcUnavailableError(new Error(`fetch failed ${privateUrl}`)))).toBe("solana-rpc");
    expect(upstreamHostForError(new Error(`RPC request failed ${privateUrl}`))).toBe("solana-rpc");
    expect(fingerprintForApiError(new RpcHttpError(429, `RPC HTTP 429 ${privateUrl}`), "/api/wallet"))
      .toEqual(["upstream-429", "solana-rpc", "/api/wallet"]);
  });

  it("still reads a non-RPC hostname and strips credentials", () => {
    expect(upstreamHostForError(new Error("failed https://user:secret@quotes.example.com/v1"))).toBe("quotes.example.com");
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

  it("scrubs a private RPC host out of tags, fingerprint, and extras", () => {
    const event = scrubLeakedRpcHost({
      tags: { route: "/api/wallet", error_class: "RpcHttpError", http_status: "429", upstream_host: "private-node.rpc.internal" },
      fingerprint: ["upstream-429", "private-node.rpc.internal", "/api/wallet"],
      extra: { detail: "https://user:secret@private-node.rpc.internal/v0/KEY", node: "private-node.rpc.internal" },
      exception: { values: [{ type: "RpcHttpError", value: "RPC HTTP 429" }] },
    } as unknown as ErrorEvent);
    expect(event.tags).toMatchObject({ route: "/api/wallet", upstream_host: "solana-rpc" });
    expect(event.fingerprint).toEqual(["upstream-429", "solana-rpc", "/api/wallet"]);
    expect(JSON.stringify(event.extra)).not.toContain("private-node.rpc.internal");
    expect(JSON.stringify(event.extra)).not.toMatch(/https?:\/\//);
  });

  it("scrubs a private RPC host that does not contain the rpc label", () => {
    const event = applyStableFingerprint({
      tags: { route: "/api/wallet", error_class: "RpcUnavailableError", http_status: "429", upstream_host: "node.provider.internal" },
      extra: { endpoint: "node.provider.internal", version: "1.2.3" },
      exception: { values: [{ type: "RpcUnavailableError", value: "Solana RPC is temporarily unavailable" }] },
    } as unknown as ErrorEvent);
    expect(event.tags).toMatchObject({ upstream_host: "solana-rpc" });
    expect(event.fingerprint).toEqual(["upstream-429", "solana-rpc", "/api/wallet"]);
    expect(event.extra).toEqual({ endpoint: "solana-rpc", version: "1.2.3" });
  });

  it("leaves a non-RPC upstream host alone", () => {
    const event = applyStableFingerprint({
      tags: { route: "/api/selected-quote", http_status: "429", upstream_host: "quotes.example.com" },
      extra: { endpoint: "quotes.example.com" },
      exception: { values: [{ type: "Error", value: "HTTP 429" }] },
    } as unknown as ErrorEvent);
    expect(event.tags).toMatchObject({ upstream_host: "quotes.example.com" });
    expect(event.fingerprint).toEqual(["upstream-429", "quotes.example.com", "/api/selected-quote"]);
    expect(event.extra).toEqual({ endpoint: "quotes.example.com" });
  });
});
