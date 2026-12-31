"use client";
import clsx from "clsx";
import { Banknote, CreditCard, HandCoins, Landmark, Link2, Pencil, Plus, Trash2, TrendingUp, Wallet, type LucideIcon } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { useBankLink } from "@/components/bank-link";
import { CashPanel } from "@/components/cash";
import { toast, useAction } from "@/components/toast";
import { Button, Confirm, Dialog, Disclosure, Field, IconButton, Input, Loaded, Menu, Meter, MoneyInput, Note, PageHeader, Panel, Popover, Select } from "@/components/ui";
import { send, useApi } from "@/lib/client";
import { timeAgo } from "@/lib/dates";
import { percent, usd, usdc } from "@/lib/money";
import type { SyncStatus } from "@/lib/sync-status";
import { withBank } from "@/lib/merchant";

type Holding = { id: string; symbol: string; name: string | null; quantity: number; price: number; value: number };
type Account = {
  id: string; label: string; institution: string; mask: string | null; type: string; subtype: string | null; source: string;
  balance: number; effective: number; available: number | null; limit: number | null; lastSyncedAt: string | null; transactions: number;
  holdings: Holding[]; connection: { id: string; reconnect: boolean; problem: string | null } | null;
};
type Data = { sync: SyncStatus; accounts: Account[]; totals: { cash: number; clearing: number; available: number; investments: number; otherAssets: number; cardDebt: number; cardCredit: number; loans: number; netWorth: number; creditLimit: number } };

const GROUPS: { type: string; title: string; icon: LucideIcon; total: (t: Data["totals"]) => number }[] = [
  { type: "depository", title: "Cash", icon: Landmark, total: (t) => t.available },
  { type: "investment", title: "Investments", icon: TrendingUp, total: (t) => t.investments },
  { type: "credit", title: "Cards", icon: CreditCard, total: (t) => t.cardCredit - t.cardDebt },
  { type: "loan", title: "Loans", icon: HandCoins, total: (t) => -t.loans },
  { type: "other", title: "Other", icon: Wallet, total: (t) => t.otherAssets },
];
const isCash = (a: Account) => a.source === "manual" && a.subtype === "cash";

export default function Accounts() {
  const { data, error } = useApi<Data>("/api/accounts");
  const [adding, setAdding] = useState(false);
  const bank = useBankLink();
  return (
    <>
      <PageHeader title="Accounts">
        <Button onClick={() => setAdding(true)}><Plus size={17} aria-hidden />Add by hand</Button>
        {data?.sync.configured.plaid && <Button variant="primary" busy={bank.busy} onClick={() => bank.connect()}><Link2 size={17} aria-hidden />Connect a bank</Button>}
      </PageHeader>
      <Loaded data={data} error={error}>
        {(d) => (
          <div className="space-y-4 lg:space-y-5">
            {!d.sync.configured.plaid && <Note tone="info" title="Bank connections aren't set up">To connect a bank, add your Plaid keys to the .env file and start FinanceOS again. The README explains how. You can also add accounts by hand.</Note>}
            {d.sync.problems.map((p) => (
              <Note key={p.id} tone={p.reconnect ? "bad" : "warn"} title={p.reconnect ? `${p.institution} needs you to sign in again` : `${p.institution} didn't sync last time`}
                action={p.reconnect && <Button size="sm" variant="primary" busy={bank.busy} onClick={() => bank.connect(p.id)}>Sign in</Button>}>{p.reconnect ? "Its numbers won't update until you do." : p.message}</Note>
            ))}
            <div className="grid grid-cols-1 items-start gap-4 lg:grid-cols-2 lg:gap-5">
              <div className="space-y-4 lg:space-y-5">
                {["depository", "investment", "loan", "other"].map((t) => <Group key={t} type={t} data={d} bank={bank} />)}
                <CashPanel />
              </div>
              <Group type="credit" data={d} bank={bank} />
            </div>
          </div>
        )}
      </Loaded>
      <Dialog open={adding} onClose={() => setAdding(false)} title="Add an account by hand"><AddForm onDone={() => setAdding(false)} /></Dialog>
      {bank.dialog}
    </>
  );
}

function Group({ type, data, bank }: { type: string; data: Data; bank: ReturnType<typeof useBankLink> }) {
  const group = GROUPS.find((g) => g.type === type)!;
  const list = data.accounts.filter((a) => !isCash(a) && (a.type === type || (type === "other" && !GROUPS.some((g) => g.type === a.type)))).sort((a, b) => Math.abs(b.balance) - Math.abs(a.balance));
  if (!list.length) return null;
  const { totals: t } = data, total = group.total(t);
  return (
    <Panel title={group.title} action={<span className={clsx("num text-lg font-semibold", total < 0 && type === "depository" && "text-bad")}>{usd(total)}</span>}>
      {type === "credit" && t.creditLimit > 0 && <p className="-mt-1 mb-3 text-sm text-ink-2">Using {percent(t.cardDebt / t.creditLimit)} of {usd(t.creditLimit)} in known limits</p>}
      {type === "depository" && t.clearing > 0 && <p className="-mt-1 mb-3 text-sm text-ink-2">After {usd(t.clearing)} that&apos;s still clearing</p>}
      <ul className="divide-y divide-line">{list.map((a) => <Row key={a.id} a={a} icon={group.icon} bank={bank} />)}</ul>
    </Panel>
  );
}

