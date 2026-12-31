"use client";
import clsx from "clsx";
import { ChevronRight, RotateCcw } from "lucide-react";
import Link from "next/link";
import { useMemo, useState } from "react";
import { CategoryIcon, CategoryList } from "@/components/category";
import { ChartTable, Legend, LineChart } from "@/components/charts";
import { SyncButton, useSync } from "@/components/sync";
import { toast, useAction } from "@/components/toast";
import { recategorize, TransactionList } from "@/components/transactions";
import { UpcomingList } from "@/components/upcoming";
import { Button, Confirm, Disclosure, Empty, LinkButton, Loaded, Menu, Note, PageHeader, Panel, Popover, Segmented, Skeleton, TextLink } from "@/components/ui";
import { YearPanel } from "@/components/year";
import { send, useApi } from "@/lib/client";
import { addDays, daysBetween, daysInMonth, fullDay, monthLong, monthShort, relativeDay, shortDay, today as todayIs } from "@/lib/dates";
import type { Overview } from "@/lib/finance";
import { percent, usd, usdc, usdDelta } from "@/lib/money";

export default function Dashboard() {
  const { data, error } = useApi<Overview>("/api/overview");
  return (
    <>
      <PageHeader title="Dashboard"><p className="text-ink-2">{data ? relativeDay(data.today, addDays(data.today, 2)) : ""}</p></PageHeader>
      <Loaded data={data} error={error} skeleton={<DashboardSkeleton />}>{(o) => (o.counts.accounts <= 1 && !o.counts.transactions ? <Welcome o={o} /> : <Home o={o} />)}</Loaded>
    </>
  );
}

function Home({ o }: { o: Overview }) {
  return (
    <div className="space-y-4 lg:space-y-5">
      <Freshness o={o} />
      {o.notices.map((n) => <Note key={n.id} tone={n.tone} title={n.title} action={<LinkButton href={n.href} size="sm" variant="ghost">Take a look<ChevronRight size={16} aria-hidden /></LinkButton>}>{n.detail}</Note>)}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
        <NetWorth o={o} />
        <Available o={o} />
        <Spending o={o} />
        <Panel className="lg:col-span-4" title="Coming up" action={<TextLink href="/calendar">Calendar</TextLink>}>
          <UpcomingList items={o.upcoming.slice(0, 6)} today={o.today} empty="Add a subscription or a payday and it will show here." />
        </Panel>
        <div className="flex flex-col gap-4 lg:col-span-6 lg:gap-5"><Categories o={o} /><Review o={o} /></div>
        <Panel className="lg:col-span-6" title="Recent transactions" action={<TextLink href="/transactions">See all</TextLink>}>
          {o.recent.length ? <TransactionList items={o.recent.slice(0, o.review.length ? 10 : 8)} showCategory={false} /> : <Empty title="No transactions yet">They&apos;ll show up here after your first sync.</Empty>}
        </Panel>
      </div>
      <YearPanel />
    </div>
  );
}

/** Old numbers look exactly like new ones, so say when they're old. */
function Freshness({ o }: { o: Overview }) {
  const { sync, syncing } = useSync();
  const broken = o.sync.problems.find((p) => p.reconnect);
  if (broken) return <Note tone="bad" title={`${broken.institution} needs you to sign in again`} action={<LinkButton href="/accounts" size="sm" variant="primary">Reconnect</LinkButton>}>Its numbers won&apos;t update until you do.</Note>;
  if (!o.sync.stale || !o.sync.lastSyncedAt) return null;
  const day = todayIs(new Date(o.sync.lastSyncedAt));
  return (
    <Note tone="warn" title={`These numbers are from ${shortDay(day)}`} action={<Button size="sm" variant="primary" busy={syncing} onClick={sync}>{syncing ? "Syncing" : "Sync now"}</Button>}>
      {o.sync.problems[0] ? `${o.sync.problems[0].institution}: ${o.sync.problems[0].message}` : `Your accounts haven't synced for ${daysBetween(day, o.today)} days.`}
    </Note>
  );
}

const RANGES = [{ value: "30", label: "1M" }, { value: "91", label: "3M" }, { value: "182", label: "6M" }, { value: "365", label: "1Y" }, { value: "all", label: "All" }] as const;
type Range = (typeof RANGES)[number]["value"];

