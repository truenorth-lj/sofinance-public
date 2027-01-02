// @vitest-environment happy-dom
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { createCompoundAllRunner, type CompoundAllDeps, type RowOutcome } from "@/lib/compound-all/runner";
import { compoundAllReducer, createCompoundAllState, type CompoundAllRowInput, type CompoundAllState } from "@/lib/compound-all/state";
import { CompoundAllDialog, compoundAllDismissible, compoundAllProgressText, type CompoundAllActions } from "./compound-all-dialog";
import {
  COMPOUND_ALL_REVIEW_APPROVALS, COMPOUND_ALL_REVIEW_CHECKED, COMPOUND_ALL_REVIEW_ROWS,
  compoundAllReviewLabelOf,
} from "./compound-all-review-fixture";
import { cleanupThroughHost, CLEANUP_WAITING } from "./use-compound-all";
import { COMPOUND_ALL_DEFAULT_SKIP_PREF, selectedAfterSkipPrefChange,
  type CompoundAllSkipPref, withSkipThreshold } from "@/lib/compound-all/skip-threshold";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: unknown }) => createElement("a", { href, ...rest }, children as never) }));

let container: HTMLDivElement, root: Root;
beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  vi.stubGlobal("fetch", vi.fn(async (url: RequestInfo) => {
    if (String(url).includes("/api/sol-usdc-price")) return Response.json({ rate: 150, usdcUsd: 1 });
    return Response.json({});
  }));
  container = document.createElement("div"); document.body.append(container); root = createRoot(container);
});
afterEach(async () => { await act(async () => root.unmount()); container.remove(); vi.unstubAllGlobals(); });

const ray = (n: number): CompoundAllRowInput => ({ key: `raydium-clmm:r${n}` as CompoundAllRowInput["key"], dex: "raydium-clmm", flow: "native-harvest", positionId: `r${n}` });
const met = (n: number, outOfRange = false): CompoundAllRowInput => ({ key: `meteora-dlmm:m${n}` as CompoundAllRowInput["key"], dex: "meteora-dlmm", flow: "registry", positionId: `m${n}`, outOfRange });

/** A runner with scripted outcomes, rendered through the popup; every user answer goes back to the runner. */
function harness(rows: CompoundAllRowInput[], outcomes: Record<string, RowOutcome[]> = {}, cleanup: CompoundAllDeps["runCleanup"] = async () => ({ status: "done", signatures: ["c1"] }),
  skip = COMPOUND_ALL_DEFAULT_SKIP_PREF) {
  const runner = createCompoundAllRunner(withSkipThreshold(rows, skip), {
    runRow: async (row) => outcomes[row.key]?.shift() ?? { status: "done", signature: `sig-${row.positionId}` },
    runCleanup: cleanup,
  });
  let skipPref: CompoundAllSkipPref = skip;
  const setSkipPref = (pref: CompoundAllSkipPref) => {
    skipPref = pref;
    for (const row of runner.state.rows) {
      runner.select(row.key, selectedAfterSkipPrefChange(row, pref), "pref");
    }
  };
  const actions: CompoundAllActions = { select: runner.select, start: () => { void runner.start(); }, retry: runner.retry, skip: runner.skip,
    continue: runner.continue, cancel: runner.cancel, runCleanup: runner.runCleanup, skipCleanup: runner.skipCleanup };
  const render = async (state: CompoundAllState = runner.state) => {
    await act(async () => root.render(createElement(CompoundAllDialog, { open: true, state, labelOf: (key) => ({ title: `Pool ${key.split(":")[1]}`, subtitle: "A / B" }),
      dexName: (dex) => dex === "raydium-clmm" ? "Raydium CLMM" : "Meteora DLMM", actions, onClose: () => {}, skipPref, onSkipPrefChange: setSkipPref })));
  };
  current = { runner, render, setSkipPref };
  return current;
}
let current: { runner: ReturnType<typeof createCompoundAllRunner>; render: (state?: CompoundAllState) => Promise<void>;
  setSkipPref: (pref: CompoundAllSkipPref) => void } | null = null;
