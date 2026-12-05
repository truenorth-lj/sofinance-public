import type { Locale } from "../config";
import enChrome from "./en/chrome.json";
import enCommon from "./en/common.json";
import enGuides from "./en/guides.json";
import enMcp from "./en/mcp.json";
import zhHansChrome from "./zh-hans/chrome.json";
import zhHansCommon from "./zh-hans/common.json";
import zhHansGuides from "./zh-hans/guides.json";
import zhHansMcp from "./zh-hans/mcp.json";

/**
 * Message catalogs, one JSON file per product area (namespace) and locale: `messages/<locale>/<namespace>.json`.
 * English is the source of truth: `Messages` is typed from it, so a wrong key is a compile error, and a zh catalog
 * missing a key does not type-check. catalog.test.ts also checks key sets and ICU placeholders in CI.
 *
 * `chrome` is the header, footer and 404 copy (read directly by those components, see `../chrome.ts`); `common` holds
 * one fixture string; `guides` is the shared chrome of guide and blog articles (server only, via `getT`); `mcp` is
 * the public CoinGecko RWA MCP intro.
 */
const en = { chrome: enChrome, common: enCommon, guides: enGuides, mcp: enMcp };

export type Messages = typeof en;
export type Namespace = keyof Messages;

export const NAMESPACES = Object.keys(en) as Namespace[];

export const CATALOGS: Readonly<Record<Locale, Messages>> = {
  en,
  "zh-hans": { chrome: zhHansChrome, common: zhHansCommon, guides: zhHansGuides, mcp: zhHansMcp },
};

type Tree = { readonly [key: string]: string | Tree };

/** English with `locale`'s strings laid over it, so a key that is somehow missing renders English, not a key name. */
function withEnglishFallback(english: Tree, localized: Tree | undefined): Tree {
  return Object.fromEntries(Object.entries(english).map(([key, value]) => {
    const own = localized?.[key];
    if (typeof value === "string") return [key, typeof own === "string" ? own : value];
    return [key, withEnglishFallback(value, typeof own === "object" ? own : undefined)];
  }));
}

/**
 * The namespaces a route needs, in `locale`. Client providers pass only these, so a page does not ship every catalog.
 */
export function messagesFor<N extends Namespace>(locale: Locale, namespaces: readonly N[], catalogs = CATALOGS): Pick<Messages, N> {
  return Object.fromEntries(namespaces.map((namespace) => [
    namespace,
    withEnglishFallback(catalogs.en[namespace] as Tree, catalogs[locale][namespace] as Tree | undefined),
  ])) as Pick<Messages, N>;
}