function Row({ a, icon: Icon, bank }: { a: Account; icon: LucideIcon; bank: ReturnType<typeof useBankLink> }) {
  const [dialog, setDialog] = useState<"rename" | "balance" | "remove" | null>(null);
  const [value, setValue] = useState("");
  const [busy, run] = useAction();
  const name = withBank({ institution: a.institution, name: a.label });
  const manual = a.source === "manual";
  const updated = a.lastSyncedAt ? `${manual ? "Edited" : "Updated"} ${timeAgo(a.lastSyncedAt)}` : manual ? "Updated by you" : "";
  const settling = a.type === "credit" && Math.abs(a.effective - a.balance) > 0.005;
  const start = (d: "rename" | "balance") => { setValue(d === "rename" ? a.label : String(a.balance)); setDialog(d); };
  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    if (await run(() => send("PATCH", "/api/accounts", dialog === "rename" ? { id: a.id, name: value } : { id: a.id, balance: value }))) { setDialog(null); toast(dialog === "rename" ? "Renamed" : "Balance updated"); }
  };
  return (
    <li className="py-3.5 first:pt-1 last:pb-0">
      <div className="flex items-center gap-3">
        <span className="inline-flex h-[38px] w-[38px] shrink-0 items-center justify-center rounded-[30%] bg-sunken text-ink-2"><Icon size={18} aria-hidden /></span>
        <div className="min-w-0 flex-1">
          <p className="line-clamp-2 font-medium">{a.transactions > 0 ? <Link href={`/transactions?account=${a.id}`} className="rounded hover:underline">{name}</Link> : name}</p>
          <p className="text-sm text-ink-2 sm:truncate">{a.mask && `Ending ${a.mask}`}{updated && <span className={a.mask ? "max-sm:hidden" : undefined}>{a.mask && " · "}{updated}</span>}</p>
        </div>
        <div className="text-right"><p className="num font-medium">{usdc(a.balance)}</p>{settling && <p className="num text-sm text-ink-2">{usdc(a.effective)} once paid</p>}</div>
        <Menu label={`Options for ${name}`} button={<span aria-hidden className="text-lg leading-none">⋯</span>} items={[
          { label: "Rename", icon: <Pencil size={16} />, onSelect: () => start("rename") },
          ...(manual ? [{ label: "Update balance", icon: <Banknote size={16} />, onSelect: () => start("balance") }] : []),
          ...(a.connection ? [{ label: "Sign in to bank again", icon: <Link2 size={16} />, onSelect: () => void bank.connect(a.connection!.id) }] : []),
          { label: "Remove", icon: <Trash2 size={16} />, danger: true, onSelect: () => setDialog("remove") },
        ]} />
      </div>
      {a.type === "credit" && a.limit ? <div className="mt-2.5 pl-[50px] pr-12"><Meter label={`${name} limit used`} value={Math.max(0, a.balance)} max={a.limit} /><p className="mt-1.5 text-xs text-ink-2">{usd(a.limit - Math.max(0, a.balance))} of {usd(a.limit)} free</p></div> : null}
      {a.holdings.length > 0 && <div className="mt-2 pl-[50px]"><Disclosure summary={`${a.holdings.length} holding${a.holdings.length === 1 ? "" : "s"}${a.holdings.some((h) => !h.price) ? ", some need a price" : ""}`}><Holdings list={a.holdings} total={a.balance} synced={a.source === "kraken"} /></Disclosure></div>}

      <Dialog open={dialog === "rename" || dialog === "balance"} onClose={() => setDialog(null)} title={dialog === "rename" ? "Rename account" : "Update balance"}>
        <form onSubmit={save} className="space-y-5">
          <Field label={dialog === "rename" ? "Name" : a.type === "credit" || a.type === "loan" ? "Amount owed" : "Balance"}>{(id) => dialog === "rename" ? <Input id={id} value={value} onChange={(e) => setValue(e.target.value)} maxLength={80} autoFocus /> : <MoneyInput id={id} value={value} onChange={(e) => setValue(e.target.value)} autoFocus />}</Field>
          <div className="flex justify-end gap-2"><Button onClick={() => setDialog(null)}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Save</Button></div>
        </form>
      </Dialog>
      <Confirm open={dialog === "remove"} onClose={() => setDialog(null)} title={`Remove ${name}?`} action="Remove account" busy={busy} onConfirm={() => run(async () => { await send("DELETE", "/api/accounts", { id: a.id }); setDialog(null); toast(`${name} removed`); })}>
        {a.transactions > 0 ? `This also deletes its ${a.transactions} transactions from FinanceOS, including the categories and notes you gave them.` : "It has no transactions."} Nothing changes at your bank.
      </Confirm>
    </li>
  );
}

