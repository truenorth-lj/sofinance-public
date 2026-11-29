import type { Locale } from "./config";
import { COVERAGE, isCovered, type Coverage } from "./coverage";
import { localizedPath } from "./routing";

/**
 * Where an internal link should point from a `locale` page: the same page in `locale` when it is translated, else the
 * English page. A zh page never links to a `/zh-hans/*` URL that would 404.
 */
export function localizedHref(path: string, locale: Locale, coverage: Coverage = COVERAGE): string {
  const [pathname = "/"] = path.split(/[?#]/, 1);
  return isCovered(locale, pathname, coverage) ? localizedPath(path, locale) : path;
}