const q = (sel: string) => container.querySelector<HTMLElement>(`[data-testid=${sel}]`);
const qa = (sel: string) => [...container.querySelectorAll<HTMLElement>(`[data-testid=${sel}]`)];
/** Lets the runner's promises run, then renders its latest state (the page re-renders on every runner event). */
const settle = async () => {
  for (let i = 0; i < 10; i++) await act(async () => { await new Promise((r) => setTimeout(r, 0)); });
  await current!.render();
};
const click = async (sel: string) => { await act(async () => { q(sel)!.click(); }); await settle(); };

describe("Compound all popup", () => {
  it("names each row's DEX once: the portfolio subtitle already carrying it is not repeated, and one without it gets it added", async () => {
    const { runner } = harness([ray(1), met(1)]);
    const subtitles: Record<string, string> = {
      "raydium-clmm:r1": "A / B · Raydium CLMM · #28op…PMb1", // mixed-DEX wallet: the portfolio subtitle includes the source name
      "meteora-dlmm:m1": "A / B · #k8xh…phjR", // single-DEX wallet: it does not
    };
    await act(async () => root.render(createElement(CompoundAllDialog, { open: true, state: runner.state,
      labelOf: (key) => ({ title: `Pool ${key.split(":")[1]}`, subtitle: subtitles[key] }),
      dexName: (dex) => dex === "raydium-clmm" ? "Raydium CLMM" : "Meteora DLMM",
      actions: { select: runner.select, start: () => {}, retry: runner.retry, skip: runner.skip, continue: runner.continue, cancel: runner.cancel,
        runCleanup: runner.runCleanup, skipCleanup: runner.skipCleanup },
      onClose: () => {}, skipPref: COMPOUND_ALL_DEFAULT_SKIP_PREF, onSkipPrefChange: () => {} })));
    const lines = qa("compound-all-row").map((row) => row.querySelector("p.text-xs.text-smoke")!.textContent);
    expect(lines).toEqual(["A / B · Raydium CLMM · #28op…PMb1", "A / B · #k8xh…phjR · Meteora DLMM"]);
    for (const line of lines) expect(line!.split(" · ").filter((part) => /CLMM|DLMM/.test(part))).toHaveLength(1);
  });

  it("before Start: the approval count, a checkbox on every row, out-of-range Meteora unchecked with its label, and the final cleanup row", async () => {
    const { render, runner } = harness([ray(1), met(1, true), met(2)]);
    await render();
    expect(q("compound-all-approvals")!.textContent).toContain("Start asks for 3 wallet approvals");
    expect(q("compound-all-approvals")!.textContent).toContain("2 compounds + 1 cleanup");
    const checks = qa("compound-all-row-check") as HTMLInputElement[];
    expect(checks.map((c) => c.checked)).toEqual([true, false, true]);
    expect(qa("compound-all-out-of-range")).toHaveLength(1);
    expect(q("compound-all-out-of-range")!.textContent).toContain("Out of range");
    expect(q("compound-all-cleanup-row")).not.toBeNull();
    await act(async () => { checks[1]!.click(); });
    await settle();
    expect(runner.approvals()).toEqual({ rows: 3, cleanup: 1, total: 4 });
    expect(q("compound-all-approvals")!.textContent).toContain("4 wallet approvals");
    expect(container.textContent).not.toMatch(/backtest|earn|yield|apy|guarantee|open source/i);
  });

  it("header approval count matches the checked rows and cleanup state on the review fixture", async () => {
    const { runner } = harness(COMPOUND_ALL_REVIEW_ROWS);
    await act(async () => root.render(createElement(CompoundAllDialog, {
      open: true, state: runner.state,
      labelOf: compoundAllReviewLabelOf,
      dexName: (dex) => dex === "raydium-clmm" ? "Raydium CLMM" : dex === "meteora-dlmm" ? "Meteora" : dex,
      actions: { select: runner.select, start: () => { void runner.start(); }, retry: runner.retry, skip: runner.skip,
        continue: runner.continue, cancel: runner.cancel, runCleanup: runner.runCleanup, skipCleanup: runner.skipCleanup },
      onClose: () => {}, skipPref: COMPOUND_ALL_DEFAULT_SKIP_PREF, onSkipPrefChange: () => {},
    })));
    const checks = qa("compound-all-row-check") as HTMLInputElement[];
    expect(checks.map((c) => c.checked)).toEqual([...COMPOUND_ALL_REVIEW_CHECKED]);
    expect(runner.approvals()).toEqual({ ...COMPOUND_ALL_REVIEW_APPROVALS });
    expect(q("compound-all-approvals")!.textContent).toContain("Start asks for 4 wallet approvals");
    expect(q("compound-all-approvals")!.textContent).toContain("3 compounds + 1 cleanup");
    expect(q("compound-all-cleanup-row")).not.toBeNull();
    expect(q("compound-all-cleanup-row")!.querySelector("input[type=checkbox]")).toBeNull();
    expect(q("compound-all-network-note")!.textContent).toMatch(/Typical network fee for one compound transaction/i);
    expect(q("compound-all-network-note")!.textContent).toMatch(/\$0\.0018 \(12,000 lamports\)/);
    expect(q("compound-all-network-note")!.textContent).toMatch(/up to 55,000 lamports/);
    expect(q("compound-all-network-note")!.textContent).toMatch(/wallet may add a priority fee/i);
    expect(q("compound-all-network-note")!.textContent).toMatch(/does not include temporary harvest-account rent/i);
    expect(container.textContent).not.toMatch(/backtest|earn|yield|apy|guarantee|open source/i);
  });

  it("shows each row's unclaimed fees and estimated network cost, and leaves small-fee rows unchecked with a reason", async () => {
    const { render, runner } = harness([
      { ...ray(1), unclaimedFeesUsd: 2.95 },
      { ...met(1), unclaimedFeesUsd: 0.04 },
      { ...met(2, true), unclaimedFeesUsd: 0.5 },
    ]);
    await render();
    await act(async () => { await Promise.resolve(); });
    const checks = qa("compound-all-row-check") as HTMLInputElement[];
    expect(checks.map((c) => c.checked)).toEqual([true, false, false]);
    expect(q("compound-all-approvals")!.textContent).toContain("Start asks for 2 wallet approvals");
    expect(q("compound-all-approvals")!.textContent).toContain("1 compound + 1 cleanup");
    expect(qa("compound-all-row-costs").map((el) => el.textContent)).toEqual([
      "Unclaimed fees $2.95 · Est. network typically $0.0018",
      "Unclaimed fees $0.04 · Est. network typically $0.0018",
      "Unclaimed fees $0.50 · Est. network typically $0.0018",
    ]);
    expect(q("compound-all-below-threshold")!.textContent).toBe("Unclaimed fees are under $0.10, so this starts unchecked.");
    await act(async () => { checks[1]!.click(); });
    await settle();
    expect(runner.approvals()).toEqual({ rows: 2, cleanup: 1, total: 3 });
    expect(q("compound-all-approvals")!.textContent).toContain("3 wallet approvals");
    expect(container.textContent).not.toMatch(/backtest|earn|yield|apy|guarantee|open source/i);
  });

  it("re-applies the default checks when the skip amount or the control changes, but still lets the user tick a small-fee row", async () => {
    const { render, runner, setSkipPref } = harness([
      { ...ray(1), unclaimedFeesUsd: 0.2 },
      { ...met(1), unclaimedFeesUsd: 0.05 },
    ]);
    await render();
    expect((qa("compound-all-row-check") as HTMLInputElement[]).map((c) => c.checked)).toEqual([true, false]);
    await act(async () => { setSkipPref({ enabled: true, amountUsd: 0.5 }); });
    await settle();
    expect((qa("compound-all-row-check") as HTMLInputElement[]).map((c) => c.checked)).toEqual([false, false]);
    expect(q("compound-all-approvals")!.textContent).toContain("0 wallet approvals");
    expect((q("compound-all-start") as HTMLButtonElement).disabled).toBe(true);
    await act(async () => { setSkipPref({ enabled: false, amountUsd: 0.5 }); });
    await settle();
    expect((qa("compound-all-row-check") as HTMLInputElement[]).map((c) => c.checked)).toEqual([true, true]);
    expect(runner.approvals()).toEqual({ rows: 2, cleanup: 1, total: 3 });
  });

  it("starts a row with no USD price unchecked, shows why, and still lets the user tick it", async () => {
    const { render, runner } = harness([
      { ...ray(1), unclaimedFeesUsd: 0.76 },
      { ...ray(2), unclaimedFeesUsd: null },
    ]);
    await render();
    const checks = qa("compound-all-row-check") as HTMLInputElement[];
    expect(checks.map((c) => c.checked)).toEqual([true, false]);
    expect(q("compound-all-unpriced")!.textContent).toBe("Unclaimed fees could not be priced in USD, so this starts unchecked.");
    expect(qa("compound-all-row-costs")[1]!.textContent).toContain("Unclaimed fees —");
    expect(q("compound-all-approvals")!.textContent).toContain("Start asks for 2 wallet approvals");
    await act(async () => { checks[1]!.click(); });
    await settle();
    expect(runner.approvals()).toEqual({ rows: 2, cleanup: 1, total: 3 });
    expect(q("compound-all-approvals")!.textContent).toContain("3 wallet approvals");
  });

  it("keeps manual checks and unchecks when the skip amount or the control changes", async () => {
    const { render, runner, setSkipPref } = harness([
      { ...ray(1), unclaimedFeesUsd: 0.2 },
      { ...met(1), unclaimedFeesUsd: 0.05 },
    ]);
    await render();
    const checks = qa("compound-all-row-check") as HTMLInputElement[];
    expect(checks.map((c) => c.checked)).toEqual([true, false]);
    await act(async () => { checks[0]!.click(); checks[1]!.click(); }); // uncheck large, check small
    await settle();
    expect((qa("compound-all-row-check") as HTMLInputElement[]).map((c) => c.checked)).toEqual([false, true]);
    await act(async () => { setSkipPref({ enabled: true, amountUsd: 0.5 }); });
    await settle();
    expect((qa("compound-all-row-check") as HTMLInputElement[]).map((c) => c.checked)).toEqual([false, true]);
    await act(async () => { setSkipPref({ enabled: false, amountUsd: 0.5 }); });
    await settle();
    expect((qa("compound-all-row-check") as HTMLInputElement[]).map((c) => c.checked)).toEqual([false, true]);
    expect(runner.approvals()).toEqual({ rows: 1, cleanup: 0, total: 1 });
  });

  it("no Raydium row selected: no cleanup row and no cleanup approval; nothing selected disables Start", async () => {
    const { render, runner } = harness([ray(1), met(1)]);
    runner.select(ray(1).key, false);
    await render();
    expect(q("compound-all-approvals")!.textContent).toContain("1 wallet approval");
    expect(q("compound-all-cleanup-row")).toBeNull();
    runner.select(met(1).key, false);
    await render();
    expect((q("compound-all-start") as HTMLButtonElement).disabled).toBe(true);
  });

  it("pauses after 10 rows with Continue / Stop", async () => {
    const rows = Array.from({ length: 12 }, (_, i) => met(i + 1));
    const { render } = harness(rows);
    await render();
    await click("compound-all-start");
    await settle();
    expect(q("compound-all-body")!.dataset.phase).toBe("paused-checkpoint");
    expect(q("compound-all-checkpoint")!.textContent).toContain("10 positions done. Continue with the next ones?");
    expect(qa("compound-all-row").filter((row) => row.dataset.status === "done")).toHaveLength(10);
    await click("compound-all-continue");
    await settle();
    expect(q("compound-all-summary")!.textContent).toContain("Compounded12");
  });

  it("a failure pauses with Retry / Skip; a row that may still land offers Skip only", async () => {
    const { render } = harness([met(1), met(2)], {
      "meteora-dlmm:m1": [{ status: "rejected", error: "You rejected the request.", retryable: true }],
      "meteora-dlmm:m2": [{ status: "failed", error: "This compound is still confirming.", retryable: false, outcomeUnconfirmed: true }],
    });
    await render();
    await click("compound-all-start");
    await settle();
    expect(q("compound-all-body")!.dataset.phase).toBe("paused-failure");
    expect(q("compound-all-failure")!.querySelector("p")!.textContent).toBe("This position did not compound. Try it again, or skip it.");
    expect(q("compound-all-retry")).not.toBeNull();
    expect(container.textContent).toContain("You rejected the request.");
    await click("compound-all-retry");
    await settle();
    expect(q("compound-all-failure")!.querySelector("p")!.textContent).toContain("isn't confirmed yet");
    expect(q("compound-all-retry")).toBeNull();
    expect(q("compound-all-skip")).not.toBeNull();
    await click("compound-all-skip");
    await settle();
    expect(q("compound-all-summary")!.textContent).toContain("Skipped1");
    expect(q("compound-all-summary")!.textContent).toContain("Finished.");
    expect(q("compound-all-summary")!.textContent).not.toContain("All done.");
  });

  it("a still-confirming or unknown result (Skip only) does not say the position did not compound", async () => {
    const { render } = harness([met(1)], {
      "meteora-dlmm:m1": [{ status: "failed", error: "This compound is still confirming. Check it in Activity before trying again.", retryable: false, outcomeUnconfirmed: true }],
    });
    await render();
    await click("compound-all-start");
    await settle();
    expect(q("compound-all-failure")!.querySelector("p")!.textContent).toBe("This position's result isn't confirmed yet. Skip it to go on; check Portfolio later.");
    expect(q("compound-all-retry")).toBeNull();
    expect(q("compound-all-skip")).not.toBeNull();
    expect(qa("compound-all-row")[0]!.textContent).toContain("Unconfirmed");
    expect(qa("compound-all-row")[0]!.textContent).not.toContain("Failed");
  });

  it("a non-explicit wallet cancel is labelled Couldn't send, not Rejected in wallet, and the pause is the unconfirmed copy", async () => {
    const error = "Couldn't send the transaction: the wallet disconnected. It has not shown up on Solana; we keep checking in case it went through, and you can retry in about a minute.";
    const { render } = harness([met(1)], { "meteora-dlmm:m1": [{ status: "failed", error, retryable: false, outcomeUnconfirmed: true, couldntSend: true }] });
    await render();
    await click("compound-all-start");
    await settle();
    expect(qa("compound-all-row")[0]!.textContent).toContain("Couldn't send");
    expect(container.textContent).not.toMatch(/Rejected in wallet/);
    expect(q("compound-all-failure")!.querySelector("p")!.textContent).toContain("isn't confirmed yet");
    expect(q("compound-all-retry")).toBeNull();
  });

  it("the completion summary counts a still-unconfirmed row as Unconfirmed, not Did not complete", async () => {
    const { render } = harness([met(1), met(2)], {
      "meteora-dlmm:m1": [{ status: "done", signature: "sig-m1" }],
      "meteora-dlmm:m2": [{ status: "failed", error: "This compound is still confirming.", retryable: false, outcomeUnconfirmed: true }],
    });
    await render();
    await click("compound-all-start");
    await settle();
    expect(qa("compound-all-row")[1]!.textContent).toContain("Unconfirmed");
    // Stop leaves the unconfirmed row in place (Skip would move it to Skipped).
    await act(async () => { container.querySelector<HTMLButtonElement>("[data-testid=compound-all-failure] button")!.click(); });
    await settle();
    const summary = q("compound-all-summary")!.textContent ?? "";
    expect(summary).toContain("Unconfirmed1");
    expect(summary).toContain("Did not complete0");
    expect(summary).toContain("Compounded1");
  });

  it("a cleanup confirm timeout is Unconfirmed, still confirming, and offers no Retry cleanup", async () => {
    const { render } = harness([ray(1)], {}, async () => ({
      status: "failed" as const, error: "The cleanup is still confirming. Check it in Activity before trying again.", outcomeUnconfirmed: true,
    }));
    await render();
    await click("compound-all-start");
    await settle();
    expect(q("compound-all-body")!.dataset.phase).toBe("paused-cleanup-failure");
    expect(q("compound-all-cleanup-row")!.textContent).toContain("Unconfirmed");
    expect(q("compound-all-cleanup-row")!.textContent).not.toContain("Failed");
    expect(q("compound-all-cleanup-offer")!.textContent).toContain("The cleanup is still confirming.");
    expect(q("compound-all-run-cleanup")).toBeNull();
    expect(q("compound-all-skip-cleanup")).not.toBeNull();
    expect(q("compound-all-cleanup-offer")!.querySelector("a")!.getAttribute("href")).toBe("/app/portfolio/recovery");
  });

  it("an on-chain cleanup failure stays Failed and still offers Retry cleanup", async () => {
    const { render } = harness([ray(1)], {}, async () => ({ status: "failed" as const, error: "The cleanup did not complete." }));
    await render();
    await click("compound-all-start");
    await settle();
    expect(q("compound-all-cleanup-row")!.textContent).toContain("Failed");
    expect(q("compound-all-cleanup-offer")!.textContent).toContain("The cleanup did not complete.");
    expect(q("compound-all-run-cleanup")!.textContent).toBe("Retry cleanup");
  });

  it("shows why the cleanup failed in the row, with its reason code, instead of only the generic panel line (LJ 11/28)", async () => {
    const reason = "The cleanup transaction expired before it landed on Solana, so nothing was closed. Your balance is still in the harvest account. Retry the cleanup.";
    const { render } = harness([ray(1)], {}, async () => ({ status: "failed" as const, error: reason, reason: "expired-unlanded" as const }));
    await render();
    await click("compound-all-start");
    await settle();
    const alert = q("compound-all-cleanup-row")!.querySelector("[role=alert]")!;
    expect(alert.textContent).toContain("still in the harvest account");
    expect(alert.textContent).toContain("Retry the cleanup");
    expect(alert.getAttribute("data-reason")).toBe("expired-unlanded");
    expect(q("compound-all-cleanup-reason")!.textContent).toBe("(code: expired-unlanded)");
    expect(q("compound-all-run-cleanup")!.textContent).toBe("Retry cleanup");
  });

  it("the final cleanup row runs after the Raydium rows, and the summary follows", async () => {
    const cleanup = vi.fn(async () => ({ status: "done" as const, signatures: ["c1"] }));
    const { render } = harness([ray(1), met(1)], {}, cleanup);
    await render();
    await click("compound-all-start");
    await settle();
    expect(cleanup).toHaveBeenCalledWith(["sig-r1"], expect.anything());
    expect(q("compound-all-cleanup-row")!.dataset.status).toBe("done");
    expect(q("compound-all-summary")!.textContent).toContain("All done.");
    expect(q("compound-all-recovery")).toBeNull();
    expect(q("compound-all-close")).not.toBeNull();
  });

  it("after Stop the cleanup row is still offered; skipping it points to the recovery page", async () => {
    const { render } = harness([ray(1), ray(2)], { "raydium-clmm:r2": [{ status: "failed", error: "Simulation failed.", retryable: true, notSigned: true }] });
    await render();
    await click("compound-all-start");
    await settle();
    expect(q("compound-all-body")!.dataset.phase).toBe("paused-failure");
    await act(async () => { container.querySelector<HTMLButtonElement>("[data-testid=compound-all-failure] button")!.click(); }); // Stop
    await settle();
    await settle();
    expect(q("compound-all-body")!.dataset.phase).toBe("cleanup-offered");
    expect(q("compound-all-cleanup-row")).not.toBeNull();
    expect(q("compound-all-cleanup-offer")!.querySelector("a")!.getAttribute("href")).toBe("/app/portfolio/recovery");
    await click("compound-all-skip-cleanup");
    await settle();
    expect(q("compound-all-summary")!.textContent).toContain("Stopped.");
    expect(q("compound-all-recovery")!.querySelector("a")!.getAttribute("href")).toBe("/app/portfolio/recovery");
  });

  it("a wallet-error check stays on that row as Checking Solana…; the next position starts and there is no Skip pause", async () => {
    let resolveCheck: (outcome: RowOutcome) => void = () => {};
    const release = new Promise<RowOutcome>((resolve) => { resolveCheck = resolve; });
    const { render } = harness([met(1), met(2)], { "meteora-dlmm:m1": [{ status: "check-pending", release }] });
    await render();
    await click("compound-all-start");
    const rows = qa("compound-all-row");
    expect(rows[0]!.getAttribute("data-status")).toBe("checking");
    expect(rows[0]!.textContent).toContain("Checking Solana…");
    expect(q("compound-all-failure")).toBeNull();
    expect(q("compound-all-progress")!.textContent).toContain("The next positions continue");
    // The second row is allowed to run (and may already have finished) while the first is still checking.
    expect(rows[1]!.getAttribute("data-status")).not.toBe("queued");
    resolveCheck({ status: "failed", error: "still checking", retryable: false, outcomeUnconfirmed: true, couldntSend: true });
    await settle();
    expect(qa("compound-all-row")[0]!.textContent).toContain("Couldn't send");
    expect(q("compound-all-failure")).toBeNull();
  });

  it("can't be dismissed mid-run", () => {
    const runner = createCompoundAllRunner([met(1)], { runRow: () => new Promise(() => {}), runCleanup: async () => ({ status: "done" }) });
    expect(compoundAllDismissible(runner.state)).toBe(true);
    void runner.start();
    expect(compoundAllDismissible(runner.state)).toBe(false);
    runner.cancel();
  });
});

