// Read-only desk actions. No signing, wallet access, or transaction building.

import { POOL_PREVIEW_PRESETS } from "./pool-presets.js";

const SLUG = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const PRESETS = new Set(POOL_PREVIEW_PRESETS);
const PRESET_LIST = POOL_PREVIEW_PRESETS.join(", ");
const MAX_PREVIEW_AMOUNT = 1_000_000;

function deskRoot() {
  return document.querySelector("#desk-result");
}

function showDesk(text, link) {
  const root = deskRoot();
  if (!root) return;
  root.replaceChildren();
  const body = document.createElement("p");
  body.textContent = text;
  root.append(body);
  if (link) {
    const anchor = document.createElement("a");
    anchor.href = link;
    anchor.textContent = link;
    root.append(anchor);
  }
  root.hidden = false;
}

/** Clamp a preview amount and write it as a plain decimal, with no exponent. */
export function previewAmountParam(amount) {
  if (typeof amount !== "number" || !Number.isFinite(amount) || amount <= 0) return null;
  const clamped = Math.min(amount, MAX_PREVIEW_AMOUNT);
  let text = clamped.toFixed(20);
  if (text.includes(".")) text = text.replace(/0+$/, "").replace(/\.$/, "");
  if (!text || text === "0" || /[eE]/.test(text)) return null;
  return text;
}

function poolHref(slug, amount, preset) {
  const url = new URL(`/pools/${slug}`, location.origin);
  if (amount !== undefined) url.searchParams.set("amount", amount);
  if (preset) url.searchParams.set("preset", preset);
  return `${url.pathname}${url.search}`;
}

async function listedPool(slug) {
  if (!SLUG.test(slug)) return { ok: false, reason: "Unknown pool slug. Use a slug from the listed pools." };
  const response = await fetch("/api/pools", { credentials: "omit" });
  if (!response.ok) return { ok: false, reason: "The listed pool feed is unavailable." };
  const feed = await response.json();
  const rows = Array.isArray(feed?.pools) ? feed.pools : [];
  const found = rows.some((row) => row && typeof row === "object" && row.pool_slug === slug);
  if (!found) return { ok: false, reason: `Unknown pool slug: ${slug}. Use a slug from the listed pools.` };
  return { ok: true };
}

class DeskActions {
  static registerActions(actions) {
    actions.register(DeskActions.deskState());
    actions.register(DeskActions.listedPools());
    actions.register(DeskActions.rangeComparison());
    actions.register(DeskActions.openPool());
  }

  static deskState() {
    return {
      name: "get_desk_state",
      description: "Read what this desk page can do. Call it before describing the page. The desk reads pool data and shows links. It cannot sign, open a wallet, or build a transaction.",
      effect: "read",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      execute: DeskActions.readDesk,
    };
  }

  static readDesk() {
    return {
      ok: true,
      page: "/agent",
      poolsPage: "/pools",
      listedPoolsApi: "/api/pools",
      canSign: false,
      canOpenWallet: false,
      canBuildTransaction: false,
      note: "Estimates are not predictions. Fees not guaranteed.",
    };
  }

