"use client";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { ChartTable, Legend, LineChart } from "@/components/charts";
import { toastError } from "@/components/toast";
import { Button, Field, MoneyInput, PageHeader, Panel, Segmented, Skeleton } from "@/components/ui";
import { fullDay, monthShort, shiftMonth } from "@/lib/dates";
import type { Projection } from "@/lib/forecast";
import { usd, usdc, usdDelta } from "@/lib/money";

type Fields = { income: string; spending: string; invest: string; expense: string; windfall: string };
const NONE: Fields = { income: "", spending: "", invest: "", expense: "", windfall: "" };
const PRESETS: { name: string; f: Partial<Fields> }[] = [
  { name: "$10,000 raise", f: { income: "600" } }, { name: "$15,000 car", f: { expense: "15000" } }, { name: "Rent up $300", f: { spending: "300" } },
  { name: "Invest $500 more", f: { invest: "500" } }, { name: "$5,000 bonus", f: { windfall: "3400" } },
];
const LABELS: [keyof Fields, string, string][] = [
  ["income", "Extra income each month", "After tax. Use a minus for a pay cut."], ["spending", "Extra spending each month", "Use a minus to spend less."],
  ["invest", "Extra investing each month", "Grows at 7% a year here. Real returns vary."], ["expense", "One-time cost", "Paid now, from your cash."], ["windfall", "One-time money in", "After tax."],
];

export default function Scenarios() {
  const [f, setF] = useState<Fields>(NONE);
  const [show, setShow] = useState<"cash" | "netWorth">("cash");
  const [data, setData] = useState<{ base: Projection; changed: Projection } | null>(null);
  const [problem, setProblem] = useState("");
  const changed = Object.values(f).some((v) => v.trim());

  // Recalculates as you type, and ignores answers to questions you've since changed.
  useEffect(() => {
    let current = true;
    const timer = setTimeout(async () => {
      try {
        const res = await fetch("/api/scenario", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(f) });
        const json = await res.json();
        if (!current) return;
        if (res.ok) { setData(json); setProblem(""); } else setProblem(json.error ?? "That didn't work.");
      } catch { if (current) toastError("FinanceOS isn't answering. It may still be starting."); }
    }, 250);
    return () => { current = false; clearTimeout(timer); };
  }, [f]);

  return (
    <>
      <PageHeader title="Scenarios" />
      {/* On a phone the answer comes right after the quick picks, so it's on screen when you tap one. */}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[340px_minmax(0,1fr)] lg:grid-rows-[auto_1fr] lg:gap-5">
        <Panel title="What if…" className="lg:col-start-1">
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => { const on = JSON.stringify({ ...NONE, ...p.f }) === JSON.stringify(f); return <button key={p.name} type="button" aria-pressed={on} onClick={() => setF(on ? NONE : { ...NONE, ...p.f })} className={clsx("rounded-full px-3 py-1.5 text-sm font-medium", on ? "bg-accent-fill text-white" : "bg-sunken hover:bg-line")}>{p.name}</button>; })}
          </div>
        </Panel>
        <div className="min-w-0 lg:col-start-2 lg:row-span-2 lg:row-start-1">{data ? <Result data={data} changed={changed} show={show} onShow={setShow} /> : <Skeleton className="h-[520px]" />}</div>
        <Panel title="Your own numbers" action={changed ? <Button size="sm" variant="ghost" className="-my-1 -mr-2" onClick={() => setF(NONE)}>Start over</Button> : undefined} className="lg:col-start-1">
          <div className="space-y-4">{LABELS.map(([k, label, hint]) => <Field key={k} label={label} hint={hint}>{(id) => <MoneyInput id={id} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />}</Field>)}</div>
          {problem && <p role="alert" className="mt-4 text-sm text-bad">{problem}</p>}
        </Panel>
      </div>
    </>
  );
}

function Result({ data: { base, changed: next }, changed, show, onShow }: { data: { base: Projection; changed: Projection }; changed: boolean; show: "cash" | "netWorth"; onShow: (v: "cash" | "netWorth") => void }) {
  const gap = next.end[show] - base.end[show], what = show === "cash" ? "cash" : "net worth";
  const short = next.points.find((p) => p.cash < 0);
  const lines = [{ name: "As things are", color: "var(--c-before)" }, { name: "With your changes", color: "var(--c-spending)" }];
  const first = base.points[0].day.slice(0, 7);
  const ticks = [2, 4, 6, 8, 10, 12].map((m) => { const month = shiftMonth(first, m), at = base.points.findIndex((p) => p.day === `${month}-01`); return { at, label: monthShort(month) }; }).filter((t) => t.at >= 0);
  const checkpoints = [["3 months", 91], ["6 months", 182], ["1 year", 365]] as const;
  return (
    <div className="space-y-4 lg:space-y-5">
      <Panel>
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="text-ink-2">{changed ? `After a year, your ${what} would be` : `As things are, your ${what} in a year would be`}</p>
            <p className={clsx("num mt-0.5 text-3xl font-semibold tracking-tight", next.end[show] < 0 && "text-bad")}>{usd(next.end[show])}{changed && <span className={clsx("ml-2 text-lg font-medium tracking-normal", gap > 0.5 ? "text-good" : gap < -0.5 ? "text-bad" : "text-ink-2")}>{Math.abs(gap) < 0.5 ? "no change" : usdDelta(gap)}</span>}</p>
          </div>
          <Segmented label="Show" value={show} onChange={onShow} options={[{ value: "cash", label: "Cash" }, { value: "netWorth", label: "Net worth" }]} />
        </div>
        {short && <p className="mt-3 font-medium text-bad">Your cash would run out around {fullDay(short.day)}.</p>}
        <Legend items={changed ? lines : lines.slice(0, 1)} className="mb-2 mt-5" />
        <LineChart height={300} fromZero={show === "cash"} labels={base.points.map((p) => fullDay(p.day))} ticks={ticks} format={usdc}
          series={[{ ...lines[0], values: base.points.map((p) => p[show]) }, ...(changed ? [{ ...lines[1], values: next.points.map((p) => p[show]) }] : [])]}
          summary={`${what} over the next year. As things are it ends at ${usd(base.end[show])}${changed ? `, and with your changes at ${usd(next.end[show])}` : ""}.`} />
        <ChartTable head={["Date", "As things are", "With your changes"]} rows={base.points.filter((_, i) => i % 30 === 0).map((p, i) => [fullDay(p.day), usdc(p[show]), usdc(next.points[i * 30][show])])} />
      </Panel>
      {changed && (
        <Panel title="The difference it makes">
          <table className="num w-full">
            <thead className="text-sm text-ink-2"><tr><th scope="col" className="pb-1.5 text-left font-medium">After</th><th scope="col" className="pb-1.5 text-right font-medium">Cash</th><th scope="col" className="pb-1.5 text-right font-medium">Net worth</th></tr></thead>
            <tbody>{checkpoints.map(([label, i]) => <tr key={label} className="border-t border-line"><td className="whitespace-nowrap py-2.5">{label}</td>{(["cash", "netWorth"] as const).map((k) => { const v = next.points[i][k] - base.points[i][k]; return <td key={k} className="py-2.5 text-right"><span className="font-medium">{usd(next.points[i][k])}</span><span className="ml-2 inline-block min-w-[72px] text-sm text-ink-2">{Math.abs(v) < 0.5 ? "no change" : usdDelta(v)}</span></td>; })}</tr>)}</tbody>
          </table>
        </Panel>
      )}
    </div>
  );
}
