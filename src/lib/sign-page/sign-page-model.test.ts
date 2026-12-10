import { describe, expect, it } from "vitest";
import type { PendingSignPayload } from "@/lib/pending-sign-token";
import {
  signBusyLabel, signFlow, signKindLabel, signPageStatus, signPageView, signSendBlockHeight, signStatusMessage, signSuccessTitle,
  type SignPageStatus,
} from "./sign-page-model";

const WALLET = "Wa11et1111111111111111111111111111111111111";
const OTHER = "0ther22222222222222222222222222222222222222";
const payload = (kind: PendingSignPayload["kind"] = "compound"): PendingSignPayload => ({
  kind, wallet: WALLET, unsignedTransaction: "AA==", permit: "p", submitArgs: {}, expiresAt: 0,
});
const view = (over: Partial<Parameters<typeof signPageView>[0]> = {}) => signPageView({
  loadStatus: "loaded", signStatus: "idle", payload: payload(), wallet: WALLET, connected: true,
  uncertain: "", error: "", signature: "", open: { attemptSignature: undefined, loaded: true, pending: false }, ...over,
});

describe("signPageStatus", () => {
  it("lets load failures win, then the sign step, then the wallet check", () => {
    expect(signPageStatus("loading", "success", payload(), OTHER)).toBe("loading");
    expect(signPageStatus("expired", "signing", payload(), WALLET)).toBe("expired");
    expect(signPageStatus("error", "signing", payload(), WALLET)).toBe("error");
    expect(signPageStatus("loaded", "checking", payload(), OTHER)).toBe("checking");
    expect(signPageStatus("loaded", "submitting", null, undefined)).toBe("submitting");
    expect(signPageStatus("loaded", "success", payload(), WALLET)).toBe("success");
    expect(signPageStatus("loaded", "idle", payload(), OTHER)).toBe("wallet-mismatch");
    expect(signPageStatus("loaded", "idle", payload(), undefined)).toBe("ready");
    expect(signPageStatus("loaded", "idle", null, OTHER)).toBe("ready");
  });
});

describe("signStatusMessage", () => {
  const base = { payload: payload(), connected: true, uncertain: "", error: "" };
  it("keeps the page copy", () => {
    const messages = (["loading", "expired", "ready", "signing", "checking", "submitting", "success", "error"] as SignPageStatus[])
      .map((status) => signStatusMessage(status, base));
    expect(messages).toEqual([
      "Verifying sign token...",
      "This sign token has expired or is invalid. Sign tokens expire after 60-120 seconds.",
      "Review the transaction details below and sign to submit.",
      "Waiting for wallet signature...",
      "Your wallet returned an error. Checking Solana before anything else...",
      "Broadcasting transaction to Solana...",
      "Transaction submitted successfully! Redirecting to the app...",
      "An error occurred",
    ]);
    expect(signStatusMessage("ready", { ...base, connected: false })).toBe("Connect your wallet to continue.");
    expect(signStatusMessage("success", { ...base, uncertain: "Could not confirm." })).toBe("Could not confirm.");
    expect(signStatusMessage("error", { ...base, error: "Boom" })).toBe("Boom");
    expect(signStatusMessage("wallet-mismatch", base)).toMatch(/^Wrong wallet connected\. Please connect wallet .+\.$/);
    expect(signStatusMessage("wallet-mismatch", { ...base, payload: null })).toBe("Wrong wallet connected. Please connect wallet .");
  });
});

describe("kind labels and flows", () => {
  it("maps every kind", () => {
    const kinds: PendingSignPayload["kind"][] = ["add-liquidity", "withdraw", "open-position", "compound"];
    expect(kinds.map(signKindLabel)).toEqual(["Add Liquidity", "Withdraw", "Open position", "Compound"]);
    expect(signKindLabel(undefined)).toBe("Compound");
    expect(kinds.map(signFlow)).toEqual(["add", "withdraw", "open", "compound"]);
    expect(kinds.map((kind) => signSuccessTitle(signFlow(kind))))
      .toEqual(["Liquidity added", "Withdrawal confirmed", "Position opened", "Compound confirmed"]);
  });
});

describe("signSendBlockHeight", () => {
  it("prefers the token height, falls back to the summary, and treats unusable values as unbounded", () => {
    expect(signSendBlockHeight(123, { lastValidBlockHeight: 456 })).toBe(123);
    expect(signSendBlockHeight(undefined, { lastValidBlockHeight: 456 })).toBe(456);
    expect(signSendBlockHeight(undefined, undefined)).toBe(Number.MAX_SAFE_INTEGER);
    expect(signSendBlockHeight(0, undefined)).toBe(Number.MAX_SAFE_INTEGER);
    expect(signSendBlockHeight("x", undefined)).toBe(Number.MAX_SAFE_INTEGER);
    expect(signSendBlockHeight(1.5, undefined)).toBe(Number.MAX_SAFE_INTEGER);
  });
});

describe("signPageView", () => {
  it("shows Sign only when ready on the token's wallet and, for opens, once the open check settles", () => {
    expect(view()).toMatchObject({ status: "ready", showSign: true, showConnect: false, isBusy: false, kindLabel: "Compound" });
    expect(view({ connected: false })).toMatchObject({ showSign: false, showConnect: true });
    expect(view({ wallet: OTHER })).toMatchObject({ status: "wallet-mismatch", showSign: false, showConnect: false });
    expect(view({ payload: payload("open-position"), open: { attemptSignature: undefined, loaded: true, pending: true } }).showSign).toBe(false);
    expect(view({ payload: payload("open-position"), open: { attemptSignature: undefined, loaded: false, pending: false } }).showSign).toBe(false);
    expect(view({ payload: payload("open-position") }).showSign).toBe(true);
  });
  it("is busy while signing, checking or submitting", () => {
    expect((["signing", "checking", "submitting"] as const).map((signStatus) => view({ signStatus }).isBusy)).toEqual([true, true, true]);
    expect(view({ signStatus: "success" }).isBusy).toBe(false);
    expect((["signing", "checking", "submitting"] as SignPageStatus[]).map(signBusyLabel)).toEqual(["Signing...", "Checking Solana...", "Submitting..."]);
  });
  it("links the tracked open's signature first for opens, the sent signature otherwise", () => {
    const open = { attemptSignature: "attempt", loaded: true, pending: false };
    expect(view({ payload: payload("open-position"), open, signature: "sent" }).verificationSignature).toBe("attempt");
    expect(view({ payload: payload("open-position"), signature: "sent" }).verificationSignature).toBe("sent");
    expect(view({ open, signature: "sent" }).verificationSignature).toBe("sent");
  });
});
