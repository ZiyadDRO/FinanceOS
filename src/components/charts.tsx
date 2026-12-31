"use client";
import clsx from "clsx";
import { useCallback, useEffect, useRef, useState, type KeyboardEvent, type PointerEvent, type ReactNode } from "react";
import { usdk } from "@/lib/money";

// Charts are plain SVG drawn at the size they are shown, so text stays sharp and
// nothing is stretched. Each one can be read by hovering, with the arrow keys,
// or as a table.

function useWidth() {
  const [width, setWidth] = useState(0);
  const observer = useRef<ResizeObserver | null>(null);
  const ref = useCallback((el: HTMLDivElement | null) => {
    observer.current?.disconnect();
    if (!el) return;
    setWidth(el.clientWidth);
    observer.current = new ResizeObserver(([e]) => setWidth(Math.round(e.contentRect.width)));
    observer.current.observe(el);
  }, []);
  return [ref, width] as const;
}

/** Round numbers that cover the range: 0, 250, 500, 750. */
export function niceTicks(min: number, max: number, count = 4): number[] {
  if (max - min < 1e-9) { const pad = Math.max(1, Math.abs(max) * 0.1); min -= pad; max += pad; }
  const rough = (max - min) / count, power = 10 ** Math.floor(Math.log10(rough));
  const step = ([1, 2, 2.5, 5, 10].find((m) => m * power >= rough) ?? 10) * power;
  const ticks: number[] = [];
  for (let t = Math.floor(min / step) * step; ; t += step) { ticks.push(Math.round(t * 100) / 100); if (t >= max - 1e-9) return ticks; }
}

export type Series = { name: string; values: (number | null)[]; color: string; dashed?: boolean; area?: boolean };
type LineChartProps = {
  series: Series[];
  /** Full label of each point, for the tooltip and table. */
  labels: string[];
  /** Position of each point, when they aren't evenly spaced. */
  x?: number[];
  ticks: { at: number; label: string }[];
  format: (n: number) => string;
  height?: number;
  fromZero?: boolean;
  onHero?: boolean;
  /** Points worth naming, like the lowest one. */
  marks?: { index: number; series: number; label: string }[];
  /** One sentence saying what the chart shows. */
  summary: string;
};

