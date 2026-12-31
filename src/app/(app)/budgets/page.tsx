"use client";
import clsx from "clsx";
import { Pencil, Plus, Tags, Trash2 } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { CategoryField, CategoryIcon } from "@/components/category";
import { CategoryManager } from "@/components/category-manager";
import { MonthSwitcher } from "@/components/month-switcher";
import { removeWithUndo, toast, useAction } from "@/components/toast";
import { Button, Dialog, Empty, Field, IconButton, Loaded, Meter, MoneyInput, PageHeader, Panel, Popover, Segmented } from "@/components/ui";
import { send, useApi } from "@/lib/client";
import { addDays, daysInMonth, monthLong, monthOf, shiftMonth, shortDay } from "@/lib/dates";
import { usd } from "@/lib/money";
import type { CategoryRow, MonthSummary } from "@/lib/totals";

type Data = { month: string; current: string; today: string; first: string; summary: MonthSummary; rows: CategoryRow[]; payPeriod: { start: string; end: string; elapsed: number } | null };

export default function Budgets() {
  const [asked, setAsked] = useState<string | null>(null);
  const { data, error } = useApi<Data>(`/api/budgets${asked ? `?month=${asked}` : ""}`);
  const [adding, setAdding] = useState(false);
  const [managing, setManaging] = useState(false);
  return (
    <>
      <PageHeader title="Budgets">
        {data && <MonthSwitcher month={data.month} onChange={setAsked} min={data.first} max={data.current} now={data.current} />}
        <Button onClick={() => setManaging(true)}><Tags size={17} aria-hidden />Categories</Button>
        <Button variant="primary" onClick={() => setAdding(true)}><Plus size={17} aria-hidden />Add budget</Button>
      </PageHeader>
      <Loaded data={data} error={error}>{(d) => <Content d={d} onAdd={() => setAdding(true)} />}</Loaded>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add a budget">{data && <BudgetForm hasPaydays={data.payPeriod !== null} onDone={() => setAdding(false)} />}</Dialog>
      <CategoryManager open={managing} onClose={() => setManaging(false)} />
    </>
  );
}