function Holdings({ list, total, synced }: { list: Holding[]; total: number; synced: boolean }) {
  return (
    <ul className="mt-2 space-y-3 rounded-xl bg-sunken p-3.5 text-sm">
      {list.map((h) => (
        <li key={h.id} className="flex items-center gap-3">
          <div className="min-w-0 flex-1"><p className="truncate font-medium">{h.name || h.symbol}</p><p className="num text-ink-2">{h.quantity.toLocaleString("en-US", { maximumFractionDigits: 6 })} {h.symbol}</p></div>
          <PriceEditor h={h} synced={synced} />
          <div className="w-[76px] text-right"><p className="num font-medium">{usdc(h.value)}</p><p className="num text-ink-2">{total > 0 ? percent(h.value / total) : ""}</p></div>
        </li>
      ))}
    </ul>
  );
}

const priceText = (n: number) => n.toLocaleString("en-US", { style: "currency", currency: "USD", maximumFractionDigits: n > 0 && n < 1 ? 6 : 2 });

function PriceEditor({ h, synced }: { h: Holding; synced: boolean }) {
  const [price, setPrice] = useState(String(h.price || ""));
  const [busy, run] = useAction();
  return (
    <Popover width={250} align="end" label={`Change the price of ${h.name || h.symbol}`} buttonClassName={clsx("num rounded-lg px-2 py-1 hover:bg-line", h.price ? "text-ink-2" : "bg-warn-soft font-medium text-warn")} button={h.price ? priceText(h.price) : "Set price"}>
      {(close) => (
        <form className="space-y-3 p-2.5" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send("PATCH", "/api/holdings", { id: h.id, price }))) close(); }}>
          <Field label="Price each" hint={synced ? "The next sync replaces this if Kraken has a price." : undefined}>{(id) => <MoneyInput id={id} value={price} onChange={(e) => setPrice(e.target.value)} autoFocus className="field-sm" />}</Field>
          <div className="flex items-center justify-between"><IconButton label="Remove this holding" onClick={() => run(async () => { await send("DELETE", "/api/holdings", { id: h.id }); close(); toast(`${h.name || h.symbol} removed`); })}><Trash2 size={16} /></IconButton><Button type="submit" size="sm" variant="primary" busy={busy}>Save</Button></div>
        </form>
      )}
    </Popover>
  );
}

function AddForm({ onDone }: { onDone: () => void }) {
  const [f, setF] = useState({ type: "depository", subtype: "checking", name: "", institution: "", balance: "", limit: "" });
  const [busy, run] = useAction();
  const on = (k: keyof typeof f) => (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) => setF({ ...f, [k]: e.target.value });
  const debt = f.type === "credit" || f.type === "loan";
  return (
    <form className="space-y-4" onSubmit={async (e) => { e.preventDefault(); if (await run(() => send("POST", "/api/accounts", f))) { toast(`${f.name} added`); onDone(); } }}>
      <Field label="Type">{(id) => <Select id={id} value={f.type} onChange={on("type")}><option value="depository">Bank account</option><option value="credit">Credit card</option><option value="investment">Investment or retirement</option><option value="loan">Loan or mortgage</option><option value="other">Something else, like a car or a house</option></Select>}</Field>
      {f.type === "depository" && <Field label="Kind">{(id) => <Select id={id} value={f.subtype} onChange={on("subtype")}><option value="checking">Checking</option><option value="savings">Savings</option></Select>}</Field>}
      <Field label="Name">{(id) => <Input id={id} value={f.name} onChange={on("name")} required maxLength={80} placeholder={f.type === "loan" ? "Car loan" : f.type === "other" ? "Car" : "Savings"} />}</Field>
      <Field label="Bank or company (optional)">{(id) => <Input id={id} value={f.institution} onChange={on("institution")} maxLength={80} />}</Field>
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
        <Field label={debt ? "Amount owed" : "Balance"}>{(id) => <MoneyInput id={id} value={f.balance} onChange={on("balance")} required />}</Field>
        {f.type === "credit" && <Field label="Limit (optional)">{(id) => <MoneyInput id={id} value={f.limit} onChange={on("limit")} />}</Field>}
      </div>
      <p className="text-sm text-ink-2">You keep this balance up to date yourself.</p>
      <div className="flex justify-end gap-2 pt-1"><Button onClick={onDone}>Cancel</Button><Button type="submit" variant="primary" busy={busy}>Add account</Button></div>
    </form>
  );
}
