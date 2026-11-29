import { createElement } from "react";
import { createRoot } from "react-dom/client";
import { CompoundAllDialog } from "@/components/compound-all/compound-all-dialog";
import {
  COMPOUND_ALL_REVIEW_ROWS,
  COMPOUND_ALL_REVIEW_SKIP_PREF,
  COMPOUND_ALL_REVIEW_SOL_USD,
  compoundAllReviewLabelOf,
} from "@/components/compound-all/compound-all-review-fixture";
import { createCompoundAllState } from "@/lib/compound-all/state";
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

const state = createCompoundAllState(withSkipThreshold(COMPOUND_ALL_REVIEW_ROWS, COMPOUND_ALL_REVIEW_SKIP_PREF));

function markReady() {
  const approvals = document.querySelector("[data-testid=compound-all-approvals]");
  const costs = [...document.querySelectorAll("[data-testid=compound-all-row-costs]")];
  const ready =
    Boolean(approvals?.textContent?.includes("4 wallet approvals")) &&
    Boolean(approvals?.textContent?.includes("3 compounds + 1 cleanup")) &&
    costs.length === 5 &&
    costs.every((el) => el.textContent?.includes("typically $0.0018"));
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
