import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteHeader } from "@/components/site-header";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { GUIDE_PAGES, LEARN_INDEX, type GuideKind, type GuidePage } from "@/lib/guides";
import { learnIndexJsonLd } from "@/lib/guides-json-ld";
import { ZH_HANS_GUIDES, ZH_HANS_LEARN_INDEX, zhHansGuidesOfKind } from "@/lib/guides-zh-hans";
import { serializeJsonLd } from "@/lib/json-ld";
import { pageMetadata } from "@/lib/seo";

export const dynamic = "force-static";

type Params = Promise<{ locale: string }>;

const GROUPS: { kind: GuideKind; title: string }[] = [
  { kind: "learn", title: "Beginner guides" },
  { kind: "use-case", title: "Use cases" },
  { kind: "pricing", title: "Pricing" },
];

type Group = { id: string; title: string; pages: readonly Pick<GuidePage, "path" | "title" | "metaDescription">[] };

/** The index in one language: copy, groups of guides (each linking to that language's page) and the JSON-LD inputs. */
function learnIndex(locale: Locale) {
  if (locale === "zh-hans") {
    const index = ZH_HANS_LEARN_INDEX;
    return {
      metaTitle: index.metaTitle,
      metaDescription: index.metaDescription,
      title: index.title,
      subline: index.subline,
      groups: [
        { id: "learn", title: index.learnGroup, pages: zhHansGuidesOfKind("learn") },
        { id: "use-case", title: index.useCaseGroup, pages: zhHansGuidesOfKind("use-case") },
      ] as Group[],
      englishGroup: { title: index.englishGroup, links: index.englishLinks },
      listed: ZH_HANS_GUIDES,
    };
  }
  return {
    metaTitle: LEARN_INDEX.metaTitle,
    metaDescription: LEARN_INDEX.metaDescription,
    title: "Same-stock LP, explained",
    subline: "Short guides that answer the common questions first: what a same-stock pool is, how to open a position, impermanent loss, pricing, and worked use cases.",
    groups: GROUPS.map((group) => ({ id: group.kind, title: group.title, pages: GUIDE_PAGES.filter((page) => page.kind === group.kind) })),
    englishGroup: null,
    listed: GUIDE_PAGES,
  };
}

async function localeOf(params: Params): Promise<Locale> {
  const { locale } = await params;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
}

export async function generateMetadata({ params }: { params: Params }) {
  const locale = await localeOf(params);
  const index = learnIndex(locale);
  return pageMetadata({ title: index.metaTitle, description: index.metaDescription, path: LEARN_INDEX.path, locale });
}

const card = "mt-3 rounded-[28px] border border-white/12 bg-char p-6 sm:p-8";
const heading = "text-lg font-semibold tracking-[-0.02em] text-cream";

export default async function LearnIndexPage({ params }: { params: Params }) {
  const locale = await localeOf(params);
  const index = learnIndex(locale);
  const jsonLd = learnIndexJsonLd({ locale, name: index.metaTitle, description: index.metaDescription, pages: index.listed });
  return (
    <>
      <script type="application/ld+json" dangerouslySetInnerHTML={{ __html: serializeJsonLd(jsonLd) }} />
      <InkShell>
      <SiteHeader />
      <main id="main">
        <PageHeader title={index.title} subline={index.subline} />
        {index.groups.map((group) => (
          <section key={group.id} aria-labelledby={`${group.id}-title`} className={card}>
            <h2 id={`${group.id}-title`} className={heading}>{group.title}</h2>
            <ul className="mt-4 divide-y divide-white/10">
              {group.pages.map((page) => (
                <li key={page.path} className="py-4 first:pt-0 last:pb-0">
                  <Link href={localizedHref(page.path, locale)} className="text-[15px] font-medium text-cream underline-offset-2 hover:underline">{page.title}</Link>
                  <p className="mt-1 text-sm leading-6 text-cream/75">{page.metaDescription}</p>
                </li>
              ))}
            </ul>
          </section>
        ))}
        {index.englishGroup ? (
          <section aria-labelledby="english-title" className={card}>
            <h2 id="english-title" className={heading}>{index.englishGroup.title}</h2>
            <ul className="mt-4 flex flex-wrap gap-x-6 gap-y-2 text-sm">
              {index.englishGroup.links.map((link) => (
                <li key={link.href}>
                  <Link href={link.href} className="text-lemon underline underline-offset-2 hover:text-[#fff27f]">{link.label}</Link>
                </li>
              ))}
            </ul>
          </section>
        ) : null}
      </main>
      <SiteFooter variant="marketing" locale={locale} />
      </InkShell>
    </>
  );
}
