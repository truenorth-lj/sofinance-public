"use client";

import { BaseDemoView } from "./base-demo-view";
import { useBaseDemo } from "./use-base-demo";

export function BaseDemoPage({ txBlocked = false }: { txBlocked?: boolean }) {
  const demo = useBaseDemo(txBlocked);
  return <BaseDemoView {...demo} />;
}
