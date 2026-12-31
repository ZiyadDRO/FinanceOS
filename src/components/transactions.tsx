"use client";
import clsx from "clsx";
import { ChevronDown, NotebookPen } from "lucide-react";
import { useState } from "react";
import { send } from "@/lib/client";
import type { Txn } from "@/lib/data";
import { fullDay, relativeDay, shortDay } from "@/lib/dates";
import { usdc } from "@/lib/money";
import type { Undo } from "@/lib/recategorize-actions";
import { hasBank, withBank } from "@/lib/merchant";
import { CategoryIcon, CategoryList } from "./category";
import { toast, toastError, useAction } from "./toast";
import { Button, Dialog, Popover, Switch, Textarea } from "./ui";

export type ListedTxn = Txn & { similar?: number };

export async function recategorize(t: { id: string; name: string }, category: string, everywhere: boolean) {
  try {
    const { count, undo } = await send<{ count: number; undo: Undo }>("PATCH", "/api/transactions", { id: t.id, category, everywhere });
    toast(everywhere ? `${t.name} now goes to ${category}${count > 1 ? ` (${count} transactions)` : ""}` : `Moved to ${category}`,
      { label: "Undo", run: () => send("POST", "/api/transactions/restore", undo) });
  } catch (e) { toastError(e); }
}

/** Pick a category, for one transaction or for everything from that merchant. */
export function CategoryMenu({ t, className, children }: { t: ListedTxn; className?: string; children: React.ReactNode }) {
  const several = (t.similar ?? 1) > 1;
  const [everywhere, setEverywhere] = useState(true);
  return (
    <Popover button={children} label={`Category: ${t.category}. Change`} width={288} align="end" buttonClassName={className}>
      {(close) => (
        <CategoryList value={t.category} onPick={(c) => { close(); if (c !== t.category) void recategorize(t, c, everywhere); }}
          footer={several && (
            <label className="mt-1.5 flex cursor-pointer items-start gap-2.5 border-t border-line px-2 pb-1 pt-3 text-sm">
              <input type="checkbox" checked={everywhere} onChange={(e) => setEverywhere(e.target.checked)} className="mt-0.5 h-4 w-4 accent-[rgb(var(--accent-fill))]" />
              <span>All {t.similar} from {t.name}, and future ones</span>
            </label>
          )} />
      )}
    </Popover>
  );
}

/** Money in is green with a plus. Moves between your own accounts are quiet. */
export function TxnAmount({ t, className }: { t: Pick<Txn, "amount" | "flow" | "excluded">; className?: string }) {
  const incoming = t.amount < 0, moved = t.flow === "transfer";
  return <span className={clsx("num whitespace-nowrap font-medium", moved ? "text-ink-2" : incoming && "text-good", t.excluded && "line-through", className)}>{incoming ? "+" : ""}{usdc(Math.abs(t.amount))}</span>;
}

export function TransactionList({ items, groupByDay = false, showCategory = true }: { items: ListedTxn[]; groupByDay?: boolean; showCategory?: boolean }) {
  const [openId, setOpenId] = useState<string | null>(null);
  const [last, setLast] = useState<ListedTxn | null>(null);
  const open = items.find((t) => t.id === openId) ?? (openId ? last : null);
  const days: { day: string; list: ListedTxn[] }[] = [];
  for (const t of items) {
    if (days.at(-1)?.day !== t.day) days.push({ day: t.day, list: [] });
    days.at(-1)!.list.push(t);
  }
  const row = (t: ListedTxn) => <Row key={t.id} t={t} showDay={!groupByDay} showCategory={showCategory} onOpen={() => { setOpenId(t.id); setLast(t); }} />;
  return (
    <>
      {groupByDay ? days.map(({ day, list }) => (
        <section key={day} className="mt-5 first:mt-0">
          <h2 className="mb-1 text-sm text-ink-2">{relativeDay(day)}</h2>
          <ul>{list.map(row)}</ul>
        </section>
      )) : <ul>{items.map(row)}</ul>}
      <Dialog side open={open !== null} onClose={() => setOpenId(null)} title={open?.name ?? ""}>{open && <Details key={open.id} t={open} onClose={() => setOpenId(null)} />}</Dialog>
    </>
  );
}

