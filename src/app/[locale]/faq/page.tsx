import Link from "next/link";
import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_LOCALE, isLocale, LOCALE_HTML_LANG, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { localizedPath } from "@/i18n/routing";
import { FAQ_RISK_LINE, FAQ_SECTIONS, faqJsonLd, type FaqSection } from "@/lib/faq";
import { ZH_HANS_FAQ_PAGE, ZH_HANS_FAQ_SECTIONS } from "@/lib/faq-zh-hans";
import { serializeJsonLd } from "@/lib/json-ld";
import { CANONICAL_SITE_URL, DOCS_ROUTES, FAQ_ROUTE } from "@/lib/public-urls";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";

const EN_PAGE = {
  metaTitle: "FAQ: LP fees, xStocks and tokenized stocks",
  metaDescription:
    "Plain answers on how liquidity providers collect trading fees, what xStocks, Backpack and Robinhood stock tokens are, how to buy stocks onchain, and where SoFinance fits.",
  title: "Questions about same-stock LP",
  sublineBefore: "How liquidity providers collect trading fees, what tokenized stocks are, and where SoFinance fits. For step-by-step guides, see the ",
  docsLink: "docs",
  sublineAfter: ".",
  riskLine: FAQ_RISK_LINE,
  readRisksBefore: " Read the ",
  risksLink: "risks",
  readRisksAfter: " before you open a position.",
} as const;

type FaqCopy = { page: { readonly [K in keyof typeof EN_PAGE]: string }; sections: readonly FaqSection[] };

const COPY: Readonly<Record<Locale, FaqCopy>> = {
  en: { page: EN_PAGE, sections: FAQ_SECTIONS },
  "zh-hans": { page: ZH_HANS_FAQ_PAGE, sections: ZH_HANS_FAQ_SECTIONS },
};

type Params = Promise<{ locale: string }>;

const pageLocale = async (params: Params): Promise<Locale> => {
  const { locale } = await params;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
};

export async function generateMetadata({ params }: { params: Params }) {
  const locale = await pageLocale(params);
  const { page } = COPY[locale];
  return pageMetadata({ title: page.metaTitle, description: page.metaDescription, path: FAQ_ROUTE, locale });
}

export default async function FaqPage({ params }: { params: Params }) {
  const locale = await pageLocale(params);
  const { page, sections } = COPY[locale];
  const items = sections.flatMap((section) => section.items);
  const jsonLd = faqJsonLd(
    `${CANONICAL_SITE_URL}${localizedPath(FAQ_ROUTE, locale)}`,
    items,
    locale === DEFAULT_LOCALE ? undefined : LOCALE_HTML_LANG[locale],
  );

  return (
    <InkShell>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <SiteHeader />
      <main id="main">
        <PageHeader
          title={page.title}
          subline={
            <>
              {page.sublineBefore}<Link href={localizedHref(DOCS_ROUTES.gettingStarted, locale)} className="text-lemon underline underline-offset-2">{page.docsLink}</Link>{page.sublineAfter}
            </>
          }
        />

        {sections.map((section) => (
          <section
            key={section.id}
            id={section.id}
            aria-labelledby={`${section.id}-title`}
            className="mt-3 scroll-mt-6 rounded-[28px] border border-white/12 bg-char p-6 sm:p-8"
          >
            <h2 id={`${section.id}-title`} className="text-lg font-semibold tracking-[-0.02em] text-cream">
              {section.title}
            </h2>
            <div className="mt-4 divide-y divide-white/10">
              {section.items.map((item) => (
                <div key={item.question} className="py-5 first:pt-0 last:pb-0">
                  <h3 className="text-[15px] font-medium text-cream">{item.question}</h3>
                  <p className="mt-2 text-sm leading-7 text-cream/85">{item.answer}</p>
                </div>
              ))}
            </div>
          </section>
        ))}

        <p className="mt-3 rounded-[28px] border border-white/12 bg-char px-6 py-5 text-sm leading-6 text-smoke sm:px-8">
          {page.riskLine}{page.readRisksBefore}<Link href={localizedHref(DOCS_ROUTES.risks, locale)} className="text-cream underline underline-offset-2">{page.risksLink}</Link>{page.readRisksAfter}
        </p>
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}