describe("cleanupThroughHost (the selected position's cleanup batch)", () => {
  const receipts = [{ wallet: "w", positionMint: "p", sourceSignature: "s", compoundAccounts: [] as never }];
  it("re-reads the records, waits for the controller's admission, then starts its batch", async () => {
    let admitted = false;
    const host = { reloadSaved: vi.fn(), cleanupAdmission: vi.fn(() => admitted),
      startCleanupBatch: vi.fn(async (_r: unknown, onStage?: (s: "preparing" | "wallet" | "broadcasting" | "confirming") => void) => { onStage?.("wallet"); return { status: "done" as const, signatures: ["c"] }; }) };
    const stages: string[] = [];
    const run = cleanupThroughHost(host, { intervalMs: 1, waitMs: 1_000 })(receipts, (stage) => stages.push(stage));
    await new Promise((r) => setTimeout(r, 5));
    expect(host.startCleanupBatch).not.toHaveBeenCalled();
    admitted = true;
    expect(await run).toEqual({ status: "done", signatures: ["c"] });
    expect(host.reloadSaved).toHaveBeenCalledTimes(1);
    expect(stages).toEqual(["awaiting-wallet"]);
  });
  it("gives up (nothing prepared) when an earlier compound never settles, and maps a refusal to a failure", async () => {
    const host = { reloadSaved: () => {}, cleanupAdmission: () => false, startCleanupBatch: vi.fn() };
    expect(await cleanupThroughHost(host, { intervalMs: 1, waitMs: 5 })(receipts, () => {})).toEqual({ status: "failed", error: CLEANUP_WAITING });
    expect(host.startCleanupBatch).not.toHaveBeenCalled();
    const refusing = { reloadSaved: () => {}, cleanupAdmission: () => true, startCleanupBatch: async () => ({ status: "refused" as const, error: "busy" }) };
    expect(await cleanupThroughHost(refusing)(receipts, () => {})).toEqual({ status: "failed", error: "busy" });
  });
});

