import { notFound } from "next/navigation";

export const dynamic = "force-static";

/**
 * Target of the proxy's missing-route rewrite (`/<locale>/_flag-off-not-found`): a static page that is a 404, so the
 * 404 renders through `[locale]/not-found.tsx` in that locale's document instead of the English top-level not-found.
 */
export default function FlagOffNotFound(): never {
  notFound();
}
