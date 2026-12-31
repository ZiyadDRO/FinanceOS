"use client";
import clsx from "clsx";
import { Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { MonthSwitcher } from "@/components/month-switcher";
import { removeWithUndo, toast, useAction } from "@/components/toast";
import { EVENT_LOOK, eventAmount, UpcomingList } from "@/components/upcoming";
import { Button, Confirm, Dialog, Field, IconButton, Input, Loaded, Menu, MoneyInput, PageHeader, Panel, Select } from "@/components/ui";
import { send, useApi } from "@/lib/client";
import { addDays, CADENCE_LABEL, CADENCES, fullDay, monthOf, relativeDay, today as todayIs } from "@/lib/dates";
import { usd, usdc } from "@/lib/money";
import type { EventType, Upcoming } from "@/lib/planning";

type Data = { month: string; today: string; from: string; to: string; days: Record<string, { spent: number; received: number }>; events: Upcoming[]; next: Upcoming[] };
const WEEK = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];

export default function Calendar() {
  const [month, setMonth] = useState<string | null>(null);
  const [day, setDay] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const [clearing, setClearing] = useState(false);
  const [busy, run] = useAction();
  const { data, error } = useApi<Data>(`/api/calendar${month ? `?month=${month}` : ""}`);
  return (
    <>
      <PageHeader title="Calendar">
        {data && <MonthSwitcher month={month ?? data.month} onChange={setMonth} now={monthOf(data.today)} />}
        <Button variant="primary" onClick={() => setAdding(data?.today ?? todayIs())}><Plus size={17} aria-hidden />Add event</Button>
      </PageHeader>
      <Loaded data={data} error={error}>
        {(d) => (
          <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-[minmax(0,1fr)_330px] lg:gap-5">
            <Grid d={d} onOpen={setDay} />
            <Panel title="Next 60 days" action={<span className="-my-2 -mr-2"><Menu label="Calendar options" button={<span aria-hidden className="text-lg leading-none">⋯</span>} items={[{ label: "Delete events you added", icon: <Trash2 size={16} />, danger: true, onSelect: () => setClearing(true) }]} /></span>}>
              <UpcomingList items={d.next.slice(0, 14)} today={d.today} empty="Nothing planned. Add a bill, a payday or something you're saving for."
                action={(e) => e.eventId ? <IconButton label={`Delete ${e.title}`} className="-mr-2" onClick={() => removeEvent(e)}><Trash2 size={16} /></IconButton> : null} />
            </Panel>
            <Dialog open={day !== null} onClose={() => setDay(null)} title={day ? relativeDay(day, d.today) : ""}>{day && <DayView day={day} d={d} onAdd={() => { setAdding(day); setDay(null); }} />}</Dialog>
          </div>
        )}
      </Loaded>
      <Dialog open={adding !== null} onClose={() => setAdding(null)} title="Add to your calendar">{adding && <EventForm day={adding} onDone={(added) => { setAdding(null); if (added) setMonth(monthOf(added)); }} />}</Dialog>
      <Confirm open={clearing} onClose={() => setClearing(false)} title="Delete every event you added?" action="Delete them" busy={busy}
        onConfirm={() => run(async () => { const { removed } = await send<{ removed: number }>("DELETE", "/api/calendar", { all: true }); setClearing(false); toast(removed ? `${removed} event${removed === 1 ? "" : "s"} deleted` : "You hadn't added any events"); })}>
        Paydays and subscriptions stay, because they come from your transactions.
      </Confirm>
    </>
  );
}

const removeEvent = (e: Upcoming) => removeWithUndo("/api/calendar", { id: e.eventId }, `${e.title} deleted`, () => ({ title: e.title, day: e.day, type: e.type, amount: e.amount === null ? null : Math.abs(e.amount) }));

function Grid({ d, onOpen }: { d: Data; onOpen: (day: string) => void }) {
  const days: string[] = [];
  for (let x = d.from; x <= d.to; x = addDays(x, 1)) days.push(x);
  const byDay = new Map<string, Upcoming[]>();
  for (const e of d.events) byDay.set(e.day, [...(byDay.get(e.day) ?? []), e]);
  return (
    <Panel className="!p-2 sm:!p-4">
      <div className="grid grid-cols-7 pb-1 text-center text-sm text-ink-2">{WEEK.map((w) => <span key={w}><span className="sm:hidden">{w[0]}</span><span className="hidden sm:inline">{w}</span></span>)}</div>
      <ul className="grid grid-cols-7 gap-px overflow-hidden rounded-2xl border border-line bg-line">
        {days.map((day) => {
          const events = byDay.get(day) ?? [], inMonth = monthOf(day) === d.month, isToday = day === d.today, spent = d.days[day]?.spent ?? 0;
          const label = [fullDay(day), ...events.map((e) => `${e.title} ${eventAmount(e)}`), spent > 0 && `${usdc(spent)} spent`].filter(Boolean).join(", ");
          return (
            <li key={day} className={clsx("min-h-[62px] sm:min-h-[104px]", inMonth ? "bg-panel" : "bg-bg")}>
              <button type="button" aria-label={label} onClick={() => onOpen(day)} className="flex h-full w-full flex-col p-1 text-left hover:bg-sunken/60 focus-visible:!outline-offset-[-2px] sm:p-1.5">
                <span className={clsx("num inline-flex h-7 w-7 items-center justify-center self-center rounded-full text-sm sm:self-start", isToday ? "bg-accent-fill font-semibold text-white" : inMonth ? "text-ink" : "text-ink-3")}>{Number(day.slice(8))}</span>
                <span className="mt-0.5 hidden w-full space-y-0.5 sm:block">
                  {events.slice(0, 2).map((e) => (
                    <span key={e.id} className={clsx("block truncate rounded-md px-1.5 py-0.5 text-xs font-medium", e.type === "payday" ? "bg-good-soft text-good" : "bg-accent-soft text-accent")}>{e.type === "payday" && e.predicted ? "Payday" : e.title}</span>
                  ))}
                  {events.length > 2 && <span className="block px-1.5 text-xs text-ink-2">{events.length - 2} more</span>}
                </span>
                <span className="mt-1 flex justify-center gap-1 self-center sm:hidden" aria-hidden>{events.slice(0, 3).map((e) => <span key={e.id} className={clsx("h-1.5 w-1.5 rounded-full", e.type === "payday" ? "bg-good" : "bg-accent")} />)}</span>
                {spent > 0 && <span className="num mt-auto hidden px-1.5 pt-1 text-xs text-ink-2 sm:block">{usd(Math.max(1, spent))} spent</span>}
              </button>
            </li>
          );
        })}
      </ul>
    </Panel>
  );
}