function Content({ d, onAdd }: { d: Data; onAdd: () => void }) {
  const live = d.month === d.current;
  const pace = live ? Number(d.today.slice(8)) / daysInMonth(d.month) : null;
  const budgeted = d.rows.filter((r) => r.budget > 0 && r.kind !== "investing").sort((a, b) => b.actual / b.budget - a.actual / a.budget);
  const loose = d.rows.filter((r) => !r.budget && r.kind === "spending" && (r.actual > 0 || r.lastMonth > 0));
  const investing = d.rows.filter((r) => r.kind === "investing");
  const total = budgeted.reduce((s, r) => s + r.budget, 0), spent = budgeted.reduce((s, r) => s + r.actual, 0);
  const left = total - spent, daysLeft = live ? daysInMonth(d.month) - Number(d.today.slice(8)) + 1 : 0;

  if (!budgeted.length && !investing.length && !loose.length) return (
    <Panel><Empty title="Set your first budget" action={<Button variant="primary" onClick={onAdd}>Add a budget</Button>}>Pick a category, choose an amount, and see how each month is going.</Empty></Panel>
  );
  return (
    <div className="space-y-4 lg:space-y-5">
      {budgeted.length > 0 && (
        <Panel>
          <p className="text-ink-2">{left >= 0 ? `Left in ${monthLong(d.month)}` : `Over in ${monthLong(d.month)}`}</p>
          <p className={clsx("num mt-0.5 text-3xl font-semibold tracking-tight", left < 0 && "text-bad")}>{usd(Math.abs(left))}</p>
          <div className="mt-4"><Meter label="All budgets" value={spent} max={total} pace={pace} /></div>
          <p className="num mt-3 text-ink-2">{usd(spent)} of {usd(total)} spent{live && left > 0 && <>. That leaves about {usd(left / daysLeft)} a day for the next {daysLeft === 1 ? "day" : `${daysLeft} days`}</>}.{loose.some((r) => r.actual > 0) && <> Another {usd(loose.reduce((s, r) => s + r.actual, 0))} went to categories without a budget.</>}</p>
        </Panel>
      )}
      {budgeted.length > 0 && (
        <Panel title="Your budgets" action={pace !== null ? <span className="hidden items-center gap-2 text-sm text-ink-2 sm:flex"><span aria-hidden className="inline-block h-4 w-0.5 rounded-full bg-ink-3" />An even pace for today</span> : undefined}>
          <ul className="divide-y divide-line">{budgeted.map((r) => <BudgetRow key={r.category} r={r} d={d} pace={pace} />)}</ul>
        </Panel>
      )}
      <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:gap-5">
        {loose.length > 0 && (
          <Panel title="No budget yet">
            <ul>
              {loose.map((r) => (
                <li key={r.category} className="flex items-center gap-3 py-2.5">
                  <CategoryIcon name={r.category} />
                  <div className="min-w-0 flex-1"><Link className="block truncate rounded font-medium hover:underline" href={`/transactions?category=${encodeURIComponent(r.category)}&month=${d.month}`}>{r.category}</Link><p className="num text-sm text-ink-2">{usd(r.actual)} spent, {usd(r.lastMonth)} in {monthLong(shiftMonth(d.month, -1))}</p></div>
                  {r.category !== "Uncategorized" && (
                    <Popover width={290} align="end" button="Set budget" buttonClassName="inline-flex h-9 shrink-0 items-center rounded-control bg-sunken px-3 text-sm font-medium hover:bg-line">
                      {(close) => <div className="p-2.5"><BudgetForm compact category={r.category} amount={String(Math.max(10, Math.ceil(Math.max(r.actual, r.lastMonth) / 10) * 10))} hasPaydays={d.payPeriod !== null} onDone={close} /></div>}
                    </Popover>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {investing.map((r) => (
          <Panel key={r.category} title="Investing" action={<EditBudget r={r} d={d} />}>
            <p className="num text-3xl font-semibold tracking-tight">{usd(r.actual)}</p>
            {r.budget > 0 && <div className="my-3"><Meter tone="good" label="Investing goal" value={r.actual} max={r.budget} /></div>}
            <p className="num text-ink-2">{r.budget > 0 ? (r.actual >= r.budget ? `You reached your ${usd(r.budget)} goal.` : `${usd(r.budget - r.actual)} to go to reach ${usd(r.budget)}.`) : "Set an amount to aim for each month."} It isn&apos;t counted as spending, because it&apos;s still yours.</p>
          </Panel>
        ))}
      </div>
    </div>
  );
}

function BudgetRow({ r, d, pace }: { r: CategoryRow; d: Data; pace: number | null }) {
  const live = pace !== null, p = r.period;
  const value = p ? p.spent : r.actual, max = p ? r.amount : r.budget;
  const over = value > max + 0.5, heading = live && !p && !over && r.projected > r.budget * 1.1 + 5;
  const status = over ? <span className="font-medium text-bad">{usd(value - max)} over</span> : heading ? <span className="font-medium text-warn">Heading for {usd(r.projected)}</span> : <span>{usd(max - value)} left</span>;
  return (
    <li className="py-4 first:pt-1 last:pb-0">
      <div className="flex items-center gap-3">
        <CategoryIcon name={r.category} />
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-3">
            <Link href={`/transactions?category=${encodeURIComponent(r.category)}&month=${d.month}`} className="truncate rounded font-medium hover:underline">{r.category}</Link>
            <EditBudget r={r} d={d} />
          </div>
          <Meter label={`${r.category} budget`} value={value} max={max} pace={p ? p.elapsed : pace} />
          <div className="num mt-2 flex flex-wrap justify-between gap-x-4 text-sm text-ink-2">
            {status}
            <span>{p ? `${shortDay(p.start)} to ${shortDay(addDays(p.end, -1))}. ${usd(r.actual)} this month` : r.recurring > 0 ? `Includes ${usd(r.recurring)} of bills` : r.lastMonth > 0 ? `${usd(r.lastMonth)} in ${monthLong(shiftMonth(d.month, -1))}` : ""}</span>
          </div>
        </div>
      </div>
    </li>
  );
}

function EditBudget({ r, d }: { r: CategoryRow; d: Data }) {
  const shown = r.period ? <><b className="font-medium text-ink">{usd(r.period.spent)}</b> of {usd(r.amount)} per paycheck</> : r.budget ? <><b className="font-medium text-ink">{usd(r.actual)}</b> of {usd(r.budget)}{r.mode === "paycheck" ? ` (${usd(r.amount)} per paycheck)` : ""}</> : "Set a goal";
  return (
    <Popover width={290} align="end" label={`Edit the ${r.category} budget`} button={<><span>{shown}</span><Pencil size={13} aria-hidden className="ml-2 inline-block align-[-1px] text-ink-3" /></>} buttonClassName="num -mr-2 shrink-0 rounded-lg px-2 py-1 text-sm text-ink-2 hover:bg-sunken">
      {(close) => <div className="p-2.5"><BudgetForm compact id={r.budgetId} category={r.category} amount={r.amount ? String(r.amount) : ""} mode={r.mode} hasPaydays={d.payPeriod !== null} onDone={close} /></div>}
    </Popover>
  );
}

function BudgetForm({ id, category: fixed, amount: initial = "", mode: initialMode = "monthly", compact, hasPaydays, onDone }: {
  id?: string | null; category?: string; amount?: string; mode?: "monthly" | "paycheck"; compact?: boolean; hasPaydays: boolean; onDone: () => void;
}) {
  const [category, setCategory] = useState(fixed ?? "");
  const [amount, setAmount] = useState(initial);
  const [mode, setMode] = useState(initialMode);
  const [busy, run] = useAction();
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send("POST", "/api/budgets", { category, amount, mode }))) { toast(`${category} budget saved`); onDone(); } }}>
      {!fixed && <Field label="Category">{(f) => <CategoryField id={f} value={category} onChange={setCategory} only={(c) => (c.kind === "spending" && c.name !== "Uncategorized") || c.kind === "investing" || c.kind === "cash"} />}</Field>}
      <Field label="Amount">{(f) => <MoneyInput id={f} value={amount} onChange={(e) => setAmount(e.target.value)} required autoFocus={Boolean(fixed)} className={compact ? "field-sm" : undefined} />}</Field>
      <div>
        <Segmented label="Budget period" value={mode} onChange={setMode} options={[{ value: "monthly", label: "Each month" }, { value: "paycheck", label: "Each paycheck" }]} />
        {mode === "paycheck" && !hasPaydays && <p className="mt-2 text-xs text-ink-2">No regular payday found yet, so this counts as every two weeks.</p>}
      </div>
      <div className="flex items-center justify-between">
        {id ? <IconButton label="Remove this budget" onClick={() => { onDone(); void removeWithUndo("/api/budgets", { id }, `${category} budget removed`, (b) => b); }}><Trash2 size={17} /></IconButton> : <span />}
        <Button type="submit" size={compact ? "sm" : "md"} variant="primary" busy={busy} disabled={!category}>Save</Button>
      </div>
    </form>
  );
}
