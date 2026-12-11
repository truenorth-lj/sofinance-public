import { formatAprPct, lineSegments, type AprRangeDays } from "@/lib/apr-series";
import {
  CHART_HEIGHT,
  CHART_PAD,
  CHART_WIDTH,
  axisLabelStep,
  formatAxisDate,
  hoverAt,
  xAt,
  yAt,
  type ChartHover,
  type ChartPoint,
  type RangedSeries,
} from "./apr-line-chart-model";

/** The plot: axes, gridlines with APR labels, date labels, one line (and dots) per series, and the hover rule. */
export function AprChartSvg({
  title,
  ranged,
  axis,
  range,
  yMax,
  hover,
  hoverPoint,
  onHover,
}: {
  title: string;
  ranged: RangedSeries[];
  axis: ChartPoint[];
  range: AprRangeDays;
  yMax: number;
  hover: ChartHover | null;
  hoverPoint: ChartPoint | null | undefined;
  onHover: (hover: ChartHover | null) => void;
}) {
  const { l: padL, r: padR, t: padT, b: padB } = CHART_PAD;
  const width = CHART_WIDTH;
  const height = CHART_HEIGHT;
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      className="h-auto w-full"
      role="img"
      aria-label={title}
      onMouseLeave={() => onHover(null)}
      onMouseMove={(event) => {
        const rect = event.currentTarget.getBoundingClientRect();
        const next = hoverAt(event, rect, axis.length);
        if (next) onHover(next);
      }}
    >
      <line x1={padL} y1={padT} x2={padL} y2={height - padB} stroke="#404040" strokeWidth="1" />
      <line
        x1={padL}
        y1={height - padB}
        x2={width - padR}
        y2={height - padB}
        stroke="#404040"
        strokeWidth="1"
      />
      {[0, 0.5, 1].map((frac) => {
        const value = yMax * frac;
        const y = yAt(value, yMax);
        return (
          <g key={frac}>
            <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#262626" strokeWidth="1" />
            <text x={padL - 6} y={y + 3} textAnchor="end" fill="#737373" fontSize="10">
              {formatAprPct(value)}
            </text>
          </g>
        );
      })}
      {axis.filter((_, index) => {
        const step = axisLabelStep(range);
        return index % step === 0 || index === axis.length - 1;
      }).map((point) => {
        const index = axis.findIndex((row) => row.time === point.time);
        return (
          <text
            key={point.time}
            x={xAt(index, axis.length)}
            y={height - 8}
            textAnchor="middle"
            fill="#737373"
            fontSize="10"
          >
            {formatAxisDate(point.time, range)}
          </text>
        );
      })}
      {ranged.map((item) => {
        const segments = lineSegments(item.values);
        return (
          <g key={item.id}>
            {segments.map((segment, segIndex) => {
              if (segment.length === 1) return null;
              const d = segment
                .map((point, index) => {
                  const x = xAt(axis.findIndex((row) => row.time === point.time), axis.length);
                  const y = yAt(point.value as number, yMax);
                  return `${index === 0 ? "M" : "L"}${x} ${y}`;
                })
                .join(" ");
              return (
                <path
                  key={`${item.id}-${segIndex}`}
                  d={d}
                  fill="none"
                  stroke={item.stroke}
                  strokeWidth="1.75"
                  strokeLinejoin="round"
                  strokeLinecap="round"
                />
              );
            })}
            {item.values.map((point, index) => {
              if (point.value === null) return null;
              if (!item.fillDots && !(hover && hover.index === index)) return null;
              return (
                <circle
                  key={`${item.id}-dot-${point.time}`}
                  cx={xAt(index, axis.length)}
                  cy={yAt(point.value, yMax)}
                  r={item.fillDots ? 2.5 : 3}
                  fill={item.stroke}
                />
              );
            })}
          </g>
        );
      })}
      {hover && hoverPoint && (
        <line
          x1={xAt(hover.index, axis.length)}
          y1={padT}
          x2={xAt(hover.index, axis.length)}
          y2={height - padB}
          stroke="#737373"
          strokeDasharray="3 3"
        />
      )}
    </svg>
  );
}