export function LineChart({ series, labels, x, ticks, format, height = 220, fromZero, onHero, marks = [], summary }: LineChartProps) {
  const [ref, width] = useWidth();
  const [active, setActive] = useState<number | null>(null);
  const n = labels.length;
  const colors = onHero
    ? { grid: "rgb(255 255 255 / .18)", text: "rgb(255 255 255 / .86)", cross: "rgb(255 255 255 / .55)", surface: "rgb(var(--hero))" }
    : { grid: "rgb(var(--line))", text: "rgb(var(--ink-3))", cross: "rgb(var(--ink-3))", surface: "rgb(var(--panel))" };

  const flat = series.flatMap((s) => s.values.filter((v): v is number => v !== null));
  const low = Math.min(...flat, ...(fromZero ? [0] : [])), high = Math.max(...flat, ...(fromZero ? [0] : []));
  const levels = niceTicks(low, high, height < 170 ? 2 : 3);
  const [y0, y1] = [levels[0], levels[levels.length - 1]];
  const axis = Math.max(...levels.map((l) => usdk(l).length)) * 7.4 + 12;
  const pad = { top: 10, right: 10, bottom: 26, left: axis };
  const w = Math.max(10, width - pad.left - pad.right), h = height - pad.top - pad.bottom;
  const at = (i: number) => (x ? x[i] : i);
  const [x0, x1] = [at(0), at(n - 1)];
  const px = (v: number) => pad.left + (x1 === x0 ? w / 2 : ((v - x0) / (x1 - x0)) * w);
  const py = (v: number) => pad.top + h - ((v - y0) / (y1 - y0)) * h;

  const path = (values: (number | null)[]) => {
    let d = "", pen = false;
    values.forEach((v, i) => { if (v === null) { pen = false; return; } d += `${pen ? "L" : "M"}${px(at(i)).toFixed(1)} ${py(v).toFixed(1)}`; pen = true; });
    return d;
  };
  const area = (values: (number | null)[]) => {
    const shown = values.flatMap((v, i) => (v === null ? [] : [i]));
    if (shown.length < 2) return "";
    const base = py(Math.max(y0, Math.min(y1, 0)));
    return `${path(values)}L${px(at(shown[shown.length - 1])).toFixed(1)} ${base}L${px(at(shown[0])).toFixed(1)} ${base}Z`;
  };

  const nearest = (clientX: number, box: DOMRect) => {
    const target = clientX - box.left;
    let best = 0;
    for (let i = 1; i < n; i++) if (Math.abs(px(at(i)) - target) < Math.abs(px(at(best)) - target)) best = i;
    return best;
  };
  const onKey = (e: KeyboardEvent) => {
    const last = n - 1, now = active ?? last;
    const next = { ArrowLeft: now - 1, ArrowRight: now + 1, Home: 0, End: last, PageUp: now - 7, PageDown: now + 7 }[e.key];
    if (e.key === "Escape") setActive(null);
    if (next === undefined) return;
    e.preventDefault();
    setActive(Math.max(0, Math.min(last, next)));
  };

  const shown = active === null ? [] : series.map((s) => ({ s, v: s.values[active] })).filter((r) => r.v !== null);
  const anchor = active === null ? 0 : px(at(active));

  return (
    <div ref={ref} className="relative touch-pan-y select-none rounded-lg" style={{ height }} tabIndex={0} role="application" aria-roledescription="line chart"
      aria-label={`${summary} Use the arrow keys to read each point.`} onKeyDown={onKey} onBlur={() => setActive(null)}
      onPointerMove={(e: PointerEvent<HTMLDivElement>) => setActive(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))}
      onPointerDown={(e) => setActive(nearest(e.clientX, e.currentTarget.getBoundingClientRect()))} onPointerLeave={() => setActive(null)}>
      {width > 0 && (
        <svg width={width} height={height} aria-hidden className="block overflow-visible">
          {levels.map((l) => (
            <g key={l}>
              <line x1={pad.left} x2={width - pad.right} y1={py(l)} y2={py(l)} stroke={colors.grid} strokeWidth={1} opacity={l === 0 && y0 < 0 ? 1 : undefined} />
              <text x={pad.left - 10} y={py(l) + 4} textAnchor="end" fontSize={12} fill={colors.text} className="num">{usdk(l)}</text>
            </g>
          ))}
          {ticks.map((t, i) => {
            const cx = px(t.at);
            return <text key={i} x={cx} y={height - 6} fontSize={12} fill={colors.text} textAnchor={cx < pad.left + 24 ? "start" : cx > width - 40 ? "end" : "middle"}>{t.label}</text>;
          })}
          {series.map((s) => s.area && <path key={`a-${s.name}`} d={area(s.values)} fill={s.color} opacity={onHero ? 0.16 : 0.1} />)}
          {series.map((s) => <path key={s.name} d={path(s.values)} fill="none" stroke={s.color} strokeWidth={2} strokeLinejoin="round" strokeLinecap="round" strokeDasharray={s.dashed ? "2 5" : undefined} />)}
          {series.map((s) => {
            const last = s.values.findLastIndex((v) => v !== null);
            return last < 0 || s.dashed ? null : <circle key={`e-${s.name}`} cx={px(at(last))} cy={py(s.values[last]!)} r={4.5} fill={s.color} stroke={colors.surface} strokeWidth={2} />;
          })}
          {marks.map((m) => {
            const v = series[m.series]?.values[m.index];
            if (v == null) return null;
            // Below a low point, where the line never goes, unless the axis is in the way.
            const cx = px(at(m.index)), cy = py(v), above = cy + 26 > pad.top + h;
            return (
              <g key={m.label}>
                <circle cx={cx} cy={cy} r={4.5} fill={colors.surface} stroke={series[m.series].color} strokeWidth={2} />
                <text x={Math.max(pad.left + 4, Math.min(width - pad.right - 4, cx))} y={above ? cy - 12 : cy + 20} fontSize={12.5} fontWeight={600} fill={onHero ? "#fff" : "rgb(var(--ink))"}
                  stroke={colors.surface} strokeWidth={4} paintOrder="stroke" textAnchor={cx < pad.left + 70 ? "start" : cx > width - 80 ? "end" : "middle"}>{m.label}</text>
              </g>
            );
          })}
          {active !== null && (
            <g>
              <line x1={anchor} x2={anchor} y1={pad.top} y2={pad.top + h} stroke={colors.cross} strokeWidth={1} />
              {shown.map(({ s, v }) => <circle key={s.name} cx={anchor} cy={py(v!)} r={5} fill={s.color} stroke={colors.surface} strokeWidth={2} />)}
            </g>
          )}
        </svg>
      )}
      {active !== null && shown.length > 0 && (
        <Tooltip x={anchor} width={width}>
          <p className="text-white/75">{labels[active]}</p>
          {shown.map(({ s, v }) => (
            <p key={s.name} className="flex items-center justify-between gap-4">
              {series.length > 1 ? <span className="flex items-center gap-1.5"><Dot color={s.color} />{s.name}</span> : null}<span className="num font-semibold">{format(v!)}</span>
            </p>
          ))}
        </Tooltip>
      )}
      <span className="sr-only" aria-live="polite">{active !== null ? `${labels[active]}: ${shown.map(({ s, v }) => `${s.name} ${format(v!)}`).join(", ")}` : ""}</span>
    </div>
  );
}