function Row({ t, showDay, showCategory, onOpen }: { t: ListedTxn; showDay: boolean; showCategory: boolean; onOpen: () => void }) {
  const about = [t.pending ? "Pending" : null, showDay ? shortDay(t.day) : null, t.excluded ? "Not counted" : null, hasBank(t.account.institution) ? t.account.institution : t.account.name].filter(Boolean).join(" · ");
  return (
    <li className="row relative transition-colors hover:bg-sunken/70">
      <CategoryIcon name={t.category} />
      <div className="min-w-0 flex-1">
        <button type="button" onClick={onOpen} className="block max-w-full truncate text-left font-medium after:absolute after:inset-0 after:rounded-xl focus-visible:!outline-none focus-visible:after:outline focus-visible:after:outline-2 focus-visible:after:outline-accent">{t.name}</button>
        <p className="flex items-center gap-1.5 text-sm text-ink-2"><span className="truncate">{about}</span>{t.notes && <NotebookPen size={13} className="shrink-0" aria-label="Has a note" />}</p>
      </div>
      {showCategory && (
        <CategoryMenu t={t} className={clsx("relative z-10 hidden max-w-[180px] items-center gap-1 rounded-lg px-2.5 py-1 text-sm hover:bg-line sm:inline-flex", t.category === "Uncategorized" ? "font-medium text-accent" : "text-ink-2")}>
          <span className="truncate">{t.category === "Uncategorized" ? "Choose category" : t.category}</span><ChevronDown size={14} className="shrink-0 opacity-70" aria-hidden />
        </CategoryMenu>
      )}
      <TxnAmount t={t} className="relative min-w-[84px] text-right" />
    </li>
  );
}

const MEANING = {
  spending: "Counts as spending", income: "Counts as income", investing: "Counts as investing, not spending", transfer: "Moves between your own accounts, so it isn't spending",
};

function Details({ t, onClose }: { t: ListedTxn; onClose: () => void }) {
  const [notes, setNotes] = useState(t.notes ?? "");
  const [busy, run] = useAction();
  const facts: [string, string][] = [
    ["Date", `${fullDay(t.day)}${t.pending ? " (still pending)" : ""}`],
    ["Account", `${withBank(t.account)}${t.account.mask ? ` ending ${t.account.mask}` : ""}`],
    ["Totals", t.excluded ? "Left out of every total" : t.flow === "spending" && t.amount < 0 ? "A refund, so it lowers your spending" : MEANING[t.flow]],
    ["Bank's wording", t.raw],
  ];
  return (
    <div className="space-y-6">
      <TxnAmount t={t} className="block !text-left text-3xl tracking-tight" />
      <div>
        <p className="mb-1.5 text-sm font-medium">Category</p>
        <CategoryMenu t={t} className="field flex items-center gap-2.5 text-left"><CategoryIcon name={t.category} size={26} /><span className="flex-1 truncate">{t.category}</span><ChevronDown size={16} className="text-ink-3" aria-hidden /></CategoryMenu>
        {(t.similar ?? 1) > 1 && <p className="mt-1.5 text-xs text-ink-2">You have {t.similar} transactions like this one.</p>}
      </div>
      <dl className="space-y-3">{facts.map(([k, v]) => <div key={k}><dt className="text-sm text-ink-2">{k}</dt><dd className="break-words">{v}</dd></div>)}</dl>
      <Switch label="Leave out of totals" hint="For things that aren't really yours, like a bill you were paid back for." checked={t.excluded}
        onChange={(excluded) => run(() => send("PATCH", "/api/transactions", { id: t.id, excluded }))} disabled={busy} />
      <form onSubmit={async (e) => { e.preventDefault(); if (await run(() => send("PATCH", "/api/transactions", { id: t.id, notes }))) { toast("Note saved"); onClose(); } }}>
        <label htmlFor="note" className="mb-1.5 block text-sm font-medium">Note</label>
        <Textarea id="note" rows={3} maxLength={500} value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Anything you want to remember" />
        {notes.trim() !== (t.notes ?? "") && <Button type="submit" variant="primary" size="sm" busy={busy} className="mt-2">Save note</Button>}
      </form>
    </div>
  );
}
