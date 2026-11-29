import { readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { LOCALES } from "../config";
import { chineseCopyViolations, englishCopyViolations } from "../lint/copy-rules";
import { CATALOGS, messagesFor, NAMESPACES, type Messages } from "./index";

type Tree = { [key: string]: string | Tree };

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([key, value]) =>
    typeof value === "string" ? [[`${prefix}${key}`, value] as [string, string]] : leaves(value, `${prefix}${key}.`));
}

/** ICU argument names (`{amount}`, `{count, plural, …}`) and rich-text tags (`<risks>…</risks>`). */
function placeholders(message: string): string[] {
  const args = [...message.matchAll(/\{\s*([A-Za-z_]\w*)/g)].map((match) => `{${match[1]}}`);
  const tags = [...message.matchAll(/<\/?([A-Za-z_]\w*)>/g)].map((match) => `<${match[1]}>`);
  return [...new Set([...args, ...tags])].sort();
}

const catalog = (locale: (typeof LOCALES)[number]) => CATALOGS[locale] as unknown as Record<string, Tree>;

describe("message catalogs", () => {
  it("has one JSON file per namespace for every locale, and every file is registered", () => {
    for (const locale of LOCALES) {
      const files = readdirSync(join(import.meta.dirname, locale)).filter((file) => file.endsWith(".json")).map((file) => file.slice(0, -5));
      expect(files.sort(), locale).toEqual([...NAMESPACES].sort());
    }
  });

  it.each(LOCALES.filter((locale) => locale !== "en"))("%s has exactly the English keys and the same placeholders", (locale) => {
    for (const namespace of NAMESPACES) {
      const english = new Map(leaves(catalog("en")[namespace]!));
      const localized = new Map(leaves(catalog(locale)[namespace]!));
      expect([...localized.keys()].sort(), `${locale}/${namespace} keys`).toEqual([...english.keys()].sort());
      for (const [key, message] of english) {
        expect(placeholders(localized.get(key) ?? ""), `${locale}/${namespace}.${key}`).toEqual(placeholders(message));
        expect(localized.get(key)?.trim(), `${locale}/${namespace}.${key} is empty`).toBeTruthy();
      }
    }
  });

  it("follows the copy rules (banned words, Simplified only, no locale-formatted numbers)", () => {
    for (const namespace of NAMESPACES) {
      for (const [key, message] of leaves(catalog("en")[namespace]!)) expect(englishCopyViolations(message), `en/${namespace}.${key}`).toEqual([]);
      const noDigits = namespace.startsWith("app-") || namespace === ("errors" as string);
      for (const [key, message] of leaves(catalog("zh-hans")[namespace]!)) {
        expect(chineseCopyViolations(message, { noDigits }), `zh-hans/${namespace}.${key}`).toEqual([]);
      }
    }
  });

  it("falls back to English per key, so a gap never shows a key name", () => {
    const partial = { en: CATALOGS.en, "zh-hans": { common: {} } } as unknown as Record<(typeof LOCALES)[number], Messages>;
    expect(messagesFor("zh-hans", ["common"], partial)).toEqual({ common: CATALOGS.en.common });
    expect(messagesFor("zh-hans", ["common"]).common.languageSwitch.label).toBe("语言");
    expect(messagesFor("en", ["common"])).toEqual({ common: CATALOGS.en.common });
  });
});
