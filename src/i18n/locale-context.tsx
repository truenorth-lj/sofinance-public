"use client";

import { createContext, useContext } from "react";
import { DEFAULT_LOCALE, type Locale } from "./config";

const LocaleContext = createContext<Locale>(DEFAULT_LOCALE);

/**
 * The locale of the tree being rendered (the `[locale]` param), set once by the root document. Not the browser URL:
 * an untranslated `/zh-hans/*` URL renders the English 404, and server and client must agree on what was rendered.
 * A plain context (no i18n runtime), so it costs nothing on marketing pages.
 */
export function LocaleProvider({ locale, children }: { locale: Locale; children: React.ReactNode }) {
  return <LocaleContext value={locale}>{children}</LocaleContext>;
}

export function useLocale(): Locale {
  return useContext(LocaleContext);
}
