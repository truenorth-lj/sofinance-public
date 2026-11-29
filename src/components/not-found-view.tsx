import { InkShell } from "@/components/ink";
import { PageHeader } from "@/components/page-header";
import { SiteFooter } from "@/components/site-footer";
import { SiteHeader } from "@/components/site-header";

/** The 404 page body, used by `[locale]/not-found.tsx` (notFound() in a page) and `app/not-found.tsx` (unmatched URLs). */
export function NotFoundView() {
  return (
    <InkShell>
      <SiteHeader />
      <main id="main">
        <PageHeader title="This page does not exist." subline="Try the homepage, or open the pool list." />
      </main>
      <SiteFooter variant="marketing" />
    </InkShell>
  );
}
