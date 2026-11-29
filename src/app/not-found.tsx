import { NotFoundView } from "@/components/not-found-view";
import { SiteRootDocument } from "@/components/site-root-document";
import { DEFAULT_LOCALE, LOCALE_HTML_LANG } from "@/i18n/config";

/**
 * Unmatched URLs (no route, `dynamicParams = false` misses, the proxy's missing-route rewrites). The top-level layout
 * renders no `<html>`, so this page brings the shared document itself. No experimental `global-not-found` needed.
 */
export default function NotFound() {
  return (
    <SiteRootDocument lang={LOCALE_HTML_LANG[DEFAULT_LOCALE]}>
      <NotFoundView />
    </SiteRootDocument>
  );
}
