import { describe, expect, it } from "vitest";
import {
  assertReadOnlyExit,
  exitEstimateView,
  exitPreviewFailure,
  exitPreviewUrl,
  jupiterQuoteError,
  oversizedExit,
  type Exit,
} from "./exit-estimate-model";

const verified: Exit = {
  status: "verified-preview",
  sent: false,
  executable: false,
  recoveryUSDCAtomic: "1500000",
  recoverySOLLamports: "-5000",
  localExpiresAt: "2030-01-01T00:00:00.000Z",
};
const idle = { exit: null, busy: false, error: null, now: 0, autoExit: false, nftAccount: undefined, waitingForAccount: false, waitExpired: false, directUsdc: false };

describe("exit estimate model", () => {
  it("builds the preview url with the optional NFT account", () => {
    expect(exitPreviewUrl("p 1", undefined)).toBe("/api/lp-decision/exit-preview?positionId=p%201&convertRent=0");
    expect(exitPreviewUrl("p1", "acc/1")).toBe("/api/lp-decision/exit-preview?positionId=p1&convertRent=0&nftAccount=acc%2F1");
  });

  it("turns a failed response into an error named by the server code", () => {
    const failure = exitPreviewFailure({ status: "x", error: "Bad", errorCode: "jupiter_unavailable" });
    expect(failure.message).toBe("Bad");
    expect(failure.name).toBe("jupiter_unavailable");
    expect(exitPreviewFailure({ status: "x" }).message).toBe("Public source is unavailable right now");
    expect(exitPreviewFailure({ status: "x" }).name).toBe("Error");
  });

  it("accepts only read-only previews with complete verified amounts", () => {
    expect(() => assertReadOnlyExit(verified)).not.toThrow();
    expect(() => assertReadOnlyExit({ ...verified, sent: true })).toThrow("Read-only exit contract mismatch");
    expect(() => assertReadOnlyExit({ ...verified, executable: undefined })).toThrow("Read-only exit contract mismatch");
    expect(() => assertReadOnlyExit({ ...verified, recoveryUSDCAtomic: "-1" })).toThrow("Exit amounts or expiry are missing");
    expect(() => assertReadOnlyExit({ ...verified, localExpiresAt: "soon" })).toThrow("Exit amounts or expiry are missing");
    expect(() => assertReadOnlyExit({ ...verified, status: "partial", recoveryUSDCAtomic: undefined })).not.toThrow();
  });

  it("recognises oversized exits and Jupiter quote errors", () => {
    expect(oversizedExit({ status: "x", reason: "tx exceeds 1232 bytes" })).toBe(true);
    expect(oversizedExit({ status: "x", error: "fine" })).toBe(false);
    expect(jupiterQuoteError("x", "jupiter_unavailable")).toBe(true);
    expect(jupiterQuoteError("Jupiter swap quotes are temporarily unavailable")).toBe(true);
    expect(jupiterQuoteError("other")).toBe(false);
  });

  it("shows the manual button in manual mode and hides it while an automatic run is in flight", () => {
    expect(exitEstimateView(idle)).toMatchObject({ manualButton: true, showButton: true, unsupported: false, expired: false });
    const auto = { ...idle, autoExit: true, nftAccount: "acc" };
    expect(exitEstimateView(auto)).toMatchObject({ manualButton: false, showButton: false });
    expect(exitEstimateView({ ...auto, error: "boom" }).showButton).toBe(true);
    expect(exitEstimateView({ ...auto, error: "boom", busy: true }).showButton).toBe(false);
  });

  it("waits for the account in automatic mode until the wait runs out", () => {
    const waiting = { ...idle, autoExit: true, waitingForAccount: true };
    expect(exitEstimateView(waiting)).toMatchObject({ waitingText: true, manualButton: false });
    expect(exitEstimateView({ ...waiting, waitExpired: true })).toMatchObject({ waitingText: false, manualButton: true });
  });

  it("marks an elapsed estimate expired and offers a recalculation", () => {
    const auto = { ...idle, autoExit: true, nftAccount: "acc", exit: verified };
    expect(exitEstimateView({ ...auto, now: Date.parse("2029-01-01") })).toMatchObject({ expired: false, showButton: false });
    expect(exitEstimateView({ ...auto, now: Date.parse("2031-01-01") })).toMatchObject({ expired: true, showButton: true });
  });

  it("treats a USDC-holding pool and an unsupported result as unsupported with no button", () => {
    expect(exitEstimateView({ ...idle, directUsdc: true })).toMatchObject({ unsupported: true, showButton: false });
    expect(exitEstimateView({ ...idle, exit: { status: "unsupported" } }).unsupported).toBe(true);
  });
});
