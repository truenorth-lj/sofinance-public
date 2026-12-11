import type { ChartBox, layoutChart } from "../chart-layout";
import { CORAL, INK } from "./comparison-chart-model";

/** The plot: axes, ticks, the hold line, the range band, the SoFinance line, break-even and end dots, and labels. */
export function ComparisonChartSvg({ box, chart, days, ariaLabel, axisLabel }: {
  box: ChartBox;
  chart: ReturnType<typeof layoutChart>;
  days: number;
  ariaLabel: string;
  axisLabel: (value: number) => string;
}) {
  return (
    <svg
      viewBox={`0 0 ${box.width} ${box.height}`}
      width={box.width}
      height={box.height}
      className="h-auto max-w-full"
      role="img"
      aria-label={ariaLabel}
    >
      <line x1={chart.pad.l} y1={chart.pad.t} x2={chart.pad.l} y2={box.height - chart.pad.b} stroke={INK} strokeOpacity="0.28" />
      <line x1={chart.pad.l} y1={box.height - chart.pad.b} x2={box.width - chart.pad.r} y2={box.height - chart.pad.b} stroke={INK} strokeOpacity="0.28" />
      {chart.yTicks.map((value) => (
        <g key={value}>
          <line
            x1={chart.pad.l}
            y1={chart.yAt(value)}
            x2={box.width - chart.pad.r}
            y2={chart.yAt(value)}
            stroke={INK}
            strokeOpacity="0.08"
          />
          <text
            x={chart.pad.l - 8}
            y={chart.yAt(value) + 4}
            textAnchor="end"
            fill="#6b6760"
            fontSize={chart.font}
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            {axisLabel(value)}
          </text>
        </g>
      ))}
      {chart.xTicks.map((day) => (
        <text
          key={day}
          // The last tick ("365d") ends at the plot edge so the narrow right padding cannot clip it.
          x={day === days ? box.width - 2 : chart.xAt(day)}
          y={box.height - 8}
          textAnchor={day === days ? "end" : "middle"}
          fill="#6b6760"
          fontSize={chart.font}
          fontFamily="ui-monospace, SFMono-Regular, monospace"
        >
          {day === days ? `${day}d` : String(day)}
        </text>
      ))}
      <line
        x1={chart.pad.l}
        y1={chart.holdY}
        x2={box.width - chart.pad.r}
        y2={chart.holdY}
        stroke="#6b6760"
        strokeWidth="1.75"
        strokeDasharray="5 4"
      />
      {chart.bandPath ? <path d={chart.bandPath} fill={INK} fillOpacity="0.09" stroke="none" /> : null}
      <path d={chart.sofinancePath} fill="none" stroke={INK} strokeWidth="2.25" strokeLinejoin="round" strokeLinecap="round" />
      {chart.breakEven !== null && chart.breakEven > 0 && chart.breakEven < days ? (
        <circle cx={chart.xAt(chart.breakEven)} cy={chart.yAt(0)} r="4" fill={CORAL} stroke={INK} strokeWidth="1.25" />
      ) : null}
      <circle cx={chart.xAt(days)} cy={chart.yAt(chart.end)} r="4.5" fill="#84e9c5" stroke={INK} strokeWidth="1.5" />
      {chart.labels.map((label) => (
        <g key={label.id}>
          {label.leader ? (
            <line
              x1={label.ax}
              y1={label.ay}
              x2={label.x + 2}
              y2={label.y + label.h / 2}
              stroke={INK}
              strokeOpacity="0.35"
              strokeWidth="1"
            />
          ) : null}
          <text
            x={label.x}
            y={label.y + label.h - 3}
            fill={INK}
            fontSize={chart.font}
            fontFamily="ui-monospace, SFMono-Regular, monospace"
          >
            {label.text}
          </text>
        </g>
      ))}
    </svg>
  );
}
