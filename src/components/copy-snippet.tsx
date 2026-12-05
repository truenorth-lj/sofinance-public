"use client";

import { useState } from "react";

/** A labelled code block with a copy button. The code is shown in full so it can be selected without the button. */
export function CopySnippet({
  title,
  code,
  copyLabel,
  copiedLabel,
}: {
  title: string;
  code: string;
  copyLabel: string;
  copiedLabel: string;
}) {
  const [copied, setCopied] = useState(false);

  async function copy() {
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      setCopied(false);
    }
  }

  return (
    <div className="overflow-hidden rounded-2xl border border-white/10 bg-ink">
      <div className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-2">
        <p className="min-w-0 font-data text-[11px] uppercase tracking-[0.14em] text-smoke">{title}</p>
        <button
          type="button"
          onClick={() => void copy()}
          className="shrink-0 rounded-full border border-white/20 px-3 py-1 font-data text-[11px] uppercase tracking-[0.12em] text-cream transition-colors hover:border-cream"
        >
          <span aria-live="polite">{copied ? copiedLabel : copyLabel}</span>
        </button>
      </div>
      <pre className="overflow-x-auto p-4 font-data text-[12px] leading-6 text-cream/90"><code>{code}</code></pre>
    </div>
  );
}