function NetWorth({ o }: { o: Overview }) {
  const [range, setRange] = useState<Range>("all");
  const [asking, setAsking] = useState(false);
  const [busy, run] = useAction();
  const { history } = o;
  const end = history[history.length - 1], covered = daysBetween(history[0].day, end.day);
  const ranges = RANGES.filter((r) => r.value === "all" || Number(r.value) < covered);

  const shown = useMemo(() => {
    if (range === "all") return history;
    const from = addDays(end.day, -Number(range)), list = history.filter((h) => h.day >= from);
    // Start the line at the edge, from the last value before it.
    const before = history.filter((h) => h.day < from).at(-1);
    return before && list[0]?.day !== from ? [{ day: from, netWorth: before.netWorth }, ...list] : list;
  }, [history, range, end.day]);

  const first = shown[0], change = end.netWorth - first.netWorth, span = daysBetween(first.day, end.day);
  const x = shown.map((h) => daysBetween(first.day, h.day));
  const middle = addDays(first.day, Math.round(span / 2));
  const values = shown.map((h) => h.netWorth), fromZero = Math.min(...values) >= 0 && Math.min(...values) < Math.max(...values) * 0.6;
  const label = (d: string) => (span > 300 ? `${monthShort(d.slice(0, 7))} ${d.slice(0, 4)}` : shortDay(d, end.day));

  return (
    <section className="flex flex-col rounded-panel bg-hero p-5 text-white sm:p-6 lg:col-span-8">
      <div className="flex items-start justify-between gap-3">
        <h2 className="pt-1 font-medium text-white/90">Net worth</h2>
        <div className="flex items-center gap-1">
          {ranges.length > 1 && <Segmented tone="hero" label="Time shown" value={range} onChange={setRange} options={[...ranges]} />}
          <Menu label="Net worth options" button={<span aria-hidden className="text-lg leading-none">⋯</span>} buttonClassName="inline-flex h-9 w-9 items-center justify-center rounded-control text-white hover:bg-white/15"
            items={[{ label: "Start history again", icon: <RotateCcw size={16} />, onSelect: () => setAsking(true) }]} />
        </div>
      </div>
      <p className="num mt-1 text-[42px] font-semibold leading-[1.1] tracking-[-0.025em] sm:text-display">{usd(end.netWorth)}</p>
      <p className="mt-1.5 min-h-[22px] text-white/90">{shown.length > 1 && span > 0 ? <><span className="num font-medium text-white">{usdDelta(change)}</span> since {shortDay(first.day, o.today)}</> : "Your history starts today and grows with each sync."}</p>
      {shown.length > 1 && span > 0 && (
        <div className="mt-auto pt-4">
          <LineChart onHero height={190} x={x} fromZero={fromZero} labels={shown.map((h) => fullDay(h.day))} format={usdc}
            series={[{ name: "Net worth", values, color: "#ffffff", area: fromZero }]}
            ticks={[{ at: 0, label: label(first.day) }, ...(span > 20 ? [{ at: span / 2, label: label(middle) }] : []), { at: span, label: label(end.day) }]}
            summary={`Net worth went from ${usd(first.netWorth)} on ${fullDay(first.day)} to ${usd(end.netWorth)} on ${fullDay(end.day)}.`} />
          <ChartTable onHero head={["Date", "Net worth"]} rows={[...shown].reverse().map((h) => [fullDay(h.day), usdc(h.netWorth)])} />
        </div>
      )}
      <div className="text-ink">
        <Confirm open={asking} onClose={() => setAsking(false)} title="Start your net worth history again?" action="Clear history" busy={busy}
          onConfirm={() => run(async () => { await send("DELETE", "/api/snapshot"); setAsking(false); toast("History cleared. It starts again from today."); })}>
          This clears the {history.length} saved points on the chart. Your accounts and transactions stay as they are.
        </Confirm>
      </div>
    </section>
  );
}

