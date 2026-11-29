"use client";

import Link from "next/link";
import { usePathnameWithoutLocale } from "@/i18n/navigation";
import type { ReactNode } from "react";
import { InkShell } from "@/components/ink";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { chromeMessages } from "@/i18n/chrome";
import { useLocale } from "@/i18n/locale-context";
import { docsNav, guidesNav } from "@/lib/docs-nav-zh-hans";
import { DOCS_ROUTES } from "@/lib/public-urls";
import { cn } from "@/lib/cn";

function isActive(pathname: string, href: string) {
  if (href === DOCS_ROUTES.gettingStarted) {
    return pathname === DOCS_ROUTES.gettingStarted || pathname === `${DOCS_ROUTES.gettingStarted}/`;
  }
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function DocsShell({ children }: { children: ReactNode }) {
  const pathname = usePathnameWithoutLocale() || DOCS_ROUTES.gettingStarted;
  const locale = useLocale();
  const t = chromeMessages(locale).docs;

  return (
    <InkShell>
      <SiteHeader />
      <main id="main">
      <div className="mt-3 grid gap-3 lg:grid-cols-12">
        <nav
          aria-label={t.nav}
          className="rounded-[28px] border border-white/12 bg-char p-4 sm:p-5 lg:col-span-3"
        >
          <p className="px-2 font-data text-[10px] uppercase tracking-[0.14em] text-smoke">{t.heading}</p>
          <ul className="mt-3 space-y-1">
            {docsNav(locale).map((page) => {
              const active = isActive(pathname, page.path);
              return (
                <li key={page.href}>
                  <Link
                    href={page.href}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "block rounded-2xl px-3 py-2.5 text-sm outline-none transition-colors",
                      active
                        ? "bg-cream text-ink"
                        : "text-cream/85 hover:bg-white/[0.06] hover:text-cream focus-visible:bg-white/[0.06]",
                    )}
                  >
                    {page.label}
                  </Link>
                </li>
              );
            })}
          </ul>
          <p className="mt-5 px-2 font-data text-[10px] uppercase tracking-[0.14em] text-smoke">{t.guides}</p>
          <ul className="mt-3 space-y-1">
            {guidesNav(locale).map((page) => (
              <li key={page.href}>
                <Link
                  href={page.href}
                  className="block rounded-2xl px-3 py-2 text-sm text-cream/75 outline-none transition-colors hover:bg-white/[0.06] hover:text-cream focus-visible:bg-white/[0.06]"
                >
                  {page.label}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <div className="min-w-0 lg:col-span-9">{children}</div>
      </div>
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}
