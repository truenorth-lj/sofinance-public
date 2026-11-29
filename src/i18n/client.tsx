"use client";

import { NextIntlClientProvider, useTranslations } from "next-intl";
import type { Locale } from "./config";
import type { Messages } from "./messages";
import { TRANSLATOR_OPTIONS } from "./translator-options";

/**
 * Message context for client components. Mounted once by the root document with the namespaces its client UI needs.
 * Components use `useT` from here (and `useLocale` from ./locale-context), never next-intl directly (i18n-isolation.test.ts).
 */
export function I18nProvider({ locale, messages, children }: { locale: Locale; messages: Partial<Messages>; children: React.ReactNode }) {
  return (
    <NextIntlClientProvider locale={locale} messages={messages} {...TRANSLATOR_OPTIONS}>
      {children}
    </NextIntlClientProvider>
  );
}

export const useT = useTranslations;
