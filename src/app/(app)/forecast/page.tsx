"use client";
import clsx from "clsx";
import { useState } from "react";
import { ChartTable, LineChart } from "@/components/charts";
import { LinkButton, Loaded, Note, PageHeader, Panel, Segmented, TextLink } from "@/components/ui";
import { useApi } from "@/lib/client";
import { CADENCE_LABEL, fullDay, monthShort, shortDay } from "@/lib/dates";
import type { Projection } from "@/lib/forecast";
import { usd, usdc } from "@/lib/money";
import type { ForecastBasis } from "@/lib/planning";
import { perMonth } from "@/lib/recurring";

type Data = Projection & { basis: ForecastBasis };
const RANGES = [{ value: "7", label: "1 week" }, { value: "30", label: "1 month" }, { value: "90", label: "3 months" }, { value: "365", label: "1 year" }];
const WORDS: Record<string, string> = { "7": "In a week", "30": "In a month", "90": "In 3 months", "365": "In a year" };

export default function Forecast() {
  const [days, setDays] = useState("30");
  const { data, error } = useApi<Data>(`/api/forecast?days=${days}`);
  return (
    <>
      <PageHeader title="Forecast"><Segmented label="How far ahead" value={days} onChange={setDays} options={RANGES} /></PageHeader>
      <Loaded data={data} error={error}>{(d) => <Content d={d} days={String(d.points.length - 1)} />}</Loaded>
    </>
  );
}

function Content({ d, days }: { d: Data; days: string }) {
  const [show, setShow] = useState<"cash" | "netWorth">("cash");
  const { points, basis: b, end, lowest } = d;
  const values = points.map((p) => p[show]), low = points.findIndex((p) => p.day === lowest.day);
  const n = points.length - 1, step = n <= 7 ? 1 : n <= 30 ? 7 : n <= 90 ? 15 : 61;
  const ticks = Array.from({ length: Math.floor(n / step) + 1 }, (_, i) => ({ at: i * step, label: n > 90 ? monthShort(points[i * step].day.slice(0, 7)) : shortDay(points[i * step].day, points[i * step].day) }));
  const start = points[0][show], last = end[show];
  const cashByDay = new Map(points.map((p) => [p.day, p.cash]));
  const assumptions: [string, string, string][] = [
    ...b.paydays.map((p): [string, string, string] => [p.name, `+${usdc(p.amount)}`, `${CADENCE_LABEL[p.cadence]}, going by your last deposits`]),
    ["Everyday spending", `${usdc(b.dailySpend)} a day`, `Your average from ${shortDay(b.averagedFrom)} to ${shortDay(b.averagedTo)}`],
    ...(b.bills.length ? [["Subscriptions and bills", `${usd(b.bills.reduce((s, x) => s + (x.cadence === "monthly" ? x.amount : perMonth(x)), 0))} a month`, `${b.bills.length} you're tracking, on the days they're due`] as [string, string, string]] : []),
    ...(b.monthlyInvest > 0 ? [["Investing", `${usd(b.monthlyInvest)} a month`, b.investSource === "budget" ? "From your Investments budget. It lowers cash, not net worth" : "Your recent average. It lowers cash, not net worth"] as [string, string, string]] : []),
    ...(b.cardDebt > 0 && n >= 25 ? [["Card balances", usd(b.cardDebt), "Paid in full within a billing cycle"] as [string, string, string]] : []),
  ];
  return (
    <div className="space-y-4 lg:space-y-5">
      {lowest.cash < 0 && <Note tone="bad" title={`Cash could run out around ${shortDay(points.find((p) => p.cash < 0)!.day)}`} action={<LinkButton href="/scenarios" size="sm">Try changes</LinkButton>}>At the lowest point you&apos;d be {usd(-lowest.cash)} short, on {shortDay(lowest.day)}.</Note>}
      {!b.paydays.length && <Note tone="info" title="No regular payday found">The forecast only counts money going out. Add a payday on the calendar to include it.</Note>}
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <p className="text-ink-2">{WORDS[days] ?? `In ${days} days`} you&apos;d have about</p>
            <p className={clsx("num mt-0.5 text-3xl font-semibold tracking-tight", last < 0 && "text-bad")}>{usd(last)} <span className="text-lg font-normal tracking-normal text-ink-2">{show === "cash" ? "in cash" : "net worth"}</span></p>
          </div>
          <Segmented label="Show" value={show} onChange={setShow} options={[{ value: "cash", label: "Cash" }, { value: "netWorth", label: "Net worth" }]} />
        </div>
        <div className="mt-5">
          <LineChart key={show} height={280} fromZero={show === "cash"} labels={points.map((p) => fullDay(p.day))} ticks={ticks} format={usdc}
            series={[{ name: show === "cash" ? "Cash" : "Net worth", values, color: "var(--c-spending)", area: show === "cash" }]}
            marks={show === "cash" && low > 0 && low < n ? [{ index: low, series: 0, label: `Lowest: ${usd(lowest.cash)}` }] : []}
            summary={`${show === "cash" ? "Cash" : "Net worth"} goes from ${usd(start)} today to about ${usd(last)} on ${fullDay(end.day)}.`} />
          <ChartTable head={["Date", "Cash", "Net worth"]} rows={points.filter((_, i) => i % (n > 90 ? 30 : n > 30 ? 7 : 1) === 0 || i === n).map((p) => [fullDay(p.day), usdc(p.cash), usdc(p.netWorth)])} />
        </div>
      </Panel>
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:gap-5">
        <Panel title="What this assumes">
          <ul className="divide-y divide-line">
            {assumptions.map(([what, amount, why]) => <li key={what} className="flex items-start justify-between gap-4 py-3 first:pt-0"><div className="min-w-0"><p className="font-medium">{what}</p><p className="text-sm text-ink-2">{why}</p></div><p className="num shrink-0 font-medium">{amount}</p></li>)}
          </ul>
          {b.irregularIncome >= 1 && <p className="mt-2 border-t border-line pt-3 text-sm text-ink-2">Not counted: about {usd(b.irregularIncome)} a month that arrives without a pattern.</p>}
        </Panel>
        <Panel title="On the way" action={<TextLink href="/calendar">Calendar</TextLink>}>
          {d.events.length === 0 ? <p className="py-4 text-ink-2">No paydays or bills in this stretch.</p> : (
            <div className="max-h-[420px] overflow-y-auto">
              <table className="num w-full">
                <thead className="sticky top-0 bg-panel text-sm text-ink-2"><tr><th scope="col" className="pb-1.5 text-left font-medium">What</th><th scope="col" className="pb-1.5 text-right font-medium">Amount</th><th scope="col" className="pb-1.5 text-right font-medium">Cash after</th></tr></thead>
                <tbody>{d.events.map((e, i) => { const after = cashByDay.get(e.day) ?? 0; return (
                  <tr key={i} className="border-t border-line"><td className="py-2 pr-3"><span className="block font-medium">{e.name}</span><span className="text-sm text-ink-2">{shortDay(e.day)}</span></td><td className={clsx("py-2 text-right", e.amount > 0 && "text-good")}>{e.amount > 0 ? "+" : ""}{usdc(e.amount > 0 ? e.amount : -e.amount)}</td><td className={clsx("py-2 text-right", after < 0 && "text-bad")}>{usd(after)}</td></tr>
                ); })}</tbody>
              </table>
            </div>
          )}
        </Panel>
      </div>
    </div>
  );
}
