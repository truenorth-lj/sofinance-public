"use client";

import { BaseDemoView } from "./base-demo-view";
import { useBaseDemo } from "./use-base-demo";

export function BaseDemoPage() {
  const demo = useBaseDemo();
  return <BaseDemoView {...demo} />;
}
