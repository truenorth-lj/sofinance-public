import { LoaderCircle, CircleAlert, CheckCircle2 } from "lucide-react";
import type { SignPageStatus } from "@/lib/sign-page/sign-page-model";

/** The status icon and message at the top of the sign card. */
export function SignStatusLine({ status, message }: { status: SignPageStatus; message: string }) {
  return (
    <div className="flex items-start gap-3">
      {status === "loading" && <LoaderCircle className="mt-1 h-5 w-5 animate-spin text-smoke" />}
      {status === "expired" && <CircleAlert className="mt-1 h-5 w-5 text-lemon" />}
      {status === "error" && <CircleAlert className="mt-1 h-5 w-5 text-coral" />}
      {status === "success" && <CheckCircle2 className="mt-1 h-5 w-5 text-mint" />}
      {["wallet-mismatch", "ready", "signing", "checking", "submitting"].includes(status) && (
        <div className="mt-1 h-5 w-5 rounded-full border-2 border-white/40" />
      )}

      <div className="flex-1">
        <p className="text-sm leading-6 text-cream/80">{message}</p>
      </div>
    </div>
  );
}
