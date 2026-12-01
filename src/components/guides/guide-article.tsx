import Link from "next/link";
import type { ReactNode } from "react";
import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { getT } from "@/i18n/server";
import { formatContentDate } from "@/lib/content-date";
import { type GuideBlock, type GuideInlineLink, type GuidePage } from "@/lib/guides";
import { guideJsonLd } from "@/lib/guides-json-ld";
import { serializeJsonLd } from "@/lib/json-ld";
import { DOCS_ROUTES } from "@/lib/public-urls";

const card = "mt-3 rounded-[28px] border border-white/12 bg-char p-6 sm:p-8";

function Block({ block, locale }: { block: GuideBlock; locale: Locale }) {
  if (block.kind === "p") return <p className="mt-2 text-sm leading-7 text-cream/85">{block.link ? <Linked text={block.text} link={block.link} locale={locale} /> : block.text}</p>;
  const items = block.items.map((item) => <li key={item}>{item}</li>);
  return block.kind === "ol" ? (
    <ol className="mt-3 list-decimal space-y-2 pl-5 text-sm leading-7 text-cream/85">{items}</ol>
  ) : (
    <ul className="mt-3 list-disc space-y-2 pl-5 text-sm leading-7 text-cream/85">{items}</ul>
  );
}

/** The paragraph text with its first occurrence of `link.label` as a link to the page in `locale` (or English). */
function Linked({ text, link, locale }: { text: string; link: GuideInlineLink; locale: Locale }) {
  const at = text.indexOf(link.label);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <Link href={localizedHref(link.href, locale)} className="text-cream underline underline-offset-2">{link.label}</Link>
      {text.slice(at + link.label.length)}
    </>
  );
}

/**
 * Server-rendered guide page: title + subline, one card per question (h2 + answer), related links, risk line, JSON-LD.
 * `page` is already in `locale` (the English guide, or its translation); the surrounding labels come from the `guides`
 * catalog and related links resolve to the translated page when there is one.
 */
export function GuideArticle({ page, locale = DEFAULT_LOCALE, children }: { page: GuidePage; locale?: Locale; children?: ReactNode }) {
  const t = getT(locale, "guides");
  return (
    <InkShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(guideJsonLd(page, locale)) }} />
      <SiteHeader />
      <main id="main">
        <article>
          <PageHeader
            title={page.title}
            subline={
              <>
                <p>{page.intro}</p>
                <p className="mt-1 font-data text-[11px] uppercase tracking-[0.12em] text-smoke">{t("updated", { date: formatContentDate(page.updated, locale) })}</p>
              </>
            }
          />

          {page.qas.map((qa) => (
            <section key={qa.id} id={qa.id} aria-labelledby={`${qa.id}-title`} className={`${card} scroll-mt-6`}>
              <h2 id={`${qa.id}-title`} className="text-lg font-semibold tracking-[-0.02em] text-cream">
                {qa.question}
              </h2>
              {qa.blocks.map((block, index) => (
                <Block key={index} block={block} locale={locale} />
              ))}
            </section>
          ))}

          {children}

          <nav aria-label={t("relatedLabel")} className={card}>
            <p className="font-data text-[10px] uppercase tracking-[0.14em] text-smoke">{t("relatedHeading")}</p>
            <ul className="mt-3 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {page.related.map((link) => (
                <li key={link.href}>
                  <Link href={localizedHref(link.href, locale)} className="text-lemon underline underline-offset-2 hover:text-[#fff27f]">
                    {link.label}
                  </Link>
                </li>
              ))}
            </ul>
          </nav>

          <p className="mt-3 rounded-[28px] border border-white/12 bg-char px-6 py-5 text-sm leading-6 text-smoke sm:px-8">
            {t("riskLine")}{locale === DEFAULT_LOCALE ? " " : ""}
            {t.rich("readRisks", {
              risks: (chunks) => <Link href={DOCS_ROUTES.risks} className="text-cream underline underline-offset-2">{chunks}</Link>,
            })}
          </p>
        </article>
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}
