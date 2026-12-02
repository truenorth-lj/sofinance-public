"use client";

import { Suspense, useEffect, useId, useRef, useState, type KeyboardEvent } from "react";
import { useSearchParams } from "next/navigation";
import { Check, ChevronDown, Globe } from "lucide-react";
import { LOCALE_HTML_LANG, LOCALE_LABEL, LOCALE_SHORT_LABEL, type Locale } from "@/i18n/config";
import { indexedLocalesFor, localesFor } from "@/i18n/coverage";
import { useLocale } from "@/i18n/locale-context";
import { usePathnameWithoutLocale } from "@/i18n/navigation";
import { localizedPath } from "@/i18n/routing";
import { cn } from "@/lib/cn";

/**
 * Header language switch: a pill showing the current language that opens a menu of every language this page exists
 * in (current one checked), each a plain link to the same page (and query) in that language. The URL is the only
 * state: no cookie, no storage, no detection; navigation is the `<a href>`, JS only opens and closes the menu.
 * Renders nothing while the page has no translation (`coverage.ts`).
 *
 * `list` is the Menu-panel form below 375px: the same links inline, no popup. No message catalog: each
 * option is the language's own name with `lang`, so this ships no i18n runtime. `hrefLang` is added only when
 * that locale is in the indexed hreflang set (`coverage.ts`). A served but noindex page, such as
 * `/zh-hans/pools/[slug]`, stays a plain link: `hrefLang` there would point crawlers at a noindex URL.
 */
export function LanguageSwitch({ className, list = false }: { className?: string; list?: boolean }) {
  const locales = usePageLocales();
  if (locales.length < 2) return null;
  const body = <PageOptions locales={locales} list={list} />;
  return list ? <LanguageList className={className}>{body}</LanguageList> : <LanguageMenu className={className}>{body}</LanguageMenu>;
}

/** Other languages this page exists in (empty while it has no translation). The header uses it to make room on mobile. */
export function useOtherLocales(): Locale[] {
  const locale = useLocale();
  return usePageLocales().filter((other) => other !== locale);
}

function usePageLocales(): Locale[] {
  return localesFor(usePathnameWithoutLocale());
}

const pill = "flex h-10 items-center justify-center rounded-full border text-[13px] font-medium outline-none transition-colors";
const idle = "border-white/25 text-cream/85 hover:border-white/70 focus-visible:border-lemon";
const active = "border-cream bg-cream text-ink";

function LanguageMenu({ className, children }: { className?: string; children: React.ReactNode }) {
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const menuId = useId();
  const items = () => [...(root.current?.querySelectorAll<HTMLAnchorElement>("[role=menuitemradio]") ?? [])];

  useEffect(() => {
    if (!open) return;
    (items().find((item) => item.getAttribute("aria-checked") === "true") ?? items()[0])?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener("pointerdown", outside);
    return () => document.removeEventListener("pointerdown", outside);
  }, [open]);

  const close = (focusTrigger: boolean) => { setOpen(false); if (focusTrigger) trigger.current?.focus(); };
  const onMenuKey = (event: KeyboardEvent) => {
    const list = items();
    const at = list.indexOf(document.activeElement as HTMLAnchorElement);
    const move = { ArrowDown: at + 1, ArrowUp: at - 1, Home: 0, End: list.length - 1 }[event.key];
    if (move !== undefined) { event.preventDefault(); list[(move + list.length) % list.length]?.focus(); }
    else if (event.key === "Escape") { event.preventDefault(); close(true); }
    else if (event.key === "Tab") setOpen(false);
  };
  const onTriggerKey = (event: KeyboardEvent) => {
    if (event.key === "ArrowDown" || event.key === "ArrowUp") { event.preventDefault(); setOpen(true); }
  };

  return (
    <div ref={root} data-testid="language-switch" className={cn("relative shrink-0", className)}>
      <button
        ref={trigger}
        type="button"
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={menuId}
        onClick={() => setOpen((was) => !was)}
        onKeyDown={onTriggerKey}
        data-testid="language-switch-trigger"
        className={cn(pill, "gap-0.5 px-2 sm:gap-1.5 sm:px-3", open ? active : idle)}
      >
        {/* Phones show the short name (EN / 中文): the row is logo, this, two wallet pills and Menu. */}
        <Globe className="h-3.5 w-3.5 max-sm:hidden" aria-hidden="true" />
        <span className="sm:hidden">{LOCALE_SHORT_LABEL[locale]}</span>
        <span className="max-sm:hidden">{LOCALE_LABEL[locale]}</span>
        <ChevronDown className={cn("h-3 w-3 transition-transform sm:h-3.5 sm:w-3.5", open && "rotate-180")} aria-hidden="true" />
      </button>
      <div
        id={menuId}
        role="menu"
        aria-label={LOCALE_LABEL[locale]}
        hidden={!open}
        onKeyDown={onMenuKey}
        className="absolute right-0 top-full z-50 mt-2 min-w-[10rem] rounded-[20px] border border-white/15 bg-char p-1.5 shadow-xl"
      >
        {children}
      </div>
    </div>
  );
}

function LanguageList({ className, children }: { className?: string; children: React.ReactNode }) {
  const locale = useLocale();
  return (
    <div data-testid="language-switch" role="group" aria-label={LOCALE_LABEL[locale]} className={cn("grid grid-cols-2 gap-2", className)}>
      {children}
    </div>
  );
}

/**
 * The query string is read client-side, so static pages stay static; the server HTML links without it. The links stay
 * mounted when it arrives (only their href changes), so a menu opened during hydration keeps its focus.
 */
function PageOptions({ locales, list }: { locales: Locale[]; list: boolean }) {
  const [search, setSearch] = useState("");
  return (
    <>
      <Suspense fallback={null}><QuerySync onSearch={setSearch} /></Suspense>
      <Options locales={locales} search={search} list={list} />
    </>
  );
}

function QuerySync({ onSearch }: { onSearch: (search: string) => void }) {
  const search = useSearchParams().toString();
  useEffect(() => onSearch(search ? `?${search}` : ""), [search, onSearch]);
  return null;
}

function Options({ locales, search, list }: { locales: Locale[]; search: string; list: boolean }) {
  const locale = useLocale();
  const path = usePathnameWithoutLocale();
  const indexed = indexedLocalesFor(path);
  const paired = indexed.length >= 2;
  return locales.map((option) => {
    const current = option === locale;
    const link = {
      href: localizedPath(`${path}${search}`, option),
      lang: LOCALE_HTML_LANG[option],
      ...(paired && indexed.includes(option) ? { hrefLang: LOCALE_HTML_LANG[option] } : {}),
    };
    const check = <Check className={cn("h-3.5 w-3.5 shrink-0", !current && "invisible")} aria-hidden="true" />;
    return !list ? (
      <a
        key={option}
        {...link}
        role="menuitemradio"
        aria-checked={current}
        tabIndex={-1}
        className="flex h-10 items-center gap-2 rounded-full px-3 text-[13px] font-medium text-cream/85 outline-none hover:bg-white/10 focus-visible:bg-white/10 focus-visible:text-cream"
      >
        {check}
        {LOCALE_LABEL[option]}
      </a>
    ) : (
      <a key={option} {...link} aria-current={current ? "true" : undefined} className={cn(pill, "gap-1.5 px-4", current ? active : idle)}>
        {current ? check : null}
        {LOCALE_LABEL[option]}
      </a>
    );
  });
}