function Tooltip({ x, width, children }: { x: number; width: number; children: ReactNode }) {
  const right = x > width / 2;
  return (
    <div className="pointer-events-none absolute top-1 z-10 min-w-[108px] space-y-0.5 whitespace-nowrap rounded-xl bg-[#1d2026] px-3 py-2 text-xs text-white shadow-float dark:bg-[#33373f]"
      style={right ? { right: width - x + 12 } : { left: x + 12 }}>{children}</div>
  );
}

const Dot = ({ color, line }: { color: string; line?: boolean }) =>
  <span aria-hidden className={clsx("legend-dot inline-block shrink-0", line ? "h-0.5 w-3.5 rounded-full" : "h-2.5 w-2.5 rounded-[3px]")} style={{ background: color }} />;

export function Legend({ items, className }: { items: { name: string; color: string }[]; className?: string }) {
  return <ul className={clsx("flex flex-wrap gap-x-4 gap-y-1 text-sm text-ink-2", className)}>{items.map((i) => <li key={i.name} className="flex items-center gap-1.5"><Dot color={i.color} />{i.name}</li>)}</ul>;
}

/** Side-by-side bars per month. Choosing a month shows more about it. */
export function ColumnChart({ groups, series, format, height = 230, selected, onSelect, summary }: {
  groups: { label: string; full: string }[]; series: Series[]; format: (n: number) => string; height?: number;
  selected?: number | null; onSelect?: (i: number) => void; summary: string;
}) {
  const [ref, width] = useWidth();
  const [hover, setHover] = useState<number | null>(null);
  const flat = series.flatMap((s) => s.values.map((v) => v ?? 0));
  // The axis dips below zero only as far as the bars do, so a small refund doesn't take up a third of the chart.
  const low = Math.min(0, ...flat), levels = niceTicks(0, Math.max(1, ...flat), 3), step = levels[1] - levels[0];
  while (levels[0] - step >= low) levels.unshift(levels[0] - step);
  const [y0, y1] = [Math.min(levels[0], low), levels[levels.length - 1]];
  const pad = { top: 10, right: 0, bottom: 26, left: Math.max(...levels.map((l) => usdk(l).length)) * 7.4 + 12 };
  const w = Math.max(10, width - pad.left), h = height - pad.top - pad.bottom;
  const slot = w / groups.length, bar = Math.min(22, (slot * 0.68 - 2 * (series.length - 1)) / series.length);
  const py = (v: number) => pad.top + h - ((v - y0) / (y1 - y0)) * h;
  const zero = py(0), focus = hover ?? null;

  return (
    <div ref={ref} className="relative" style={{ height }} role="group" aria-label={summary} onPointerLeave={() => setHover(null)}>
      {width > 0 && (
        <>
          <svg width={width} height={height} aria-hidden className="block">
            {levels.map((l) => (
              <g key={l}>
                <line x1={pad.left} x2={width} y1={py(l)} y2={py(l)} stroke="rgb(var(--line))" />
                <text x={pad.left - 10} y={py(l) + 4} textAnchor="end" fontSize={12} fill="rgb(var(--ink-3))" className="num">{usdk(l)}</text>
              </g>
            ))}
            {groups.map((g, i) => {
              const start = pad.left + slot * i + (slot - (bar * series.length + 2 * (series.length - 1))) / 2;
              const on = selected === i;
              return (
                <g key={g.label}>
                  {(on || focus === i) && <rect x={pad.left + slot * i + 1} y={pad.top - 6} width={slot - 2} height={h + 28} rx={8} fill="rgb(var(--sunken))" opacity={on ? 1 : 0.6} />}
                  {series.map((s, k) => {
                    const v = s.values[i] ?? 0;
                    if (Math.abs(v) < 0.005) return null;
                    const top = v >= 0 ? Math.min(py(v), zero - 2) : zero, tall = Math.max(2, Math.abs(py(v) - zero)), r = Math.min(4, tall, bar / 2), bx = start + k * (bar + 2);
                    // Only the end away from zero is rounded, so bars sit flat on the baseline.
                    return <path key={s.name} fill={s.color} d={v >= 0
                      ? `M${bx} ${zero}V${top + r}q0 ${-r} ${r} ${-r}h${bar - 2 * r}q${r} 0 ${r} ${r}V${zero}Z`
                      : `M${bx} ${zero}V${zero + tall - r}q0 ${r} ${r} ${r}h${bar - 2 * r}q${r} 0 ${r} ${-r}V${zero}Z`} />;
                  })}
                  <text x={pad.left + slot * (i + 0.5)} y={height - 6} textAnchor="middle" fontSize={12} fontWeight={on ? 600 : 400} fill={on ? "rgb(var(--ink))" : "rgb(var(--ink-3))"}>{slot < 30 ? g.label[0] : g.label}</text>
                </g>
              );
            })}
          </svg>
          <div className="absolute inset-y-0 right-0 flex" style={{ left: pad.left }}>
            {groups.map((g, i) => (
              <button key={g.label} type="button" aria-pressed={onSelect ? selected === i : undefined} onPointerEnter={() => setHover(i)} onFocus={() => setHover(i)} onBlur={() => setHover(null)} onClick={() => onSelect?.(i)}
                aria-label={`${g.full}: ${series.map((s) => `${s.name} ${format(s.values[i] ?? 0)}`).join(", ")}`} className="h-full flex-1 rounded-lg focus-visible:!outline-offset-[-2px]" />
            ))}
          </div>
          {focus !== null && (
            <Tooltip x={pad.left + slot * (focus + 0.5)} width={width}>
              <p className="text-white/75">{groups[focus].full}</p>
              {series.map((s) => <p key={s.name} className="flex items-center justify-between gap-4"><span className="flex items-center gap-1.5"><Dot color={s.color} />{s.name}</span><span className="num font-semibold">{format(s.values[focus] ?? 0)}</span></p>)}
            </Tooltip>
          )}
        </>
      )}
    </div>
  );
}

