"use client";
import { Plus } from "lucide-react";
import { useState } from "react";
import { CategoryField, CategoryIcon } from "@/components/category";
import { removeWithUndo, toast, useAction } from "@/components/toast";
import { Button, Dialog, Empty, Field, Input, Loaded, MoneyInput, Note, PageHeader, Panel, Select } from "@/components/ui";
import { send, useApi } from "@/lib/client";
import { CADENCE_LABEL, CADENCES, daysBetween, relativeDay, shortDay } from "@/lib/dates";
import { usd, usdc } from "@/lib/money";
import type { Bill } from "@/lib/planning";
import type { RecurringCharge } from "@/lib/recurring";

type Data = { today: string; asOf: string; bills: Bill[]; monthly: number; yearly: number; suggestions: RecurringCharge[] };

export default function Subscriptions() {
  const { data, error } = useApi<Data>("/api/subscriptions");
  const [editing, setEditing] = useState<Bill | "new" | null>(null);
  const [busy, run] = useAction();
  const add = (list: RecurringCharge[]) => run(async () => {
    await send("POST", "/api/subscriptions", list.map(({ key, name, amount, cadence, category, next }) => ({ match: key, name, amount, cadence, category, next })));
    toast(list.length === 1 ? `${list[0].name} added` : `${list.length} subscriptions added`);
  });
  return (
    <>
      <PageHeader title="Subscriptions"><Button variant="primary" onClick={() => setEditing("new")}><Plus size={17} aria-hidden />Add subscription</Button></PageHeader>
      <Loaded data={data} error={error}>
        {(d) => (
          <div className="space-y-4 lg:space-y-5">
            {d.suggestions.length > 0 && (
              <Panel title={d.suggestions.length === 1 ? "Is this a subscription or bill?" : "Are these subscriptions or bills?"} action={d.suggestions.length > 1 ? <Button size="sm" busy={busy} onClick={() => add(d.suggestions)}>Add all {d.suggestions.length}</Button> : undefined}>
                <p className="-mt-1 mb-2 text-ink-2">These charges repeat on a regular schedule.</p>
                <ul className="divide-y divide-line">
                  {d.suggestions.map((s) => (
                    <li key={`${s.key}${s.amount}`} className="flex flex-wrap items-center gap-x-3 gap-y-2 py-3">
                      <CategoryIcon name={s.category} />
                      <div className="min-w-0 flex-1 basis-40"><p className="truncate font-medium">{s.name}</p><p className="num text-sm text-ink-2">{usdc(s.amount)} {CADENCE_LABEL[s.cadence].toLowerCase()}, charged {s.count} times</p></div>
                      <div className="flex gap-2"><Button size="sm" variant="ghost" disabled={busy} onClick={() => run(() => send("PATCH", "/api/subscriptions", { ignore: s.key }))}>No</Button><Button size="sm" variant="primary" disabled={busy} onClick={() => add([s])}>Add</Button></div>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
            {d.bills.filter((b) => b.flag).map((b) => (
              <Note key={b.id} tone="warn" title={b.flag === "price" ? `${b.name} now costs ${usdc(b.last!.amount)}` : `${b.name} may have stopped`}
                action={b.flag === "price" ? <Button size="sm" busy={busy} onClick={() => run(() => send("PATCH", "/api/subscriptions", { id: b.id, amount: b.last!.amount }))}>Update price</Button> : <Button size="sm" onClick={() => remove(b)}>Remove it</Button>}>
                {b.flag === "price" ? `You have it down as ${usdc(b.amount)}.` : `The last charge was on ${shortDay(b.last!.day)}. It's left out of your totals and forecast.`}
              </Note>
            ))}
            {d.bills.length === 0 ? <Panel><Empty title="No subscriptions yet" action={<Button variant="primary" onClick={() => setEditing("new")}>Add one</Button>}>Streaming, gym, insurance: anything that charges you on a schedule.</Empty></Panel> : (
              <Panel>
                <p className="text-ink-2">Your subscriptions cost</p>
                <p className="num mt-0.5 text-3xl font-semibold tracking-tight">{usd(d.monthly)} <span className="text-lg font-normal tracking-normal text-ink-2">a month, {usd(d.yearly)} a year</span></p>
                <ul className="mt-5 divide-y divide-line border-t border-line">
                  {d.bills.map((b) => (
                    <li key={b.id} className="py-1.5">
                      <button type="button" className="row" onClick={() => setEditing(b)} aria-label={`Edit ${b.name}`}>
                        <CategoryIcon name={b.category} />
                        <span className="min-w-0 flex-1"><span className="block truncate font-medium">{b.name}</span><span className="block text-sm text-ink-2">{CADENCE_LABEL[b.cadence]}{b.flag !== "stopped" && b.next ? `, next ${soon(b.next, d.today)}` : ""}</span></span>
                        <span className="num text-right"><span className="block font-medium">{usdc(b.amount)}</span>{b.cadence !== "monthly" && <span className="block text-sm text-ink-2">{usdc(b.monthly)} a month</span>}</span>
                      </button>
                    </li>
                  ))}
                </ul>
              </Panel>
            )}
          </div>
        )}
      </Loaded>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add a subscription" : "Edit subscription"}>{editing && <BillForm bill={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}</Dialog>
    </>
  );
}

const soon = (day: string, today: string) => { const n = daysBetween(today, day); return n < 2 ? relativeDay(day, today).toLowerCase() : `on ${shortDay(day, today)}`; };
const remove = (b: Bill) => removeWithUndo("/api/subscriptions", { id: b.id }, `${b.name} removed`, (gone) => gone);

function BillForm({ bill, onDone }: { bill: Bill | null; onDone: () => void }) {
  const [f, setF] = useState({ name: bill?.name ?? "", amount: bill ? String(bill.amount) : "", cadence: bill?.cadence ?? "monthly", category: bill?.category ?? "", next: bill?.next ?? "" });
  const [busy, run] = useAction();
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      let moved = 0;
      const body = bill ? { id: bill.id, ...f } : { ...f, category: f.category || undefined };
      if (await run(async () => { moved = (await send<{ moved?: number } | null>(bill ? "PATCH" : "POST", "/api/subscriptions", body))?.moved ?? 0; })) {
        toast(bill ? (moved > 1 ? `Saved, and moved ${moved} past charges to ${f.category}` : "Saved") : `${f.name} added`);
        onDone();
      }
    }}>
      <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={on("name")} required maxLength={80} autoFocus={!bill} placeholder="Gym" />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Amount">{(id) => <MoneyInput id={id} value={f.amount} onChange={on("amount")} required />}</Field>
        <Field label="How often">{(id) => <Select id={id} value={f.cadence} onChange={on("cadence")}>{CADENCES.map((c) => <option key={c} value={c}>{CADENCE_LABEL[c]}</option>)}</Select>}</Field>
      </div>
      <Field label="Next charge" hint={bill ? undefined : "If you leave this empty, it's worked out from past charges."}>{(id) => <Input id={id} type="date" value={f.next} onChange={on("next")} />}</Field>
      <Field label="Category" hint={bill && f.category !== bill.category ? "Its past charges will move too." : undefined}>{(id) => <CategoryField id={id} value={f.category} placeholder="Subscriptions" onChange={(category) => setF({ ...f, category })} only={(c) => c.kind !== "income" && c.kind !== "cash" && c.name !== "Uncategorized"} />}</Field>
      {bill?.last && <p className="text-sm text-ink-2">Last charged {usdc(bill.last.amount)} on {shortDay(bill.last.day)}.</p>}
      <div className="flex items-center gap-2 pt-1">
        {bill && <Button variant="ghost" className="-ml-3 !text-bad" onClick={() => { onDone(); void remove(bill); }}>Remove</Button>}
        <Button className="ml-auto" onClick={onDone}>Cancel</Button>
        <Button type="submit" variant="primary" busy={busy}>{bill ? "Save" : "Add subscription"}</Button>
      </div>
    </form>
  );
}
