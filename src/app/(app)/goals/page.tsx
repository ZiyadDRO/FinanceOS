"use client";
import { Check, Pencil, Plus, Trash2 } from "lucide-react";
import { useState } from "react";
import { removeWithUndo, toast, useAction } from "@/components/toast";
import { Button, Dialog, Empty, Field, IconButton, Input, Loaded, Meter, MoneyInput, PageHeader, Panel, Popover } from "@/components/ui";
import { send, useApi } from "@/lib/client";
import { monthName, monthOf, shortDay, today } from "@/lib/dates";
import { percent, usd } from "@/lib/money";

type Goal = { id: string; name: string; target: number; saved: number; monthly: number | null; by: string | null; left: number; progress: number; doneBy: string | null; needed: number | null };

export default function Goals() {
  const { data, error } = useApi<{ goals: Goal[] }>("/api/goals");
  const [editing, setEditing] = useState<Goal | "new" | null>(null);
  return (
    <>
      <PageHeader title="Goals"><Button variant="primary" onClick={() => setEditing("new")}><Plus size={17} aria-hidden />Add goal</Button></PageHeader>
      <Loaded data={data} error={error}>
        {({ goals }) => goals.length === 0 ? (
          <Panel><Empty title="What are you saving for?" action={<Button variant="primary" onClick={() => setEditing("new")}>Add your first goal</Button>}>An emergency fund, a trip, a down payment. Set an amount and see when you&apos;ll get there.</Empty></Panel>
        ) : <div className="grid grid-cols-1 gap-4 md:grid-cols-2 lg:gap-5">{goals.map((g) => <GoalPanel key={g.id} g={g} onEdit={() => setEditing(g)} />)}</div>}
      </Loaded>
      <Dialog open={editing !== null} onClose={() => setEditing(null)} title={editing === "new" ? "Add a goal" : "Edit goal"}>{editing && <GoalForm goal={editing === "new" ? null : editing} onDone={() => setEditing(null)} />}</Dialog>
    </>
  );
}

/** What it takes to get there, in one sentence. */
function outlook(g: Goal): string {
  if (g.left <= 0) return "You did it.";
  const pace = g.monthly && g.doneBy ? `At ${usd(g.monthly)} a month you'll get there in ${monthName(monthOf(g.doneBy))}.` : "";
  if (g.by && g.by <= today()) return `The date you set, ${shortDay(g.by)}, has passed. ${pace}`.trim();
  if (g.by && g.needed && (!g.monthly || g.needed > g.monthly + 0.5)) return `${pace} Save ${usd(Math.ceil(g.needed))} a month to make it by ${shortDay(g.by)}.`.trim();
  if (g.by && g.monthly) return `${pace} That's in time for ${shortDay(g.by)}.`;
  return pace || "Set a monthly amount to see when you'll get there.";
}

function GoalPanel({ g, onEdit }: { g: Goal; onEdit: () => void }) {
  const [amount, setAmount] = useState("");
  const [busy, run] = useAction();
  const done = g.left <= 0;
  const change = (sign: 1 | -1, close: () => void) => run(async () => {
    const n = Number(amount.replace(/[$,\s]/g, ""));
    if (!(n > 0)) throw new Error("Type an amount first.");
    await send("PATCH", "/api/goals", { id: g.id, add: String(n * sign) });
    setAmount(""); close(); toast(sign > 0 ? `${usd(n)} added to ${g.name}` : `${usd(n)} taken out of ${g.name}`);
  });
  return (
    <Panel title={g.name} action={<span className="-mr-2 flex"><IconButton label={`Edit ${g.name}`} onClick={onEdit}><Pencil size={16} /></IconButton><IconButton label={`Delete ${g.name}`} onClick={() => removeWithUndo("/api/goals", { id: g.id }, `${g.name} deleted`, () => ({ name: g.name, target: g.target, saved: g.saved, monthly: g.monthly, by: g.by }))}><Trash2 size={16} /></IconButton></span>}>
      <p className="num text-3xl font-semibold tracking-tight">{usd(g.saved)} <span className="text-lg font-normal tracking-normal text-ink-2">of {usd(g.target)}</span></p>
      <div className="my-4"><Meter tone="good" label={`${g.name} progress`} value={g.saved} max={g.target} /></div>
      <p className="min-h-[44px] text-ink-2">{done ? <span className="inline-flex items-center gap-1.5 font-medium text-good"><Check size={17} aria-hidden />{outlook(g)}</span> : <>{percent(g.progress)} there. {outlook(g)}</>}</p>
      <div className="mt-4">
        <Popover width={250} button={done ? "Change amount" : "Add money"} buttonClassName="inline-flex h-9 items-center rounded-control bg-sunken px-3 text-sm font-medium hover:bg-line">
          {(close) => (
            <form className="space-y-3 p-2.5" onSubmit={(e) => { e.preventDefault(); void change(1, close); }}>
              <Field label="Amount" hint="This only updates your goal. No money is moved.">{(id) => <MoneyInput id={id} className="field-sm" autoFocus value={amount} onChange={(e) => setAmount(e.target.value)} />}</Field>
              <div className="flex gap-2"><Button type="submit" size="sm" variant="primary" busy={busy} className="flex-1">Add</Button><Button size="sm" className="flex-1" disabled={busy} onClick={() => change(-1, close)}>Take out</Button></div>
            </form>
          )}
        </Popover>
      </div>
    </Panel>
  );
}

function GoalForm({ goal, onDone }: { goal: Goal | null; onDone: () => void }) {
  const text = (n: number | null | undefined) => (n ? String(n) : "");
  const [f, setF] = useState({ name: goal?.name ?? "", target: text(goal?.target), saved: text(goal?.saved), monthly: text(goal?.monthly), by: goal?.by ?? "" });
  const [busy, run] = useAction();
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement>) => setF({ ...f, [k]: e.target.value });
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send(goal ? "PATCH" : "POST", "/api/goals", { id: goal?.id, ...f }))) { toast(goal ? "Goal updated" : `${f.name} added`); onDone(); } }}>
      <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={on("name")} required maxLength={80} autoFocus={!goal} placeholder="Emergency fund" />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Target">{(id) => <MoneyInput id={id} value={f.target} onChange={on("target")} required />}</Field>
        <Field label="Saved so far">{(id) => <MoneyInput id={id} value={f.saved} onChange={on("saved")} />}</Field>
        <Field label="Each month (optional)">{(id) => <MoneyInput id={id} value={f.monthly} onChange={on("monthly")} />}</Field>
        <Field label="Target date (optional)">{(id) => <Input id={id} type="date" value={f.by} onChange={on("by")} />}</Field>
      </div>
      <div className="flex justify-end gap-2 pt-1"><Button onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>{goal ? "Save" : "Add goal"}</Button></div>
    </form>
  );
}
