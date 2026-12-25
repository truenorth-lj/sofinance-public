import { DEFAULT_LOCALE, type Locale } from "@/i18n/config";
import { localizedHref } from "@/i18n/links";
import { GUIDE_ROUTES, DOCS_ROUTES } from "@/lib/public-urls";
import type { HomepagePoolsSnapshot } from "@/lib/homepage-pools";
import { poolsCopy } from "@/lib/pools-copy";
import { publicPoolRows } from "@/lib/public-pools-table";

const PUBLIC_POOLS_SSR_ID = "public-pools-ssr";

/**
 * Server-rendered pool table for crawlers and no-JS clients. Hidden after hydrate so the interactive list stays the
 * UI; the markup stays in the HTML for curl and AEO.
 */
export function PublicPoolsTable({ snapshot, locale = DEFAULT_LOCALE }: { snapshot: HomepagePoolsSnapshot | null; locale?: Locale }) {
  const delayed = snapshot?.apr7dDelayed ?? {};
  const copy = poolsCopy(locale);
  const rows = publicPoolRows(snapshot, locale).map((row) => (
    delayed[row.key] && row.apr7d !== "—" ? { ...row, apr7d: `${row.apr7d} · ${copy.apr.delayed}` } : row
  ));
  const t = copy.table;
  return (
    <section
      id={PUBLIC_POOLS_SSR_ID}
      data-testid={PUBLIC_POOLS_SSR_ID}
      aria-labelledby="public-pools-heading"
      className="mx-auto max-w-[1280px] px-4 py-6 text-cream"
    >
      <h2 id="public-pools-heading" className="font-display text-2xl font-medium tracking-tight">
        {copy.heading}
      </h2>
      <p className="mt-3 max-w-3xl text-sm leading-relaxed text-cream/80">{copy.intro}</p>
      <p className="mt-2 text-sm">
        <a href={localizedHref(GUIDE_ROUTES.learn, locale)} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
          {copy.learn}
        </a>
        {" · "}
        <a href={localizedHref(DOCS_ROUTES.feeApr, locale)} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
          {copy.docsLink}
        </a>
      </p>
      {rows.length === 0 ? (
        <p className="mt-4 text-sm text-cream/80">
          {copy.unavailable}
        </p>
      ) : (
        <div className="mt-4 overflow-x-auto">
          <table className="w-full min-w-[48rem] border-collapse text-left text-sm">
            <thead>
              <tr className="border-b border-white/20">
                <th scope="col" className="py-2 pr-3 font-medium">{t.pool}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t.chain}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t.dex}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t.feeTier}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t.tvl}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t.volume24h}</th>
                <th scope="col" className="py-2 pr-3 font-medium">{t.apr}</th>
                <th scope="col" className="py-2 font-medium">{t.link}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row) => (
                <tr key={row.key} className="border-b border-white/10">
                  <td className="py-2 pr-3">{row.pairLabel}</td>
                  <td className="py-2 pr-3">{row.chain}</td>
                  <td className="py-2 pr-3">{row.dex}</td>
                  <td className="py-2 pr-3">{row.feeTier}</td>
                  <td className="py-2 pr-3">{row.tvl}</td>
                  <td className="py-2 pr-3">{row.volume24h}</td>
                  <td className="py-2 pr-3">{row.apr7d}</td>
                  <td className="py-2">
                    <a href={row.href} className="underline decoration-cream/40 underline-offset-2 hover:decoration-cream">
                      {t.openPool}
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
