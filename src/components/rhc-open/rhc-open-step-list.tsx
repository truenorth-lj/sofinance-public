import type { OpenStepId } from "@/lib/dex/evm-client";
import { useLocale } from "@/i18n/locale-context";
import { OPEN_COPY } from "@/lib/open-copy";
import { SIGNING_DISABLED_MESSAGE } from "@/lib/rhc-wallet/eip1193";
import { rhcOpenClient } from "./rhc-open-client";

const { openSteps, stepProgressLabel } = rhcOpenClient.steps;

/** Approve → sign → execute; only the current step's wallet button is enabled, and none while signing is disabled. */
export function StepList({ needsApproval, current, signingEnabled, onStep }: {
  needsApproval: boolean; current: OpenStepId | null; signingEnabled: boolean; onStep?: (id: OpenStepId) => void;
}) {
  const locale = useLocale();
  const copy = OPEN_COPY[locale].rhc;
  return <ol className="mt-3 space-y-2" aria-label={copy.stepsAria}>
    {openSteps(needsApproval).map(step => { const [label, detail] = copy.stepLabel(step.id, [step.label, step.detail]); return <li key={step.id} className="rounded-xl border border-white/12 p-3" data-step={step.id} aria-current={current === step.id ? "step" : undefined}>
      <p className="text-xs text-smoke">{locale === "en" ? stepProgressLabel(step) : copy.stepProgress(step.index, step.total)}</p>
      <p className="text-sm font-semibold text-cream">{label}</p>
      <p className="text-xs leading-5 text-cream/70">{detail}</p>
      <button type="button" disabled={!signingEnabled || current !== step.id} onClick={() => onStep?.(step.id)}
        className="mt-2 rounded-lg border border-white/25 px-3 py-1.5 text-xs font-semibold text-cream disabled:cursor-not-allowed disabled:opacity-40">
        {step.id === "sign" ? copy.signInWallet : copy.confirmInWallet}
      </button>
    </li>; })}
    {!signingEnabled ? <li className="text-xs text-amber-200/80" data-testid="signing-disabled">{OPEN_COPY[locale].reason(SIGNING_DISABLED_MESSAGE)}</li> : null}
  </ol>;
}
