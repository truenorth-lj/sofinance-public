import Link from "next/link";
import { BlogAppCta } from "@/components/blog/blog-shell";
import { PageHeader } from "@/components/page-header";
import { DEFAULT_LOCALE, isLocale, type Locale } from "@/i18n/config";
import { localizedPath } from "@/i18n/routing";
import { getT } from "@/i18n/server";
import {
  articleCanonicalPath,
  BLOG_CONTENT_DIRS,
  blogIndexJsonLd,
  blogIndexMetadata,
  blogTimeProps,
  formatBlogDate,
  listBlogArticles,
  serializeJsonLd,
} from "@/lib/blog";

export const dynamic = "force-static";

type Params = Promise<{ locale: string }>;

const pageLocale = async (params: Params): Promise<Locale> => {
  const { locale } = await params;
  return isLocale(locale) ? locale : DEFAULT_LOCALE;
};

export async function generateMetadata({ params }: { params: Params }) {
  return blogIndexMetadata(await pageLocale(params));
}

/** English: every article. Another locale: only its translated articles (content/<locale>/blog). */
export default async function BlogIndexPage({ params }: { params: Params }) {
  const locale = await pageLocale(params);
  const t = getT(locale, "guides");
  const articles = listBlogArticles(BLOG_CONTENT_DIRS[locale]);

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(blogIndexJsonLd(articles, locale)) }}
      />
      <PageHeader title={t("blogIndexTitle")} subline={t("blogIndexSubline")} />

      <ul className="mt-3 grid gap-3">
        {articles.map((article) => {
          const href = localizedPath(articleCanonicalPath(article.slug), locale);
          return (
            <li key={article.slug}>
              <article className="rounded-[28px] border border-white/12 bg-char p-6 sm:p-8">
                <p className="font-data text-[10px] uppercase tracking-[0.14em] text-smoke">
                  <time {...blogTimeProps(article.datePublished)}>{formatBlogDate(article.datePublished, locale)}</time>
                </p>
                <h2 className="mt-3 max-w-3xl text-[clamp(1.35rem,2.4vw,1.85rem)] font-medium leading-[1.2] tracking-[-0.03em]">
                  <Link href={href} className="outline-none hover:text-lemon focus-visible:text-lemon">
                    {article.title}
                  </Link>
                </h2>
                <p className="mt-3 max-w-3xl text-sm leading-7 text-smoke">{article.description}</p>
                <p className="mt-5">
                  <Link href={href} className="text-sm font-semibold text-lemon underline-offset-2 hover:underline">
                    {t("readArticle")}
                  </Link>
                </p>
              </article>
            </li>
          );
        })}
      </ul>

      <BlogAppCta locale={locale} />
    </>
  );
}