function Available({ o }: { o: Overview }) {
  const b = o.balances;
  const payday = o.upcoming.find((e) => e.type === "payday" && e.day > o.today);
  const bills = payday ? -o.upcoming.filter((e) => e.day < payday.day).reduce((t, e) => t + Math.min(0, e.amount ?? 0), 0) : 0;
  const days = payday ? daysBetween(o.today, payday.day) : 0, perDay = Math.floor((b.available - bills) / Math.max(1, days));
  const rest: [string, number, string][] = [["Investments", b.investments, "/accounts"], ["Owed on cards", b.cardDebt, "/accounts"], ["Loans", b.loans, "/accounts"], ["Other assets", b.otherAssets, "/accounts"], ["Cards owe you", b.cardCredit, "/accounts"]];
  return (
    <Panel className="lg:col-span-4" title="Available to spend" action={
      <Popover label="How this is worked out" width={290} align="end" button={<span aria-hidden className="flex h-6 w-6 items-center justify-center rounded-full bg-sunken text-sm font-semibold text-ink-2">?</span>} buttonClassName="rounded-full">
        {() => <p className="p-3 text-sm text-ink-2">The money in your bank accounts, minus payments that have left but haven&apos;t settled yet. Card balances aren&apos;t taken off here. They&apos;re listed below and they do lower your net worth.</p>}
      </Popover>}>
      <p className={clsx("num text-3xl font-semibold tracking-tight", b.available < 0 && "text-bad")}>{usd(b.available)}</p>
      {payday && perDay > 0 && <p className="mt-1.5 text-ink-2">Payday is {days === 1 ? "tomorrow" : `in ${days} days`}. {bills > 0 ? `After ${usd(bills)} of bills, that` : "That"} leaves about <b className="num font-semibold text-ink">{usd(perDay)}</b> a day.</p>}
      <dl className="mt-5 space-y-2.5">
        <Line label="In your accounts" value={usd(b.cash)} />
        <Line label="Still clearing" value={b.clearing ? `−${usd(b.clearing)}` : usd(0)} />
      </dl>
      {b.items.length > 0 && (
        <div className="mt-2.5">
          <Disclosure summary={`${b.items.length} pending ${b.items.every((i) => i.kind === "charge" && !i.offCash) ? "card charge" : "transaction"}${b.items.length === 1 ? "" : "s"}`}>
            <ul className="mt-2 space-y-2.5 rounded-xl bg-sunken p-3 text-sm">
              {b.items.map((i) => (
                <li key={i.id} className="flex justify-between gap-3">
                  <span className="min-w-0"><span className="block truncate font-medium">{i.name}</span><span className="text-ink-2">{shortDay(i.day)} · {i.note}</span></span>
                  <span className="num shrink-0 font-medium">{i.kind === "deposit" ? "+" : ""}{usdc(i.amount)}</span>
                </li>
              ))}
            </ul>
          </Disclosure>
        </div>
      )}
      <dl className="mt-5 space-y-2.5 border-t border-line pt-5">
        {rest.filter(([label, v]) => v !== 0 || label === "Investments" || label === "Owed on cards").map(([label, v, href]) => <Line key={label} label={<Link href={href} className="hover:text-ink hover:underline">{label}</Link>} value={usd(v)} />)}
      </dl>
    </Panel>
  );
}

const Line = ({ label, value }: { label: React.ReactNode; value: string }) => <div className="flex justify-between gap-3"><dt className="text-ink-2">{label}</dt><dd className="num font-medium">{value}</dd></div>;

function Spending({ o }: { o: Overview }) {
  const { summary: s, previous: p, pace, month } = o;
  const now = monthLong(month), before = monthLong(p.month), gap = s.spending - p.spending;
  const dayCount = pace.current.filter((v) => v !== null).length;
  const complete = dayCount >= daysInMonth(month);
  const compare = p.full === 0 ? null : Math.abs(gap) < 1 ? `About the same as ${complete ? "" : "this point in "}${before}` : `${usd(Math.abs(gap))} ${gap < 0 ? "less" : "more"} than ${complete ? "" : "at this point in "}${before}`;
  const colors = [{ name: now, color: "var(--c-spending)" }, { name: before, color: "var(--c-before)" }];
  const labels = Array.from({ length: pace.days }, (_, i) => `Day ${i + 1}`);
  return (
    <Panel className="lg:col-span-8" title={`Spent in ${now}`} action={<Legend items={p.full ? colors : colors.slice(0, 1)} />}>
      <p className="num text-3xl font-semibold tracking-tight">{usd(s.spending)}</p>
      {compare && <p className="mt-1 text-ink-2">{compare}</p>}
      <div className="mt-4">
        <LineChart fromZero height={200} labels={labels} format={usdc}
          series={[{ ...colors[1], values: Array.from({ length: pace.days }, (_, i) => (p.full ? pace.previous[i] ?? null : null)) }, { ...colors[0], values: Array.from({ length: pace.days }, (_, i) => pace.current[i] ?? null), area: true }].filter((x) => x.values.some((v) => v !== null))}
          ticks={[1, 8, 15, 22, 29].filter((d) => d <= pace.days).map((d) => ({ at: d - 1, label: String(d) }))}
          summary={`Running total of spending by day. ${now}: ${usd(s.spending)}. ${before}: ${usd(p.full)} for the whole month.`} />
        <ChartTable head={["Day", now, before]} rows={labels.map((l, i) => [l, pace.current[i] != null ? usdc(pace.current[i]!) : "", pace.previous[i] != null ? usdc(pace.previous[i]) : ""])} />
      </div>
      <p className="mt-4 border-t border-line pt-4 text-ink-2">
        {s.income > 0 ? <>You received <b className="num font-semibold text-ink">{usd(s.income)}</b>{s.invested > 0 && <> and invested <b className="num font-semibold text-ink">{usd(s.invested)}</b></>}. {s.saved >= 0
          ? <>Spending used <b className="num font-semibold text-ink">{percent(s.spending / s.income)}</b> of what came in.</>
          : <>You spent <b className="num font-semibold text-ink">{usd(-s.saved)}</b> more than came in.</>}</> : <>No income recorded in {now}{s.invested > 0 && <>. You invested <b className="num font-semibold text-ink">{usd(s.invested)}</b></>}.</>}
      </p>
    </Panel>
  );
}

