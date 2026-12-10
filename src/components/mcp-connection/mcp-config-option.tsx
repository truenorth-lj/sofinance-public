import type { ReactNode } from "react";
import { Check, Copy } from "lucide-react";

type McpConfigOptionProps = {
  title: string;
  /** The line under the title: when to pick this option. */
  hint: ReactNode;
  json: string;
  copied: boolean;
  onCopy: (text: string) => void;
};

/** One config block: title, Copy button, hint and the JSON to paste. */
export function McpConfigOption({ title, hint, json, copied, onCopy }: McpConfigOptionProps) {
  return (
    <div>
      <div className="flex items-center justify-between">
        <span className="text-xs font-medium uppercase tracking-wider text-smoke">
          {title}
        </span>
        <button
          onClick={() => onCopy(json)}
          className="flex items-center gap-1.5 text-xs font-semibold text-smoke transition-colors hover:text-cream/90"
        >
          {copied ? (
            <>
              <Check className="h-3.5 w-3.5" />
              Copied
            </>
          ) : (
            <>
              <Copy className="h-3.5 w-3.5" />
              Copy
            </>
          )}
        </button>
      </div>
      <p className="mt-1 text-xs text-smoke/70">
        {hint}
      </p>
      <pre className="mt-2 overflow-x-auto rounded-lg border border-white/10 bg-canvas p-3 text-[11px] leading-5">
        <code className="text-cream/80">{json}</code>
      </pre>
    </div>
  );
}
