import { useEffect, useRef, type ReactNode } from "react";
import uPlot from "uplot";
import "uplot/dist/uPlot.min.css";
import type { Theme } from "../prefs";
import { Card } from "./cards";
import { fmtMmSs } from "./derive";

interface Line {
  x: number[];
  y: (number | null)[];
}

function cssVar(name: string) {
  return getComputedStyle(document.documentElement).getPropertyValue(name).trim() || "#888";
}

function rgba(hex: string, a: number) {
  const h = hex.replace("#", "");
  const n = parseInt(h.length === 3 ? h.split("").map((c) => c + c).join("") : h, 16);
  return `rgba(${(n >> 16) & 255},${(n >> 8) & 255},${n & 255},${a})`;
}

/**
 * Live series (solid, area-filled, current point marked) + optional OpenRocket prediction (dashed).
 * Live and predicted have different x values; uPlot.join merges them on one axis.
 * Null values are drawn as gaps, never as zero.
 */
export function FlightChart({
  title,
  icon,
  axisLabel,
  headline,
  live,
  predicted,
  colorVar,
  theme,
  version,
  refLine = null,
  yRange,
  showLegend = true,
}: {
  title: string;
  icon: ReactNode;
  axisLabel: string;
  headline: string;
  live: Line;
  predicted: Line | null;
  colorVar: string;
  theme: Theme;
  version: number;
  /** dashed horizontal reference, e.g. the target apogee */
  refLine?: { y: number; label: string } | null;
  /** fixed y-axis range (otherwise auto) */
  yRange?: [number, number];
  showLegend?: boolean;
}) {
  const host = useRef<HTMLDivElement>(null);
  const plot = useRef<uPlot | null>(null);
  // read by the draw hook, so changing it (e.g. units) doesn't rebuild the chart
  const ref = useRef(refLine);
  ref.current = refLine;
  const hasPred = !!predicted && predicted.x.length > 0;

  useEffect(() => {
    const el = host.current!;
    const color = cssVar(colorVar);
    const axis = cssVar("--chart-axis");
    const grid = cssVar("--chart-grid");
    const predColor = cssVar("--pred");
    const opts: uPlot.Options = {
      width: el.clientWidth,
      height: Math.max(140, el.clientHeight),
      legend: { show: false },
      cursor: { show: false },
      scales: {
        x: { time: false },
        y: yRange
          ? { range: yRange }
          : {
              // keep the reference line in view
              range: (_u, min, max) => {
                const r = ref.current?.y;
                const lo = r != null ? Math.min(min, r) : min;
                const hi = r != null ? Math.max(max, r * 1.08) : max;
                return uPlot.rangeNum(lo, hi, 0.1, true);
              },
            },
      },
      axes: [
        { stroke: axis, grid: { stroke: grid }, ticks: { stroke: grid }, values: (_u, vals) => vals.map((v) => fmtMmSs(v)), label: "Flight time", labelSize: 20, size: 40, font: "12px Inter, system-ui", labelFont: "12px Inter, system-ui" },
        { stroke: axis, grid: { stroke: grid }, ticks: { stroke: grid }, label: axisLabel, labelSize: 20, size: 64, font: "12px Inter, system-ui", labelFont: "12px Inter, system-ui" },
      ],
      series: [
        {},
        {
          label: "Live",
          stroke: color,
          width: 2.4,
          fill: (u: uPlot) => {
            const g = u.ctx.createLinearGradient(0, u.bbox.top, 0, u.bbox.top + u.bbox.height);
            g.addColorStop(0, rgba(color, 0.35));
            g.addColorStop(1, rgba(color, 0.02));
            return g;
          },
          spanGaps: false,
        },
        ...(hasPred ? [{ label: "Predicted", stroke: predColor, width: 1.6, dash: [7, 6], spanGaps: true }] : []),
      ],
      hooks: {
        draw: [
          (u: uPlot) => {
            const r = ref.current;
            if (!r) return;
            const y = u.valToPos(r.y, "y", true);
            const ctx = u.ctx;
            ctx.save();
            ctx.setLineDash([4 * devicePixelRatio, 4 * devicePixelRatio]);
            ctx.lineWidth = 1.5 * devicePixelRatio;
            ctx.strokeStyle = cssVar("--c-target");
            ctx.beginPath();
            ctx.moveTo(u.bbox.left, y);
            ctx.lineTo(u.bbox.left + u.bbox.width, y);
            ctx.stroke();
            ctx.setLineDash([]);
            ctx.fillStyle = cssVar("--c-target");
            ctx.font = `600 ${11 * devicePixelRatio}px Inter, system-ui`;
            ctx.textAlign = "right";
            ctx.fillText(r.label, u.bbox.left + u.bbox.width - 6 * devicePixelRatio, y - 6 * devicePixelRatio);
            ctx.restore();
          },
          (u: uPlot) => {
            const ys = u.data[1];
            let i = ys.length - 1;
            while (i >= 0 && (ys[i] === null || ys[i] === undefined)) i--;
            if (i < 0) return;
            const cx = u.valToPos(u.data[0][i], "x", true);
            const cy = u.valToPos(ys[i] as number, "y", true);
            const ctx = u.ctx;
            ctx.save();
            ctx.beginPath();
            ctx.arc(cx, cy, 5 * devicePixelRatio, 0, Math.PI * 2);
            ctx.fillStyle = cssVar("--card");
            ctx.fill();
            ctx.lineWidth = 2.5 * devicePixelRatio;
            ctx.strokeStyle = color;
            ctx.stroke();
            ctx.restore();
          },
        ],
      },
    };
    plot.current = new uPlot(opts, [[]], el);
    const ro = new ResizeObserver(() => plot.current?.setSize({ width: el.clientWidth, height: Math.max(140, el.clientHeight) }));
    ro.observe(el);
    return () => {
      ro.disconnect();
      plot.current?.destroy();
      plot.current = null;
    };
  }, [theme, hasPred, colorVar, axisLabel, yRange?.[0], yRange?.[1]]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!plot.current) return;
    const tables: uPlot.AlignedData[] = [[live.x, live.y as number[]]];
    if (hasPred && predicted) tables.push([predicted.x, predicted.y as number[]]);
    plot.current.setData((tables.length === 1 ? tables[0] : uPlot.join(tables)) as uPlot.AlignedData);
  }, [version, theme, hasPred, live, predicted]);

  return (
    <Card
      title={title}
      icon={icon}
      className="chart-card"
      right={
        <div className="chart-right">
          {showLegend && (
            <span className="legend">
            <span className="lg" style={{ borderColor: `var(${colorVar})` }} />
            Live
            {hasPred && (
              <>
                <span className="lg dashed" />
                Predicted
              </>
            )}
            </span>
          )}
          <span className="headline" style={{ color: `var(${colorVar})` }}>
            {headline}
          </span>
        </div>
      }
    >
      <div className="chart-host" ref={host} />
    </Card>
  );
}
