import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { CompoundAllDialog } from "@/components/compound-all/compound-all-dialog";
import {
  COMPOUND_ALL_REVIEW_ROWS,
  COMPOUND_ALL_REVIEW_SKIP_PREF,
  COMPOUND_ALL_REVIEW_SOL_USD,
  compoundAllReviewLabelOf,
} from "@/components/compound-all/compound-all-review-fixture";
import { compoundAllReducer, createCompoundAllState, type CompoundAllEvent, type CompoundAllState } from "@/lib/compound-all/state";

// Keep in sync with DETACHED_CHECK_UNCONFIRMED (do not import that module here: it pulls the tx pipeline into the browser bundle).
const DETACHED_CHECK_UNCONFIRMED =
  "Your wallet returned an error, but this transaction may still be on Solana. We keep checking; this position will not be sent again.";
import { withSkipThreshold } from "@/lib/compound-all/skip-threshold";

const noop = () => {};
const actions = {
  select: noop, start: noop, retry: noop, skip: noop, continue: noop, cancel: noop,
  runCleanup: noop, skipCleanup: noop,
};

const nativeFetch = window.fetch.bind(window);
window.fetch = async (input, init) => {
  if (String(input).includes("/api/sol-usdc-price")) {
    return new Response(JSON.stringify({ rate: COMPOUND_ALL_REVIEW_SOL_USD, usdcUsd: 1 }), {
      headers: { "content-type": "application/json" },
    });
  }
  return nativeFetch(input as RequestInfo, init);
};

const scene = new URLSearchParams(window.location.search).get("scene") ?? "setup";

function apply(state: CompoundAllState, events: readonly CompoundAllEvent[]) {
  return events.reduce(compoundAllReducer, state);
}

function reviewState(): CompoundAllState {
  const base = createCompoundAllState(withSkipThreshold(COMPOUND_ALL_REVIEW_ROWS, COMPOUND_ALL_REVIEW_SKIP_PREF));
  const hood = base.rows[0]!.key;
  const intc = base.rows[1]!.key;
  if (scene === "checking") {
    return apply(base, [
      { type: "start" },
      { type: "row/stage", key: hood, stage: "awaiting-wallet" },
      { type: "row/detach-check", key: hood },
      { type: "row/stage", key: intc, stage: "awaiting-wallet" },
    ]);
  }
  if (scene === "confirming") {
    return apply(base, [
      { type: "start" },
      { type: "row/stage", key: hood, stage: "awaiting-wallet" },
      { type: "row/sent", key: hood, signature: "1111111111111111111111111111111111111111111111111111111111111111" },
      { type: "row/stage", key: intc, stage: "awaiting-wallet" },
    ]);
  }
  if (scene === "unconfirmed") {
    return apply(base, [
      { type: "start" },
      { type: "row/stage", key: hood, stage: "awaiting-wallet" },
      { type: "row/detach-check", key: hood },
      { type: "row/failed", key: hood, failure: "failed", error: DETACHED_CHECK_UNCONFIRMED,
        retryable: false, outcomeUnconfirmed: true, couldntSend: true, autoContinue: true },
      { type: "row/stage", key: intc, stage: "awaiting-wallet" },
    ]);
  }
  return base;
}

const state = reviewState();

function markReady() {
  const popup = document.querySelector("[data-testid=compound-all-popup]");
  const progress = document.querySelector("[data-testid=compound-all-progress]")?.textContent ?? "";
  const hood = document.querySelector('[data-testid=compound-all-row][data-key="raydium-clmm:hood"]');
  const intc = document.querySelector('[data-testid=compound-all-row][data-key="raydium-clmm:intc"]');
  const skip = document.querySelector("[data-testid=compound-all-skip]");
  const failure = document.querySelector("[data-testid=compound-all-failure]");
  let ready = false;
  if (scene === "confirming") {
    ready = Boolean(
      popup
      && progress.includes("0 of 3 done")
      && progress.includes("An earlier position is still being checked or confirmed on Solana")
      && hood?.getAttribute("data-status") === "confirming"
      && hood?.textContent?.includes("Confirming")
      && intc?.getAttribute("data-status") === "awaiting-wallet"
      && intc?.textContent?.includes("Approve in your wallet")
      && !skip
      && !failure,
    );
  } else if (scene === "checking") {
    ready = Boolean(
      popup
      && progress.includes("0 of 3 done")
      && progress.includes("An earlier position is still being checked or confirmed on Solana")
      && hood?.getAttribute("data-status") === "checking"
      && hood?.textContent?.includes("Checking Solana…")
      && intc?.getAttribute("data-status") === "awaiting-wallet"
      && intc?.textContent?.includes("Approve in your wallet")
      && !skip
      && !failure,
    );
  } else if (scene === "unconfirmed") {
    ready = Boolean(
      popup
      && progress.includes("0 of 3 done, 1 unconfirmed")
      && !progress.includes("An earlier position is still being checked or confirmed on Solana")
      && hood?.getAttribute("data-status") === "failed"
      && hood?.textContent?.includes("Couldn't send")
      && hood?.textContent?.includes("this position will not be sent again")
      && intc?.getAttribute("data-status") === "awaiting-wallet"
      && !skip
      && !failure,
    );
  } else {
    const approvals = document.querySelector("[data-testid=compound-all-approvals]");
    const costs = [...document.querySelectorAll("[data-testid=compound-all-row-costs]")];
    ready =
      Boolean(approvals?.textContent?.includes("4 wallet approvals")) &&
      Boolean(approvals?.textContent?.includes("3 compounds + 1 cleanup")) &&
      costs.length === 5 &&
      costs.every((el) => el.textContent?.includes("typically $0.0018"));
  }
  if (ready) {
    document.documentElement.dataset.reviewReady = "1";
    return;
  }
  requestAnimationFrame(markReady);
}

const root = document.getElementById("root");
if (!root) throw new Error("missing #root");
function reviewDexName(dex: string) {
  // Production display names (same as dexDescriptors.descriptorFor(dex)?.displayName).
  if (dex === "raydium-clmm") return "Raydium CLMM";
  if (dex === "meteora-dlmm") return "Meteora";
  return dex;
}

createRoot(root).render(createElement(CompoundAllDialog, {
  open: true,
  state,
  labelOf: compoundAllReviewLabelOf,
  dexName: reviewDexName,
  actions,
  onClose: noop,
  skipPref: COMPOUND_ALL_REVIEW_SKIP_PREF,
  onSkipPrefChange: noop,
}));
markReady();
