import Link from "next/link";
import { ArrowUpRight } from "lucide-react";
import type { BlogCta } from "@/lib/blog";

/** Article-specific call to action from optional frontmatter `cta`. */
export function BlogArticleCta({ cta }: { cta: BlogCta }) {
  return (
    <aside
      data-testid="blog-article-cta"
      className="mt-3 rounded-[28px] border border-white/12 bg-char p-6 text-cream sm:p-8"
    >
      {cta.note ? <p className="max-w-xl text-sm leading-6 text-cream/75">{cta.note}</p> : null}
      <Link
        href={cta.href}
        className="group mt-5 inline-flex h-12 items-center justify-between gap-4 rounded-full bg-lemon pl-5 pr-1.5 text-sm font-semibold text-ink outline-none transition-transform hover:-translate-y-px focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]"
      >
        {cta.label}
        <span className="flex h-9 w-9 items-center justify-center rounded-full bg-ink text-lemon transition-transform group-hover:rotate-45">
          <ArrowUpRight className="h-4 w-4" aria-hidden="true" />
        </span>
      </Link>
    </aside>
  );
}
