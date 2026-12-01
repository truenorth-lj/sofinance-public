import { describe, expect, it, vi } from "vitest";
import { TxWalletCancelledError } from "@/lib/tx-pipeline";
import type { LandedOutcome } from "@/lib/tx-pipeline";
import {
  beginDetachedWalletCheck, DETACHED_CHECK_UNCONFIRMED, notLandedRowOutcome, unconfirmedDetachedOutcome,
} from "./detached-wallet-check";

const cancelled = (landed: Promise<LandedOutcome>, rejected = false) => {
  const cause = rejected
    ? Object.assign(new Error("User rejected the request."), { code: 4001 })
    : Object.assign(new Error("Wallet disconnected"), { code: 400 });
  return new TxWalletCancelledError(cause, landed);
};

describe("beginDetachedWalletCheck", () => {
  it("confirms a landing inside the window and does not call onLateLanded", async () => {
    const confirmLanded = vi.fn(async (signature: string) => ({ status: "done" as const, signature }));
    const onLateLanded = vi.fn();
    let resolve: (outcome: LandedOutcome) => void = () => {};
    const landed = new Promise<LandedOutcome>((r) => { resolve = r; });
    const release = beginDetachedWalletCheck(cancelled(landed), {
      confirmLanded, onLateLanded, windowMs: 20_000, sleep: () => new Promise(() => {}),
    });
    resolve({ status: "landed", signature: "sig-early" });
    await expect(release).resolves.toEqual({ status: "done", signature: "sig-early" });
    expect(confirmLanded).toHaveBeenCalledExactlyOnceWith("sig-early");
    expect(onLateLanded).not.toHaveBeenCalled();
  });

  it("after the window, returns unconfirmed / Couldn't send (Skip only) and later lands go to onLateLanded once", async () => {
    const confirmLanded = vi.fn(async (signature: string) => ({ status: "done" as const, signature }));
    const onLateLanded = vi.fn();
    let resolve: (outcome: LandedOutcome) => void = () => {};
    const landed = new Promise<LandedOutcome>((r) => { resolve = r; });
    let endWindow: () => void = () => {};
    const sleep = () => new Promise<void>((r) => { endWindow = r; });
    const release = beginDetachedWalletCheck(cancelled(landed, true), {
      confirmLanded, onLateLanded, windowMs: 20_000, sleep,
    });
    endWindow();
    await expect(release).resolves.toEqual(unconfirmedDetachedOutcome());
    expect(confirmLanded).not.toHaveBeenCalled();
    resolve({ status: "landed", signature: "sig-late" });
    await vi.waitFor(() => expect(onLateLanded).toHaveBeenCalledTimes(1));
    expect(onLateLanded).toHaveBeenCalledExactlyOnceWith("sig-late", { status: "done", signature: "sig-late" });
    expect(confirmLanded).toHaveBeenCalledExactlyOnceWith("sig-late");
  });

  it("a definite not-landed answer inside the window is a rejected or failed row, not unconfirmed", async () => {
    const confirmLanded = vi.fn();
    const rejected = cancelled(Promise.resolve({ status: "not-landed" }), true);
    await expect(beginDetachedWalletCheck(rejected, { confirmLanded, windowMs: 20_000, sleep: () => new Promise(() => {}) }))
      .resolves.toEqual(notLandedRowOutcome(rejected));
    expect(confirmLanded).not.toHaveBeenCalled();

    const other = cancelled(Promise.resolve({ status: "not-landed" }), false);
    const outcome = await beginDetachedWalletCheck(other, { confirmLanded, windowMs: 20_000, sleep: () => new Promise(() => {}) });
    expect(outcome).toEqual(notLandedRowOutcome(other));
    expect(outcome).toMatchObject({ status: "failed", retryable: true, notSigned: true });
  });
});

describe("DETACHED_CHECK_UNCONFIRMED", () => {
  it("does not invite a resend of the same transaction", () => {
    expect(DETACHED_CHECK_UNCONFIRMED).toContain("will not be sent again");
    expect(DETACHED_CHECK_UNCONFIRMED.toLowerCase()).not.toMatch(/retry/);
  });
});
