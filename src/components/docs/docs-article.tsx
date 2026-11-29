import type { ReactNode } from "react";
import Link from "next/link";
import { PageHeader } from "@/components/page-header";
import { chromeMessages } from "@/i18n/chrome";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import type { DocsPage } from "@/lib/docs-nav";
import { docsNav, docsPageCopy } from "@/lib/docs-nav-zh-hans";

export function DocsArticle({
  page,
  locale = DEFAULT_LOCALE,
  children,
}: {
  page: DocsPage;
  locale?: Locale;
  children: ReactNode;
}) {
  const t = chromeMessages(locale).docs;
  const copy = docsPageCopy(page, locale);
  const nav = docsNav(locale);
  const index = nav.findIndex((entry) => entry.slug === page.slug);
  const prev = index > 0 ? nav[index - 1] : null;
  const next = index >= 0 && index < nav.length - 1 ? nav[index + 1] : null;

  return (
    <article>
      <PageHeader title={copy.title} subline={copy.description} />

      <div className="mt-3 space-y-3 rounded-[28px] border border-white/12 bg-char p-6 text-sm leading-7 text-cream/90 sm:p-8 [&_a]:text-lemon [&_a]:underline [&_a]:underline-offset-2 [&_a]:hover:text-[#fff27f] [&_h2]:mt-8 [&_h2]:text-lg [&_h2]:font-semibold [&_h2]:tracking-[-0.02em] [&_h2]:text-cream [&_h2:first-child]:mt-0 [&_ol]:mt-3 [&_ol]:list-decimal [&_ol]:space-y-2 [&_ol]:pl-5 [&_p+p]:mt-3 [&_ul]:mt-3 [&_ul]:list-disc [&_ul]:space-y-2 [&_ul]:pl-5">
        {children}
      </div>

      <nav
        aria-label={t.pagination}
        className="mt-3 flex flex-wrap items-stretch gap-3"
      >
        {prev ? (
          <Link
            href={prev.href}
            className="flex min-w-[12rem] flex-1 flex-col rounded-[28px] border border-white/12 bg-char px-5 py-4 outline-none transition-colors hover:border-white/30 focus-visible:border-lemon"
          >
            <span className="font-data text-[10px] uppercase tracking-[0.14em] text-smoke">{t.previous}</span>
            <span className="mt-2 text-sm font-medium text-cream">{prev.label}</span>
          </Link>
        ) : (
          <span className="flex-1" />
        )}
        {next ? (
          <Link
            href={next.href}
            className="flex min-w-[12rem] flex-1 flex-col items-end rounded-[28px] border border-white/12 bg-char px-5 py-4 text-right outline-none transition-colors hover:border-white/30 focus-visible:border-lemon"
          >
            <span className="font-data text-[10px] uppercase tracking-[0.14em] text-smoke">{t.next}</span>
            <span className="mt-2 text-sm font-medium text-cream">{next.label}</span>
          </Link>
        ) : null}
      </nav>
    </article>
  );
}