function DayView({ day, d, onAdd }: { day: string; d: Data; onAdd: () => void }) {
  const events = d.events.filter((e) => e.day === day), money = d.days[day];
  return (
    <div>
      {events.length > 0 && (
        <ul className="divide-y divide-line">
          {events.map((e) => {
            const { icon: Icon, label } = EVENT_LOOK[e.type];
            return (
              <li key={e.id} className="flex items-center gap-3 py-3">
                <span className={clsx("inline-flex h-[38px] w-[38px] items-center justify-center rounded-[30%]", e.type === "payday" ? "bg-good-soft text-good" : "bg-accent-soft text-accent")}><Icon size={18} aria-hidden /></span>
                <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.title}</p><p className="text-sm text-ink-2">{label}{e.predicted ? ", expected from past paychecks" : ""}</p></div>
                <span className="num font-medium">{eventAmount(e)}</span>
                {e.eventId && <IconButton label={`Delete ${e.title}`} onClick={() => removeEvent(e)}><Trash2 size={16} /></IconButton>}
              </li>
            );
          })}
        </ul>
      )}
      {money && (money.spent !== 0 || money.received !== 0) && <p className="num py-3 text-ink-2">{[money.spent > 0 && `You spent ${usdc(money.spent)}`, money.spent < 0 && `You got back ${usdc(-money.spent)}`, money.received > 0 && `${money.spent ? "received" : "You received"} ${usdc(money.received)}`].filter(Boolean).join(" and ")}.</p>}
      {!events.length && !money && <p className="py-3 text-ink-2">Nothing on this day.</p>}
      <div className="mt-3 flex justify-end"><Button variant="primary" onClick={onAdd}><Plus size={17} aria-hidden />Add event</Button></div>
    </div>
  );
}

function EventForm({ day, onDone }: { day: string; onDone: (added?: string) => void }) {
  const [f, setF] = useState({ title: "", day, amount: "", type: "purchase" as EventType, repeats: "never" });
  const [busy, run] = useAction();
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const repeats = f.type !== "payday" && f.type !== "goal";
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      let bill = false;
      if (await run(async () => { bill = (await send<{ bill: boolean }>("POST", "/api/calendar", { ...f, repeats: repeats ? f.repeats : "never" })).bill; })) { toast(bill ? `${f.title} added to your subscriptions` : `${f.title} added`); onDone(f.day); }
    }}>
      <Field label="What is it?">{(id) => <Select id={id} value={f.type} onChange={on("type")}>{(Object.keys(EVENT_LOOK) as EventType[]).filter((t) => t !== "subscription").map((t) => <option key={t} value={t}>{EVENT_LOOK[t].label}</option>)}</Select>}</Field>
      <Field label="Name">{(id) => <Input id={id} value={f.title} onChange={on("title")} required maxLength={80} autoFocus placeholder={f.type === "rent" ? "Rent" : f.type === "payday" ? "Paycheck" : "New tires"} />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Date">{(id) => <Input id={id} type="date" value={f.day} onChange={on("day")} required />}</Field>
        <Field label={repeats && f.repeats !== "never" ? "Amount" : "Amount (optional)"}>{(id) => <MoneyInput id={id} value={f.amount} onChange={on("amount")} required={repeats && f.repeats !== "never"} />}</Field>
      </div>
      {repeats && <Field label="Repeats" hint={f.repeats !== "never" ? "It will be kept with your subscriptions and counted in your forecast." : undefined}>{(id) => <Select id={id} value={f.repeats} onChange={on("repeats")}><option value="never">Doesn&apos;t repeat</option>{CADENCES.map((c) => <option key={c} value={c}>{CADENCE_LABEL[c]}</option>)}</Select>}</Field>}
      <div className="flex justify-end gap-2 pt-1"><Button onClick={() => onDone()}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Add event</Button></div>
    </form>
  );
}