  static listedPools() {
    return {
      name: "list_listed_pools",
      description: "Read the pools the public pools page lists, from /api/pools. Use this for the full listed set, including Robinhood Chain, Base, and Byreal. Returns slug, pair, chain, venue, and the pool page path. Fee figures are estimates, not predictions. Fees not guaranteed.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        properties: {
          chain: { type: "string", maxLength: 40, description: "Optional chain label to keep, such as Solana, Base, or Robinhood Chain." },
        },
      },
      execute: DeskActions.readListedPools,
    };
  }

  static async readListedPools(args) {
    const response = await fetch("/api/pools", { credentials: "omit" });
    if (!response.ok) return { ok: false, reason: "The listed pool feed is unavailable." };
    const feed = await response.json();
    const rows = Array.isArray(feed?.pools) ? feed.pools : [];
    const chain = typeof args?.chain === "string" ? args.chain.trim().toLowerCase() : "";
    const pools = rows.flatMap((row) => {
      if (!row || typeof row !== "object") return [];
      const slug = typeof row.pool_slug === "string" ? row.pool_slug : "";
      if (!SLUG.test(slug)) return [];
      const label = typeof row.chain === "string" ? row.chain : "";
      if (chain && label.toLowerCase() !== chain) return [];
      return [{
        slug,
        pair: typeof row.pair === "string" ? row.pair : "",
        chain: label,
        venue: typeof row.venue === "string" ? row.venue : "",
        path: `/pools/${slug}`,
      }];
    });
    return {
      ok: true,
      count: pools.length,
      updatedAt: typeof feed?.updated_at === "string" ? feed.updated_at : null,
      pools,
      note: "Estimates are not predictions. Fees not guaranteed.",
    };
  }

  static rangeComparison() {
    return {
      name: "show_range_comparison",
      description: "Show a range comparison on this page from figures a tool already returned. Pass a listed pool slug and the rows to display. Does not sign or open a wallet.",
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slug", "rows"],
        properties: {
          slug: { type: "string", minLength: 1, maxLength: 80, description: "Pool slug from website_list_listed_pools." },
          rows: {
            type: "array",
            minItems: 1,
            maxItems: 8,
            items: {
              type: "object",
              additionalProperties: false,
              required: ["label", "value"],
              properties: {
                label: { type: "string", minLength: 1, maxLength: 80 },
                value: { type: "string", minLength: 1, maxLength: 120 },
              },
            },
          },
        },
      },
      execute: DeskActions.showComparison,
    };
  }

  static async showComparison(args) {
    const listed = await listedPool(args.slug);
    if (!listed.ok) return listed;
    const lines = args.rows.map((row) => `${row.label}: ${row.value}`);
    const path = poolHref(args.slug);
    showDesk(`Range comparison for ${args.slug}. Estimates are not predictions. Fees not guaranteed. ${lines.join(" · ")}`, path);
    return { ok: true, slug: args.slug, path, rows: args.rows, note: "Estimates are not predictions. Fees not guaranteed." };
  }

  static openPool() {
    return {
      name: "open_pool_page",
      description: `Show a link to a listed pool page. Optional amount (plain decimal, at most 1000000) and preset (${PRESET_LIST}) are added to the link. The visitor follows the link and signs in their own wallet. This action does not sign or build a transaction.`,
      effect: "read",
      inputSchema: {
        type: "object",
        additionalProperties: false,
        required: ["slug"],
        properties: {
          slug: { type: "string", minLength: 1, maxLength: 80, description: "Pool slug from website_list_listed_pools." },
          amount: { type: "number", minimum: 0, maximum: 1000000, description: "Optional preview amount for the pool page. Values above 1000000 are clamped. The link uses a plain decimal." },
          preset: { type: "string", enum: [...POOL_PREVIEW_PRESETS], description: `Optional range preset: ${PRESET_LIST}.` },
        },
      },
      execute: DeskActions.showPoolLink,
    };
  }

  static async showPoolLink(args) {
    const listed = await listedPool(args.slug);
    if (!listed.ok) return listed;
    const preset = typeof args.preset === "string" ? args.preset.toLowerCase() : undefined;
    if (preset && !PRESETS.has(preset)) return { ok: false, reason: `Preset must be ${PRESET_LIST}.` };
    let amount;
    if (args.amount !== undefined) {
      amount = previewAmountParam(args.amount);
      if (!amount) return { ok: false, reason: "Amount must be greater than 0." };
    }
    const path = poolHref(args.slug, amount, preset);
    showDesk(`Pool page for ${args.slug}. Follow the link to review it. We do not sign or submit a transaction.`, path);
    return { ok: true, slug: args.slug, path, note: "The visitor follows this link. Fees not guaranteed." };
  }
}

export const registerActions = DeskActions.registerActions;
export { POOL_PREVIEW_PRESETS };
