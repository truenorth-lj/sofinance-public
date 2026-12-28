import Link from "next/link";
import { SiteFooter } from "@/components/site-footer";
import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteHeader } from "@/components/site-header";
import { cn } from "@/lib/cn";
import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { DOCS_ROUTES, GUIDE_ROUTES } from "@/lib/public-urls";
import { poolsCopy, type PoolsCopy } from "@/lib/pools-copy";
import type { PublicPoolPageModel } from "@/lib/public-pool-pages";
import { appendPoolPreviewParams, EMPTY_POOL_PREVIEW, type PoolPreviewParams } from "@/lib/pool-preview-params";
import { openAction } from "@/lib/unified-pools/open-action";
import { PoolPagePlan } from "@/components/pool-page-plan";

function Fact({ term, value, testId }: { term: string; value: string; testId?: string }) {
  return (
    <div className="grid grid-cols-[8rem_1fr] gap-x-4 border-b border-white/10 py-3 sm:grid-cols-[10rem_1fr]">
      <dt className="text-sm text-cream/70">{term}</dt>
      <dd className="text-sm text-cream" data-testid={testId}>{value}</dd>
    </div>
  );
}

const pill =
  "inline-flex h-11 min-h-11 items-center justify-center rounded-full px-4 text-sm font-semibold outline-none focus-visible:shadow-[0_0_0_3px_var(--color-lilac)]";
const openPill = cn(pill, "bg-lemon text-ink transition-colors hover:bg-[#fff27f]");

function OpenPositionControl({ model, copy, preview }: { model: PublicPoolPageModel; copy: PoolsCopy; preview: PoolPreviewParams }) {
  const t = copy.open;
  const action = openAction(model.pool);
  const label = model.pairLabel;
  const reason = action.kind === "disabled" || action.kind === "unsupported" || action.kind === "none" ? t.reason(action.reason) : "";
  if (action.kind === "link") {
    return (
      <Link href={appendPoolPreviewParams(action.href, preview)} className={openPill} aria-label={t.openPositionIn(label)}>
        {t.openPosition}
      </Link>
    );
  }
  if (action.kind === "disabled") {
    return (
      <span className="inline-flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="open-disabled">
        <button type="button" disabled aria-disabled="true" title={reason}
          aria-label={`${t.openPositionIn(label)}: ${reason}`}
          className={cn(openPill, "cursor-not-allowed opacity-45 hover:bg-lemon")}>
          {t.openPosition}
        </button>
        <span className="text-xs text-cream/70">{reason}</span>
      </span>
    );
  }
  if (action.kind === "unsupported") {
    return (
      <span data-testid="open-unsupported" aria-disabled="true" title={reason}
        className="inline-flex h-11 cursor-not-allowed items-center gap-1.5 rounded-full border border-white/20 px-4 text-sm font-semibold text-cream/60">
        <span>{t.notSupported}</span>
        <span className="sr-only">: {reason}</span>
      </span>
    );
  }
  if (action.kind === "none") return <span className="text-xs text-cream/70">{reason}</span>;
  return null;
}

/** Server-rendered public pool page: facts from the cached snapshot, no per-request RPC. */
export function PublicPoolPage({ model, locale = DEFAULT_LOCALE, aprDelayed = false, preview = EMPTY_POOL_PREVIEW }: { model: PublicPoolPageModel; locale?: Locale; aprDelayed?: boolean; preview?: PoolPreviewParams }) {
  const copy = poolsCopy(locale);
  const d = copy.detail;
  const listHref = localizedHref(model.listHref, locale);
  const aprValue = aprDelayed && model.apr7d !== "—" ? `${model.apr7d} · ${copy.apr.delayed}` : model.apr7d;
  return (
    <InkShell>
      <SiteHeader />
      <main id="main" className="mt-3">
        <nav aria-label="Breadcrumb" className="mb-3 text-sm text-cream/70">
          <ol className="flex flex-wrap items-center gap-2">
            <li><Link href="/" className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">{d.home}</Link></li>
            <li aria-hidden="true">/</li>
            <li>
              <Link href={listHref} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
                {copy.listName}
              </Link>
            </li>
            <li aria-hidden="true">/</li>
            <li className="text-cream">{model.title}</li>
          </ol>
        </nav>
        <PageHeader title={model.title} subline={d.subline(model.chain, model.dex, model.feeTier)} />
        <div className="mt-4 flex flex-wrap items-center gap-3" data-testid="pool-page-actions">
          <PoolPagePlan model={model} preview={preview}>
            <OpenPositionControl model={model} copy={copy} preview={preview} />
          </PoolPagePlan>
        </div>
        <section aria-labelledby="pool-facts-heading" className="mt-3 rounded-[28px] border border-white/12 bg-char p-6 sm:p-8">
          <h2 id="pool-facts-heading" className="text-lg font-semibold tracking-[-0.02em] text-cream">{d.facts}</h2>
          <dl className="mt-4">
            <Fact term={d.pair} value={model.pairLabel} />
            {model.tokens && <Fact term={d.tokens} value={model.tokens} testId="pool-tokens" />}
            <Fact term={d.chain} value={model.chain} />
            <Fact term={d.dex} value={model.dex} />
            <Fact term={d.feeTier} value={model.feeTier} />
            <Fact term={d.tvl} value={model.tvl} />
            <Fact term={d.volume24h} value={model.volume24h} />
            <Fact term={d.apr} value={aprValue} />
            {model.scaledUiFair && <Fact term={d.multiplier} value={model.scaledUiFair} testId="scaled-ui-fair" />}
          </dl>
          <p className="mt-3 text-sm leading-6 text-cream/70" data-testid="apr-help">{model.aprHelp}</p>
          <p className="mt-6 text-sm">
            <Link href={listHref} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
              {d.allPools}
            </Link>
            {" · "}
            <Link href={localizedHref(GUIDE_ROUTES.learn, locale)} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
              {copy.learn}
            </Link>
            {" · "}
            <Link href={localizedHref(DOCS_ROUTES.feeApr, locale)} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
              {copy.docsLink}
            </Link>
          </p>
        </section>
      </main>
      <SiteFooter variant="marketing" locale={locale} />
    </InkShell>
  );
}