function Categories({ o }: { o: Overview }) {
  const rows = o.categories.filter((c) => c.kind === "spending" && c.actual > 0).sort((a, b) => b.actual - a.actual).slice(0, o.review.length ? 6 : 8);
  const most = Math.max(1, ...rows.map((r) => r.actual));
  return (
    <Panel title="Where it went" action={<TextLink href="/budgets">Budgets</TextLink>}>
      {rows.length ? (
        <ul className="space-y-1">
          {rows.map((c) => {
            const over = c.budget > 0 && c.actual > c.budget + 0.5;
            return (
              <li key={c.category}>
                <Link href={`/transactions?category=${encodeURIComponent(c.category)}&month=${o.month}`} className="row transition-colors hover:bg-sunken/70">
                  <CategoryIcon name={c.category} />
                  <span className="min-w-0 flex-1">
                    <span className="mb-1.5 flex items-baseline justify-between gap-3">
                      <span className="truncate font-medium">{c.category}</span>
                      <span className="shrink-0 text-sm text-ink-2">{over ? <span className="text-bad">{usd(c.actual - c.budget)} over budget</span> : c.budget > 0 ? `${usd(c.budget - c.actual)} left` : ""}<b className="num ml-3 inline-block min-w-[52px] text-right text-base font-medium text-ink">{usd(c.actual)}</b></span>
                    </span>
                    <span aria-hidden className="block h-2"><span className="meter-fill block h-full rounded-full" style={{ width: `${(c.actual / most) * 100}%`, minWidth: 6, background: "var(--c-spending)" }} /></span>
                  </span>
                </Link>
              </li>
            );
          })}
        </ul>
      ) : <Empty title="Nothing spent yet">Your categories will show here.</Empty>}
    </Panel>
  );
}

/** Uncategorized spending, one merchant at a time. One answer sorts out all of its transactions. */
function Review({ o }: { o: Overview }) {
  const [skipped, setSkipped] = useState<string[]>([]);
  const list = o.review.filter((g) => !skipped.includes(g.ids[0])).slice(0, 3);
  if (!list.length) return null;
  const total = o.review.reduce((s, g) => s + g.count, 0);
  return (
    <Panel className="flex-1" title="Needs a category" action={<TextLink href="/transactions?category=Uncategorized">{total === 1 ? "See it" : `See all ${total}`}</TextLink>}>
      <ul>
        {list.map((g) => (
          <li key={g.ids[0]} className="flex items-center gap-3 py-2">
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{g.name}</p>
              <p className="num text-sm text-ink-2">{g.count > 1 ? `${g.count} transactions, ${usdc(Math.abs(g.total))}` : `${shortDay(g.lastDay)}, ${usdc(Math.abs(g.total))}`}</p>
            </div>
            <Popover width={288} align="end" button="Choose" buttonClassName="inline-flex h-9 shrink-0 items-center rounded-control bg-sunken px-3 text-sm font-medium hover:bg-line" label={`Choose a category for ${g.name}`}>
              {(close) => <CategoryList onPick={(c) => { close(); setSkipped((s) => [...s, g.ids[0]]); void recategorize({ id: g.ids[0], name: g.name }, c, g.count > 1 || !g.person); }} />}
            </Popover>
          </li>
        ))}
      </ul>
    </Panel>
  );
}

function Welcome({ o }: { o: Overview }) {
  return (
    <Panel className="py-12">
      <Empty title="Let's connect your first account" action={<div className="flex flex-wrap justify-center gap-2"><LinkButton href="/accounts" variant="primary">Add an account</LinkButton>{o.sync.connections > 0 && <SyncButton />}</div>}>
        Link your bank and your balances, spending and paydays fill in by themselves. Everything stays on this computer.
      </Empty>
    </Panel>
  );
}

const DashboardSkeleton = () => (
  <div className="grid grid-cols-1 gap-4 lg:grid-cols-12 lg:gap-5">
    <div className="h-[380px] animate-pulse rounded-panel bg-hero/60 lg:col-span-8" /><Skeleton className="h-[380px] lg:col-span-4" /><Skeleton className="h-96 lg:col-span-8" /><Skeleton className="h-96 lg:col-span-4" />
  </div>
);
