import { initSentryClient } from "@/lib/sentry/client";
import { initGrowthAnalytics } from "@/lib/analytics/client";
import { installChunkSkewReload } from "@/lib/chunk-skew-reload";

initSentryClient();

try {
  installChunkSkewReload();
} catch {
  // Deploy-skew recovery must never break the app.
}

try {
  void initGrowthAnalytics();
} catch {
  // Client analytics must never break the app.
}

export { onRouterTransitionStart } from "@/lib/sentry/client";
