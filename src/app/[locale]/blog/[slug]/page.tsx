import { notFound } from "next/navigation";
import { BlogArticleView } from "@/components/blog/blog-article-view";
import { isLocale } from "@/i18n/config";
import {
  BLOG_CONTENT_DIRS,
  blogArticleJsonLd,
  blogArticleMetadata,
  getBlogArticle,
  listBlogArticles,
  serializeJsonLd,
} from "@/lib/blog";

export const dynamic = "force-static";
export const dynamicParams = false;

type Params = Promise<{ locale: string; slug: string }>;

/** English: every article. Another locale: only its translated articles (content/<locale>/blog). */
export function generateStaticParams({ params }: { params: { locale: string } }) {
  const dir = isLocale(params.locale) ? BLOG_CONTENT_DIRS[params.locale] : BLOG_CONTENT_DIRS.en;
  return listBlogArticles(dir).map((article) => ({ slug: article.slug }));
}

async function resolve(params: Params) {
  const { locale, slug } = await params;
  if (!isLocale(locale)) return null;
  const article = getBlogArticle(slug, locale);
  return article ? { locale, article } : null;
}

export async function generateMetadata({ params }: { params: Params }) {
  const found = await resolve(params);
  if (!found) return {};
  return blogArticleMetadata(found.article, found.locale);
}

export default async function BlogArticlePage({ params }: { params: Params }) {
  const found = await resolve(params);
  if (!found) notFound();
  const { locale, article } = found;

  return (
    <>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={{ __html: serializeJsonLd(blogArticleJsonLd(article, locale)) }}
      />
      <BlogArticleView article={article} locale={locale} />
    </>
  );
}