/** The same numbers as text, for anyone who'd rather read than look. */
export function ChartTable({ head, rows, onHero }: { head: string[]; rows: (string | number)[][]; onHero?: boolean }) {
  const [open, setOpen] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { if (open) box.current?.focus(); }, [open]);
  return (
    <div className="mt-2">
      <button type="button" aria-expanded={open} onClick={() => setOpen(!open)} className={clsx("rounded text-xs font-medium hover:underline", onHero ? "text-white/90" : "text-ink-2 hover:text-ink")}>{open ? "Hide table" : "Show as table"}</button>
      {open && (
        <div ref={box} tabIndex={-1} className="mt-2 max-h-64 overflow-auto">
          <table className="num w-full text-sm">
            <thead><tr>{head.map((t, i) => <th key={t} scope="col" className={clsx("pb-1.5 font-medium", i ? "text-right" : "text-left", onHero ? "text-white/85" : "text-ink-2")}>{t}</th>)}</tr></thead>
            <tbody>{rows.map((r, i) => <tr key={i} className={clsx("border-t", onHero ? "border-white/20" : "border-line")}>{r.map((c, k) => <td key={k} className={clsx("py-1.5", k && "text-right")}>{c}</td>)}</tr>)}</tbody>
          </table>
        </div>
      )}
    </div>
  );
}
