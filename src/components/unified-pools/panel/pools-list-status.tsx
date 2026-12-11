import { LoaderCircle } from "lucide-react";
import type { usePoolsCopy } from "@/lib/use-pools-copy";

/** Source errors, the first-load spinner, the no-match note and the screen-reader count under the filter bar. */
export function PoolsListStatus({ t, errorList, loading, poolCount, shownCount }: {
  t: ReturnType<typeof usePoolsCopy>["toolbar"];
  errorList: string[];
  loading: boolean;
  poolCount: number;
  shownCount: number;
}) {
  return <>
    {errorList.length > 0 && <div role="alert" className="mt-4 space-y-1 rounded-2xl border border-white/20 bg-white/[0.04] p-3 text-sm text-cream/80">
      {errorList.map((message) => <p key={message}>{message}</p>)}
    </div>}
    {loading && !poolCount && <p role="status" className="mt-6 inline-flex items-center gap-2 text-sm text-smoke"><LoaderCircle className="h-4 w-4 animate-spin" />{t.loading}</p>}
    {!loading && poolCount > 0 && shownCount === 0 && <p className="mt-6 text-sm text-smoke">{t.noMatch}</p>}
    <p className="sr-only" role="status">{t.shown(shownCount)}</p>
  </>;
}
