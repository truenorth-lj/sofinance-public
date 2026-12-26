import Image from "next/image";
import Link from "next/link";
import { BlogMarkdown } from "@/components/blog/blog-markdown";
import { BlogAppCta } from "@/components/blog/blog-shell";
import { BlogArticleCta } from "@/components/blog/blog-article-cta";
import {
  BLOG_ORGANIZATION,
  type BlogArticle,
  blogTimeProps,
  formatBlogDate,
  getPublicPngSize,
} from "@/lib/blog";
import { BLOG_ROUTES } from "@/lib/public-urls";
import { PageHeader } from "@/components/page-header";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { getT } from "@/i18n/server";

/** One article. `article` is already in `locale` (English, or its translation); the chrome around it follows `locale`. */
export function BlogArticleView({ article, locale = DEFAULT_LOCALE }: { article: BlogArticle; locale?: Locale }) {
  const heroSize = getPublicPngSize(article.hero.src);
  const t = getT(locale, "guides");

  return (
    <>
      <article>
        <PageHeader
          eyebrow={
            <p className="flex flex-wrap items-center gap-x-3 gap-y-2 font-data text-[10px] uppercase tracking-[0.14em] text-smoke">
              <Link href={BLOG_ROUTES.home} className="hover:text-cream">
                {t("blogEyebrow")}
              </Link>
              <span aria-hidden="true">·</span>
              <time {...blogTimeProps(article.datePublished)}>{formatBlogDate(article.datePublished, locale)}</time>
              <span aria-hidden="true">·</span>
              <span>{BLOG_ORGANIZATION}</span>
            </p>
          }
          title={article.title}
          subline={article.description}
        />

        <figure className="mt-3 overflow-hidden rounded-[28px] bg-char">
          <Image
            src={article.hero.src}
            alt={article.hero.alt}
            width={heroSize.width}
            height={heroSize.height}
            priority
            sizes="(max-width: 1280px) 100vw, 1280px"
            className="h-auto w-full"
          />
          <figcaption className="px-5 py-3 text-center font-data text-[11px] uppercase tracking-[0.12em] text-smoke">
            {article.hero.alt}
          </figcaption>
        </figure>

        <div className="mt-3 w-full rounded-[28px] border border-white/12 bg-char p-6 text-sm leading-7 text-cream/90 sm:p-9 [&_a]:text-lemon [&_a]:underline [&_a]:underline-offset-2 [&_a]:hover:text-[#fff27f]">
          <BlogMarkdown body={article.body} />
        </div>
      </article>
      {article.cta ? <BlogArticleCta cta={article.cta} /> : null}
      <BlogAppCta locale={locale} />
    </>
  );
}
