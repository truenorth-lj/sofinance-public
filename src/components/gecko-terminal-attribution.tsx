"use client";

import { chromeMessages } from "@/i18n/chrome";
import type { Locale } from "@/i18n/config";
import { useLocale } from "@/i18n/locale-context";
import { EXTERNAL_LINK_PROPS } from "@/lib/social-links";
import { GECKO_TERMINAL_ATTRIBUTION_URL, GECKO_TERMINAL_LOGO } from "@/lib/gecko-attribution";

/**
 * The one GeckoTerminal credit. Guide: "On-chain data provided by" beside the official lockup,
 * linking to geckoterminal.com. The lockup is not recolored or cropped.
 */
export function GeckoTerminalAttribution({
  locale,
  tone = "on-dark",
}: {
  /** Override the tree locale (the footer passes its own). */
  locale?: Locale;
  /** Which official lockup: white wordmark on dark surfaces, dark wordmark on cream. */
  tone?: "on-dark" | "on-light";
}) {
  const fromTree = useLocale();
  const active = locale ?? fromTree;
  const label = chromeMessages(active).attribution.onChainProvidedBy;
  const src = tone === "on-light" ? GECKO_TERMINAL_LOGO.onLight : GECKO_TERMINAL_LOGO.onDark;
  return (
    <a
      href={GECKO_TERMINAL_ATTRIBUTION_URL}
      {...EXTERNAL_LINK_PROPS}
      data-testid="gecko-terminal-attribution"
      className={`inline-flex max-w-full items-center gap-1.5 normal-case tracking-normal ${
        tone === "on-light" ? "text-ink/70 hover:text-ink" : "text-smoke hover:text-cream"
      }`}
    >
      <span className="text-[11px] leading-none">{label}</span>
      {/* Official lockup, served unmodified. next/image would run it through the optimizer. */}
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={src} alt="GeckoTerminal" width={1002} height={191} className="h-[18px] w-auto shrink-0" />
    </a>
  );
}