describe("compoundAllProgressText", () => {
  const rows: CompoundAllRowInput[] = [
    { key: "raydium-clmm:a" as CompoundAllRowInput["key"], dex: "raydium-clmm", flow: "native-harvest", positionId: "a" },
    { key: "raydium-clmm:b" as CompoundAllRowInput["key"], dex: "raydium-clmm", flow: "native-harvest", positionId: "b" },
    { key: "raydium-clmm:c" as CompoundAllRowInput["key"], dex: "raydium-clmm", flow: "native-harvest", positionId: "c" },
  ];
  const apply = (events: Parameters<typeof compoundAllReducer>[1][]) =>
    events.reduce(compoundAllReducer, compoundAllReducer(createCompoundAllState(rows), { type: "start" }));

  it("does not count unconfirmed or failed rows as done", () => {
    const state = apply([
      { type: "row/stage", key: rows[0]!.key, stage: "confirming", signature: "s1" },
      { type: "row/done", key: rows[0]!.key, signature: "s1" },
      { type: "row/stage", key: rows[1]!.key, stage: "confirming" },
      { type: "row/failed", key: rows[1]!.key, failure: "failed", error: "x", retryable: false, outcomeUnconfirmed: true, couldntSend: true, autoContinue: true },
    ]);
    expect(compoundAllProgressText(state)).toBe("1 of 3 done, 1 unconfirmed");
  });

  it("notes a confirming background row without calling it done", () => {
    const state = apply([
      { type: "row/stage", key: rows[0]!.key, stage: "awaiting-wallet" },
      { type: "row/sent", key: rows[0]!.key, signature: "s1" },
      { type: "row/stage", key: rows[1]!.key, stage: "awaiting-wallet" },
    ]);
    expect(compoundAllProgressText(state)).toContain("0 of 3 done");
    expect(compoundAllProgressText(state)).toContain("An earlier position is still being checked or confirmed on Solana");
    expect(compoundAllProgressText(state)).not.toContain("unconfirmed");
  });
});
