"use client";
import clsx from "clsx";
import { ChevronLeft, ChevronRight, X } from "lucide-react";
import { useState } from "react";
import { useApi } from "@/lib/client";
import { monthName, monthShort } from "@/lib/dates";
import { percent, usd, usdc } from "@/lib/money";
import type { YearView } from "@/lib/totals";
import { CategoryIcon } from "./category";
import { ChartTable, ColumnChart, Legend } from "./charts";
import { Button, IconButton, Panel, Skeleton } from "./ui";

const FLOWS = [
  { key: "income", name: "Income", color: "var(--c-income)" }, { key: "spending", name: "Spending", color: "var(--c-spending)" }, { key: "invested", name: "Invested", color: "var(--c-invested)" },
] as const;
const sum = (l: number[]) => l.reduce((s, n) => s + n, 0);

/** The year by month. Pick a month to see where it went, or a category to follow it through the year. */
export function YearPanel() {
  const [asked, setAsked] = useState<number | null>(null);
  const [month, setMonth] = useState<number | null>(null);
  const [category, setCategory] = useState<string | null>(null);
  const [all, setAll] = useState(false);
  const { data: y } = useApi<YearView & { years: number[] }>(`/api/yearly${asked ? `?year=${asked}` : ""}`);
  if (!y) return <Skeleton className="h-[480px]" />;

  const name = (m: number) => `${y.year}-${String(m + 1).padStart(2, "0")}`;
  const groups = Array.from({ length: 12 }, (_, m) => ({ label: monthShort(name(m)), full: monthName(name(m)) }));
  const follow = y.categories.find((c) => c.category === category) ?? null;
  const series = follow ? [{ name: follow.category, values: follow.byMonth, color: "var(--c-spending)" }] : FLOWS.filter((f) => f.key !== "invested" || sum(y.invested) > 0).map((f) => ({ name: f.name, color: f.color, values: y[f.key] }));
  const [income, spending, invested] = [sum(y.income), sum(y.spending), sum(y.invested)];

  const rows = y.categories.map((c) => ({ ...c, value: month === null ? c.total : c.byMonth[month] })).filter((c) => Math.abs(c.value) > 0.004 || (month === null && c.budget > 0)).sort((a, b) => b.value - a.value);
  const shown = all ? rows : rows.slice(0, 6);
  const change = (year: number) => { setAsked(year); setMonth(null); setCategory(null); };
  const at = y.years.indexOf(y.year);

  return (
    <Panel title={follow ? <span className="flex items-center gap-2.5"><CategoryIcon name={follow.category} size={32} />{follow.category} in {y.year}</span> : `${y.year} by month`}
      action={follow ? <Button size="sm" onClick={() => setCategory(null)}><X size={15} aria-hidden />Show everything</Button> : y.years.length > 1 ? (
        <span className="flex"><IconButton label="Year before" disabled={at >= y.years.length - 1} onClick={() => change(y.years[at + 1])}><ChevronLeft size={18} /></IconButton><IconButton label="Year after" disabled={at <= 0} onClick={() => change(y.years[at - 1])}><ChevronRight size={18} /></IconButton></span>
      ) : undefined}>
      <p className="mb-4 max-w-2xl text-ink-2">
        {follow ? <>{usd(follow.total)} in total, about {usd(follow.avg)} a month{follow.budget > 0 && <>. Your budget is {usd(follow.budget)}{follow.monthsOver ? `, and ${follow.monthsOver} month${follow.monthsOver === 1 ? " went" : "s went"} over` : ""}</>}.</>
          : <>You received <b className="num font-semibold text-ink">{usd(income)}</b>, spent <b className="num font-semibold text-ink">{usd(spending)}</b>{invested > 0 && <> and invested <b className="num font-semibold text-ink">{usd(invested)}</b></>}{income > 0 && <>. Spending was {percent(spending / income)} of income</>}.</>}
      </p>
      {!follow && <Legend items={series} className="mb-3" />}
      <ColumnChart groups={groups} series={series} format={usdc} selected={month} onSelect={(m) => setMonth(month === m ? null : m)} summary={`${follow ? follow.category : "Income, spending and investing"} for each month of ${y.year}. Choose a month to see its categories.`} />
      <ChartTable head={["Month", ...series.map((s) => s.name)]} rows={groups.map((g, i) => [g.full, ...series.map((s) => usdc(s.values[i] ?? 0))])} />

      <div className="mt-6 border-t border-line pt-5">
        <div className="mb-2 flex min-h-[36px] items-center justify-between gap-3">
          <h3 className="font-semibold">{month === null ? "Categories this year" : `Categories in ${groups[month].full}`}</h3>
          {month !== null && <Button size="sm" variant="ghost" onClick={() => setMonth(null)}>Whole year</Button>}
        </div>
        {rows.length === 0 ? <p className="py-4 text-ink-2">Nothing recorded {month === null ? "this year" : "that month"}.</p> : (
          <table className="w-full">
            <thead className="text-sm text-ink-2"><tr>
              <th scope="col" className="pb-1 text-left font-medium">Category</th><th scope="col" className="pb-1 text-right font-medium">{month === null ? "Total" : "Spent"}</th>
              <th scope="col" className="hidden pb-1 text-right font-medium sm:table-cell">Per month</th><th scope="col" className="hidden pb-1 text-right font-medium sm:table-cell">Budget</th>{month === null && <th scope="col" className="hidden pb-1 text-right font-medium md:table-cell">Months over</th>}
            </tr></thead>
            <tbody>
              {shown.map((c) => (
                <tr key={c.category} className="border-t border-line">
                  <td className="py-1.5"><button type="button" aria-pressed={c.category === category} onClick={() => setCategory(c.category === category ? null : c.category)} className={clsx("-ml-2 flex items-center gap-2.5 rounded-lg px-2 py-1 text-left font-medium hover:bg-sunken", c.category === category && "bg-sunken")}><CategoryIcon name={c.category} size={28} />{c.category}</button></td>
                  <td className={clsx("num text-right font-medium", month !== null && c.budget > 0 && c.value > c.budget && c.kind === "spending" && "text-bad")}>{usd(c.value)}</td>
                  <td className="num hidden text-right text-ink-2 sm:table-cell">{usd(c.avg)}</td>
                  <td className="num hidden text-right text-ink-2 sm:table-cell">{c.budget ? usd(c.budget) : ""}</td>
                  {month === null && <td className="num hidden text-right text-ink-2 md:table-cell">{c.budget && c.kind === "spending" ? c.monthsOver : ""}</td>}
                </tr>
              ))}
            </tbody>
          </table>
        )}
        {rows.length > 6 && <Button size="sm" variant="ghost" className="-ml-3 mt-2" onClick={() => setAll(!all)}>{all ? "Show fewer" : `Show all ${rows.length}`}</Button>}
      </div>
    </Panel>
  );
}
