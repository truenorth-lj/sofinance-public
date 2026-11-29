"use client";

import { Suspense } from "react";
import { useSearchParams } from "next/navigation";
import { LOCALE_HTML_LANG, LOCALE_LABEL, LOCALE_SHORT_LABEL, type Locale } from "@/i18n/config";
import { localesFor } from "@/i18n/coverage";
import { useLocale } from "@/i18n/locale-context";
import { usePathnameWithoutLocale } from "@/i18n/navigation";
import { localizedPath } from "@/i18n/routing";
import { cn } from "@/lib/cn";

/**
 * Header language switch: one link per other language this page exists in, to the same page (and query) in that
 * language. The URL is the only state: no cookie, no storage, no detection. Renders nothing at all while the page has
 * no translation (`coverage.ts`), so English pages are unchanged until their zh pair ships.
 *
 * A plain `<a>`: switching locale changes the root layout, which is a full document load either way. No message
 * catalog: each link is the target language's own name with `lang`/`hrefLang`, so this ships no i18n runtime.
 */
export function LanguageSwitch({ className }: { className?: string }) {
  const path = usePathnameWithoutLocale();
  const others = useOtherLocales();
  return others.length ? <LanguageNav className={className} others={others} path={path} /> : null;
}

/** Other languages this page exists in (empty while it has no translation). The header uses it to make room on mobile. */
export function useOtherLocales(): Locale[] {
  const locale = useLocale();
  const path = usePathnameWithoutLocale();
  return localesFor(path).filter((other) => other !== locale);
}

function LanguageNav({ className, others, path }: { className?: string; others: Locale[]; path: string }) {
  const links = (search: string) => <LanguageLinks others={others} path={path} search={search} />;
  return (
    <div data-testid="language-switch" className={cn("flex shrink-0 items-center gap-1.5", className)}>
      {/* The query string is read client-side, so static pages stay static; the server HTML links without it. */}
      <Suspense fallback={links("")}>
        <WithQuery render={links} />
      </Suspense>
    </div>
  );
}

function WithQuery({ render }: { render: (search: string) => React.ReactNode }) {
  const search = useSearchParams().toString();
  return render(search ? `?${search}` : "");
}

function LanguageLinks({ others, path, search }: { others: Locale[]; path: string; search: string }) {
  return others.map((other) => (
    <a
      key={other}
      href={localizedPath(`${path}${search}`, other)}
      lang={LOCALE_HTML_LANG[other]}
      hrefLang={LOCALE_HTML_LANG[other]}
      aria-label={LOCALE_LABEL[other]}
      className="flex h-10 items-center justify-center rounded-full border border-white/25 px-2.5 text-[13px] sm:px-3 font-medium text-cream/85 outline-none transition-colors hover:border-white/70 focus-visible:border-lemon"
    >
      <span className="sm:hidden">{LOCALE_SHORT_LABEL[other]}</span>
      <span className="hidden sm:inline">{LOCALE_LABEL[other]}</span>
    </a>
  ));
}
