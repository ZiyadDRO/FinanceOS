"use client";
import { Download, Search, X } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { Suspense, useDeferredValue, useEffect, useState } from "react";
import { useCategories } from "@/components/category";
import { toast, useAction } from "@/components/toast";
import { TransactionList, type ListedTxn } from "@/components/transactions";
import { Button, Empty, LinkButton, Loaded, Note, PageHeader, Panel, Select } from "@/components/ui";
import { useApi } from "@/lib/client";
import { download, toCsv } from "@/lib/csv";
import { firstOfMonth, lastOfMonth, monthName, monthOf, shiftMonth, today } from "@/lib/dates";
import { withBank } from "@/lib/merchant";
import { usd } from "@/lib/money";

type Result = { total: number; first: string | null; sums: { spending: number; income: number; investing: number }; transactions: ListedTxn[] };
type Accounts = { accounts: { id: string; label: string; institution: string; mask: string | null; transactions: number }[] };
const PAGE = 100;

export default function Page() {
  return <Suspense><Transactions /></Suspense>;
}

function Transactions() {
  const params = useSearchParams();
  const get = (k: string) => params.get(k) ?? "";
  const [q, setQ] = useState(get("q"));
  const [limit, setLimit] = useState(PAGE);
  const [exporting, run] = useAction();
  const search = useDeferredValue(q);
  const [account, category, flow, period] = [get("account"), get("category"), get("flow"), get("month")];

  // Filters live in the address, so Back, reload and bookmarks all work.
  const set = (k: string, v: string) => {
    const next = new URLSearchParams(window.location.search);
    if (v) next.set(k, v); else next.delete(k);
    window.history.replaceState(null, "", next.size ? `?${next}` : window.location.pathname);
    setLimit(PAGE);
  };
  const urlQ = get("q");
  useEffect(() => setQ(urlQ), [urlQ]);

  const query = new URLSearchParams();
  if (search.trim()) query.set("q", search.trim());
  if (account) query.set("account", account);
  if (category) query.set("category", category);
  if (flow) query.set("flow", flow);
  if (/^\d{4}$/.test(period)) { query.set("from", `${period}-01-01`); query.set("to", `${period}-12-31`); }
  else if (period) { query.set("from", firstOfMonth(period)); query.set("to", lastOfMonth(period)); }
  const filtered = query.size > 0;

  const { data, error } = useApi<Result>(`/api/transactions?${query}&limit=${limit}`);
  const { data: waiting } = useApi<Result>("/api/transactions?category=Uncategorized&limit=1");
  const { data: accounts } = useApi<Accounts>("/api/accounts");
  const categories = useCategories();

  const now = monthOf(today()), months: string[] = [];
  for (let m = now; data?.first && m >= monthOf(data.first) && months.length < 120; m = shiftMonth(m, -1)) months.push(m);
  const years = [...new Set(months.map((m) => m.slice(0, 4)))];
  const clear = () => { setQ(""); window.history.replaceState(null, "", window.location.pathname); setLimit(PAGE); };

  const save = () => run(async () => {
    const res = await fetch(`/api/transactions?${query}&limit=5000`);
    if (!res.ok) throw new Error("The export didn't work. Try again.");
    const { transactions } = (await res.json()) as Result;
    download(`transactions-${today()}.csv`, toCsv([
      ["Date", "Name", "Amount", "Category", "Account", "Status", "Note", "Bank description"],
      // In a spreadsheet, people expect money out to be negative.
      ...transactions.map((t) => [t.day, t.name, -t.amount, t.category, withBank(t.account), t.excluded ? "Not counted" : t.pending ? "Pending" : "Settled", t.notes ?? "", t.raw]),
    ]));
    toast(`Exported ${transactions.length} transactions`);
  });

  return (
    <>
      <PageHeader title="Transactions"><Button onClick={save} busy={exporting} disabled={!data?.total}><Download size={17} aria-hidden />Export</Button></PageHeader>

      <div className="mb-4 grid grid-cols-2 gap-2 lg:grid-cols-[minmax(220px,1fr)_auto_auto_auto_auto]">
        <div className="relative col-span-2 lg:col-span-1">
          <Search size={17} className="pointer-events-none absolute left-3 top-[13px] text-ink-3" aria-hidden />
          <input type="search" value={q} onChange={(e) => { setQ(e.target.value); set("q", e.target.value.trim()); }} placeholder="Name, note or amount" aria-label="Search transactions" className="field !pl-10 !pr-10" />
          {q && <button type="button" aria-label="Clear search" onClick={() => { setQ(""); set("q", ""); }} className="absolute right-1.5 top-[5px] inline-flex h-8 w-8 items-center justify-center rounded-lg text-ink-2 hover:bg-sunken"><X size={16} /></button>}
        </div>
        <Select aria-label="Period" value={period} onChange={(e) => set("month", e.target.value)} className="lg:!w-44">
          <option value="">All time</option>
          {years.map((y) => <option key={y} value={y}>All of {y}</option>)}
          {months.map((m) => <option key={m} value={m}>{monthName(m)}</option>)}
        </Select>
        <Select aria-label="Type" value={flow} onChange={(e) => set("flow", e.target.value)} className="lg:!w-36">
          <option value="">All types</option><option value="spending">Spending</option><option value="income">Income</option><option value="investing">Investing</option><option value="transfer">Transfers</option>
        </Select>
        <Select aria-label="Category" value={category} onChange={(e) => set("category", e.target.value)} className="lg:!w-44">
          <option value="">All categories</option>
          {(categories ?? []).filter((c) => c.count > 0 || c.name === category).map((c) => <option key={c.name} value={c.name}>{c.name}</option>)}
        </Select>
        <Select aria-label="Account" value={account} onChange={(e) => set("account", e.target.value)} className="lg:!w-44">
          <option value="">All accounts</option>
          {(accounts?.accounts ?? []).filter((a) => a.transactions > 0 || a.id === account).map((a) => <option key={a.id} value={a.id}>{withBank({ institution: a.institution, name: a.label })}</option>)}
        </Select>
      </div>

      <Loaded data={data} error={error}>
        {(d) => (
          <>
            {!filtered && (waiting?.total ?? 0) > 0 && (
              <Note tone="info" className="mb-4" title={`${waiting!.total} transaction${waiting!.total === 1 ? " needs" : "s need"} a category`} action={<Button size="sm" onClick={() => set("category", "Uncategorized")}>Show them</Button>}>
                Choose one for a merchant and the rest from there follow.
              </Note>
            )}
            <Panel>
              {d.total === 0 ? (
                filtered ? <Empty title="Nothing matches" action={<Button onClick={clear}>Clear filters</Button>}>Try fewer filters or a different word.</Empty>
                  : <Empty title="No transactions yet" action={<LinkButton href="/accounts" variant="primary">Add an account</LinkButton>}>Connect a bank and they&apos;ll appear here.</Empty>
              ) : (
                <>
                  <div className="mb-5 flex flex-wrap items-center justify-between gap-2">
                    <p className="num text-ink-2">
                      {[`${d.total.toLocaleString("en-US")} transaction${d.total === 1 ? "" : "s"}`, d.sums.spending !== 0 && `${usd(d.sums.spending)} spent`, d.sums.income !== 0 && `${usd(d.sums.income)} received`, d.sums.investing !== 0 && `${usd(d.sums.investing)} invested`].filter(Boolean).join(", ")}
                    </p>
                    {filtered && <Button size="sm" variant="ghost" onClick={clear}><X size={15} aria-hidden />Clear filters</Button>}
                  </div>
                  <TransactionList items={d.transactions} groupByDay />
                  {d.transactions.length < d.total && <div className="mt-5 flex justify-center"><Button onClick={() => setLimit(limit + PAGE * 2)}>Show more</Button></div>}
                </>
              )}
            </Panel>
          </>
        )}
      </Loaded>
    </>
  );
}
