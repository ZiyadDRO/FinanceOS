"use client";
import clsx from "clsx";
import { Trash2 } from "lucide-react";
import { useState } from "react";
import { send, useApi } from "@/lib/client";
import type { CashEntry } from "@/lib/cash";
import { shortDay, today } from "@/lib/dates";
import { usdc } from "@/lib/money";
import { CategoryField, CategoryIcon } from "./category";
import { toast, useAction } from "./toast";
import { Button, Dialog, Field, IconButton, Input, MoneyInput, Panel, Switch } from "./ui";

type Cash = { balance: number; shortfall: number; entries: CashEntry[] };
type Action = "spend" | "add" | "deposit";
const TITLES: Record<Action, string> = { spend: "Log cash you spent", add: "Add cash", deposit: "Deposit cash in the bank" };
const KINDS = { withdrawal: "From an ATM", spent: "Spent", added: "Added", deposited: "To the bank" };

/** Banks can't see what you do with cash, so this part is up to you. */
export function CashPanel() {
  const { data } = useApi<Cash>("/api/cash");
  const [action, setAction] = useState<Action | null>(null);
  const [busy, run] = useAction();
  if (!data) return null;
  return (
    <Panel title="Cash on hand" action={<span className="num text-lg font-semibold">{usdc(data.balance)}</span>}>
      <p className="-mt-1 text-sm text-ink-2">{data.shortfall > 0 ? `You've logged ${usdc(data.shortfall)} more than came in. Add the cash you started with.` : "ATM withdrawals show up by themselves. Log what you spend, since your bank can't see it."}</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <Button size="sm" variant="primary" onClick={() => setAction("spend")}>Log spending</Button><Button size="sm" onClick={() => setAction("add")}>Add cash</Button><Button size="sm" onClick={() => setAction("deposit")}>Deposit to bank</Button>
      </div>
      {data.entries.length > 0 && (
        <ul className="mt-4 divide-y divide-line border-t border-line">
          {data.entries.slice(0, 12).map((e) => {
            const incoming = e.kind === "withdrawal" || e.kind === "added";
            return (
              <li key={e.id} className="flex items-center gap-3 py-2.5">
                <CategoryIcon name={e.kind === "spent" ? e.category : e.kind === "deposited" ? "Transfer" : "Cash"} size={34} />
                <div className="min-w-0 flex-1"><p className="truncate font-medium">{e.name}</p><p className="truncate text-sm text-ink-2">{shortDay(e.day)} · {e.kind === "spent" ? e.category : KINDS[e.kind]}</p></div>
                <span className={clsx("num font-medium", incoming && "text-good")}>{incoming ? "+" : ""}{usdc(e.amount)}</span>
                {e.removable ? <IconButton label={`Delete ${e.name}`} disabled={busy} onClick={() => run(async () => { await send("DELETE", "/api/cash", { id: e.id }); toast(`${e.name} deleted`); })}><Trash2 size={16} /></IconButton> : <span className="w-9" />}
              </li>
            );
          })}
        </ul>
      )}
      <Dialog open={action !== null} onClose={() => setAction(null)} title={action ? TITLES[action] : ""}>{action && <CashForm action={action} onDone={() => setAction(null)} />}</Dialog>
    </Panel>
  );
}

function CashForm({ action, onDone }: { action: Action; onDone: () => void }) {
  const [f, setF] = useState({ amount: "", category: "", note: "", day: today() });
  const [income, setIncome] = useState(false);
  const [busy, run] = useAction();
  return (
    <form className="space-y-4" onSubmit={async (e) => {
      e.preventDefault();
      if (await run(() => send("POST", "/api/cash", { action, ...f, income }))) { toast(action === "spend" ? "Cash spending logged" : action === "add" ? "Cash added" : "Deposit logged"); onDone(); }
    }}>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label="Amount">{(id) => <MoneyInput id={id} value={f.amount} onChange={(e) => setF({ ...f, amount: e.target.value })} required autoFocus />}</Field>
        <Field label="Date">{(id) => <Input id={id} type="date" max={today()} value={f.day} onChange={(e) => setF({ ...f, day: e.target.value })} required />}</Field>
      </div>
      {action === "spend" && <Field label="Category">{(id) => <CategoryField id={id} value={f.category} onChange={(category) => setF({ ...f, category })} only={(c) => c.kind === "spending" && c.name !== "Uncategorized"} />}</Field>}
      <Field label="Note (optional)">{(id) => <Input id={id} value={f.note} maxLength={80} placeholder={action === "spend" ? "Farmers market" : action === "add" ? "Birthday money" : ""} onChange={(e) => setF({ ...f, note: e.target.value })} />}</Field>
      {action === "add" && <Switch label="This is income" hint="Tips or paid work. Turn off for cash you already had." checked={income} onChange={setIncome} />}
      <div className="flex justify-end gap-2 pt-1"><Button onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" busy={busy} disabled={action === "spend" && !f.category}>Save</Button></div>
    </form>
  );
}
