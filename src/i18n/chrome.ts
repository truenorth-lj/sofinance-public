import type { Locale } from "./config";
import enChrome from "./messages/en/chrome.json";
import zhHansChrome from "./messages/zh-hans/chrome.json";

/**
 * Header, footer and 404 strings: the one catalog that shared client chrome reads directly, without an i18n runtime.
 * Plain strings only (no ICU, no placeholders), so a lookup is enough, and English pages ship just these few hundred
 * bytes. Anything with arguments or rich text goes through `getT` (server) or `I18nProvider` (client) instead.
 * The same JSON files are registered in `messages/index.ts`, so catalog.test checks them like every other namespace.
 */
export type ChromeMessages = typeof enChrome;

export const CHROME: Readonly<Record<Locale, ChromeMessages>> = { en: enChrome, "zh-hans": zhHansChrome };

export function chromeMessages(locale: Locale): ChromeMessages {
  return CHROME[locale];
}
