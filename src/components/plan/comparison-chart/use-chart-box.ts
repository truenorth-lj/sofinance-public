import { useEffect, useRef, useState } from "react";
import type { ChartBox } from "../chart-layout";

/** The chart's pixel box: follows the container width (ResizeObserver), taller on narrow screens. */
export function useChartBox() {
  const ref = useRef<HTMLDivElement>(null);
  const [box, setBox] = useState<ChartBox>({ width: 720, height: 320, compact: false });

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const apply = (width: number) => {
      const w = Math.max(240, Math.round(width));
      const compact = w < 560;
      const h = Math.round(w * (compact ? 0.82 : 0.44));
      setBox((prev) => (prev.width === w && prev.height === h && prev.compact === compact ? prev : { width: w, height: h, compact }));
    };
    apply(el.clientWidth || 720);
    if (typeof ResizeObserver === "undefined") return;
    const ro = new ResizeObserver((entries) => apply(entries[0]!.contentRect.width));
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  return { ref, box };
}
