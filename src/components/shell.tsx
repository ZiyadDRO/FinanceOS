"use client";
import clsx from "clsx";
import {
  ArrowLeftRight, CalendarDays, ChartLine, Ellipsis, Landmark, LayoutDashboard, LogOut, MessagesSquare, Monitor, Moon, PieChart, RefreshCw, Repeat, Search, SlidersHorizontal, Sun, Target,
  type LucideIcon,
} from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { ONLINE_EVENT, refreshAll } from "@/lib/client";
import { Logo } from "./logo";
import { SyncButton, useFreshNumbers, useSync } from "./sync";
import { setTheme, useTheme, type Theme } from "./theme";
import { Toaster } from "./toast";
import { Dialog } from "./ui";

type Item = { href: string; label: string; icon: LucideIcon };
const EVERYDAY: Item[] = [
  { href: "/", label: "Dashboard", icon: LayoutDashboard },
  { href: "/transactions", label: "Transactions", icon: ArrowLeftRight },
  { href: "/accounts", label: "Accounts", icon: Landmark },
  { href: "/budgets", label: "Budgets", icon: PieChart },
  { href: "/subscriptions", label: "Subscriptions", icon: Repeat },
  { href: "/calendar", label: "Calendar", icon: CalendarDays },
];
const PLANNING: Item[] = [
  { href: "/goals", label: "Goals", icon: Target },
  { href: "/forecast", label: "Forecast", icon: ChartLine },
  { href: "/scenarios", label: "Scenarios", icon: SlidersHorizontal },
  { href: "/copilot", label: "Copilot", icon: MessagesSquare },
];
const TABS = [EVERYDAY[0], EVERYDAY[1], EVERYDAY[3], EVERYDAY[5]];
const THEMES: { value: Theme; label: string; icon: LucideIcon }[] = [
  { value: "light", label: "Light", icon: Sun }, { value: "dark", label: "Dark", icon: Moon }, { value: "system", label: "Match my computer", icon: Monitor },
];

const signOut = async () => { await fetch("/api/auth/logout", { method: "POST" }).catch(() => null); window.location.href = "/login"; };
const isActive = (path: string, href: string) => (href === "/" ? path === "/" : path === href || path.startsWith(`${href}/`));

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  const [more, setMore] = useState(false);
  const [finding, setFinding] = useState(false);
  const [shortcut, setShortcut] = useState("");
  useFreshNumbers();
  useEffect(() => {
    setShortcut(/Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘K" : "Ctrl K");
    const onKey = (e: globalThis.KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFinding((f) => !f); } };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const link = ({ href, label, icon: Icon }: Item, onClick?: () => void) => {
    const on = isActive(path, href);
    return (
      <Link key={href} href={href} onClick={onClick} aria-current={on ? "page" : undefined}
        className={clsx("flex items-center gap-3 rounded-control px-3 py-2 font-medium transition-colors", on ? "bg-panel text-ink" : "text-ink-2 hover:bg-panel/70 hover:text-ink")}>
        <Icon size={19} strokeWidth={on ? 2.2 : 1.9} className={on ? "text-accent" : undefined} aria-hidden />{label}
      </Link>
    );
  };

  return (
    <div className="min-h-dvh lg:pl-[236px]">
      <a href="#content" className="sr-only z-50 rounded-control bg-panel px-4 py-2 font-medium focus:not-sr-only focus:fixed focus:left-4 focus:top-4">Skip to content</a>

      <aside className="fixed inset-y-0 left-0 hidden w-[236px] flex-col overflow-y-auto px-3.5 pb-3 pt-5 lg:flex">
        <Link href="/" className="mb-5 flex items-center gap-2.5 rounded-control px-2.5 text-lg font-semibold tracking-tight"><Logo size={28} />FinanceOS</Link>
        <button type="button" onClick={() => setFinding(true)} className="mb-4 flex items-center gap-2.5 rounded-control bg-panel px-3 py-2 text-sm text-ink-2 hover:text-ink">
          <Search size={16} aria-hidden /><span className="flex-1 text-left">Search</span><kbd className="font-sans text-xs text-ink-3">{shortcut}</kbd>
        </button>
        <nav aria-label="Main" className="space-y-0.5">{EVERYDAY.map((i) => link(i))}</nav>
        <nav aria-label="Planning" className="mt-6 space-y-0.5">{PLANNING.map((i) => link(i))}</nav>
        <div className="mt-auto space-y-0.5 pt-6">
          <SyncButton />
          <div className="flex items-center justify-between px-1">
            <ThemeButtons />
            <button type="button" onClick={signOut} aria-label="Sign out" title="Sign out" className="inline-flex h-9 w-9 items-center justify-center rounded-control text-ink-2 hover:bg-panel hover:text-ink"><LogOut size={17} /></button>
          </div>
        </div>
      </aside>

      <header className="sticky top-0 z-30 flex h-14 items-center justify-between bg-bg pl-4 pr-2 lg:hidden" style={{ paddingTop: "env(safe-area-inset-top)", height: "calc(56px + env(safe-area-inset-top))" }}>
        <Link href="/" className="flex items-center gap-2.5 font-semibold tracking-tight"><Logo size={26} />FinanceOS</Link>
        <div className="flex">
          <SyncButton compact />
          <button type="button" onClick={() => setFinding(true)} aria-label="Search" className="inline-flex h-10 w-10 items-center justify-center rounded-control text-ink-2 hover:bg-sunken"><Search size={19} /></button>
        </div>
      </header>

      <Offline />
      <main id="content" tabIndex={-1} className="mx-auto w-full max-w-[1200px] px-4 pb-[calc(96px+env(safe-area-inset-bottom))] pt-3 outline-none sm:px-6 lg:px-8 lg:pb-14 lg:pt-7">{children}</main>

      <nav aria-label="Main" className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-5 border-t border-line bg-panel pb-[env(safe-area-inset-bottom)] lg:hidden">
        {TABS.map(({ href, label, icon: Icon }) => {
          const on = isActive(path, href);
          return <Link key={href} href={href} aria-current={on ? "page" : undefined} className={clsx("flex flex-col items-center gap-0.5 py-2 text-[11.5px] font-medium", on ? "text-accent" : "text-ink-2")}><Icon size={22} strokeWidth={on ? 2.2 : 1.8} aria-hidden />{label}</Link>;
        })}
        <button type="button" onClick={() => setMore(true)} className="flex flex-col items-center gap-0.5 py-2 text-[11.5px] font-medium text-ink-2"><Ellipsis size={22} aria-hidden />More</button>
      </nav>
      <Dialog open={more} onClose={() => setMore(false)} title="More">
        <nav aria-label="More pages" className="-mx-2 grid grid-cols-2 gap-1">
          {[EVERYDAY[2], EVERYDAY[4], ...PLANNING].map(({ href, label, icon: Icon }) => (
            <Link key={href} href={href} onClick={() => setMore(false)} className={clsx("flex items-center gap-3 rounded-control px-3 py-3 font-medium hover:bg-sunken", isActive(path, href) && "bg-sunken")}><Icon size={20} className="text-ink-2" aria-hidden />{label}</Link>
          ))}
        </nav>
        <div className="mt-4 flex items-center justify-between border-t border-line pt-4"><ThemeButtons /><button type="button" onClick={signOut} className="rounded-control px-3 py-2 font-medium text-ink-2 hover:bg-sunken">Sign out</button></div>
      </Dialog>
      <Finder open={finding} onClose={() => setFinding(false)} />
      <Toaster />
    </div>
  );
}

function ThemeButtons() {
  const theme = useTheme();
  return (
    <div role="group" aria-label="Theme" className="flex">
      {THEMES.map(({ value, label, icon: Icon }) => (
        <button key={value} type="button" aria-pressed={theme === value} aria-label={`${label} theme`} title={label} onClick={() => setTheme(value)}
          className={clsx("inline-flex h-9 w-9 items-center justify-center rounded-control", theme === value ? "text-accent" : "text-ink-2 hover:text-ink")}><Icon size={17} /></button>
      ))}
    </div>
  );
}

/** If the server stops answering, say so and carry on as soon as it's back. */
function Offline() {
  const [down, setDown] = useState(false);
  useEffect(() => {
    const on = (e: Event) => setDown(!(e as CustomEvent<boolean>).detail);
    window.addEventListener(ONLINE_EVENT, on);
    return () => window.removeEventListener(ONLINE_EVENT, on);
  }, []);
  useEffect(() => {
    if (!down) return;
    const timer = setInterval(async () => {
      const ok = await fetch("/api/health", { cache: "no-store" }).then((r) => r.ok).catch(() => false);
      if (ok) { setDown(false); void refreshAll(); }
    }, 2000);
    return () => clearInterval(timer);
  }, [down]);
  if (!down) return null;
  return <p role="alert" className="sticky top-14 z-20 mx-4 mb-2 flex items-center justify-center gap-2.5 rounded-2xl bg-warn-soft px-4 py-2.5 text-sm font-medium lg:top-3 lg:mx-8 lg:mt-3"><RefreshCw size={16} className="animate-spin text-warn" aria-hidden />FinanceOS isn&apos;t answering. Reconnecting…</p>;
}

/** ⌘K or Ctrl K: jump to a page, search transactions, or sync. */
function Finder({ open, onClose }: { open: boolean; onClose: () => void }) {
  const router = useRouter();
  const { sync } = useSync();
  const ref = useRef<HTMLDialogElement>(null);
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (open && !el.open) { setQuery(""); setActive(0); el.showModal(); }
    if (!open && el.open) el.close();
  }, [open]);

  const q = query.trim().toLowerCase();
  const options = [
    ...[...EVERYDAY, ...PLANNING].map((i) => ({ label: i.label, icon: i.icon, run: () => router.push(i.href) })),
    { label: "Sync now", icon: RefreshCw, run: () => void sync() },
  ].filter((o) => o.label.toLowerCase().includes(q));
  if (q) options.push({ label: `Search transactions for “${query.trim()}”`, icon: Search, run: () => router.push(`/transactions?q=${encodeURIComponent(query.trim())}`) });
  const index = Math.min(active, options.length - 1);
  const pick = (i: number) => { const o = options[i]; if (o) { onClose(); o.run(); } };

  return (
    <dialog ref={ref} aria-label="Search" onClose={onClose} onClick={(e) => { if (e.target === e.currentTarget) onClose(); }} className="dialog-center mt-[12vh] w-[calc(100%-32px)] max-w-lg rounded-panel bg-panel p-0 shadow-float">
      {open && (
        <div className="p-2">
          <input autoFocus value={query} onChange={(e) => { setQuery(e.target.value); setActive(0); }} placeholder="Go to a page or search transactions" aria-label="Go to a page or search transactions" role="combobox" aria-expanded="true" aria-controls="finder-options"
            className="w-full bg-transparent px-3 py-3 text-lg !outline-none placeholder:text-ink-3"
            onKeyDown={(e) => {
              if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(index + 1, options.length - 1)); }
              if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(index - 1, 0)); }
              if (e.key === "Enter") { e.preventDefault(); pick(index); }
            }} />
          <ul id="finder-options" role="listbox" className="border-t border-line pt-2">
            {options.map((o, i) => (
              <li key={o.label} role="option" aria-selected={i === index} onMouseMove={() => setActive(i)} onClick={() => pick(i)}
                className={clsx("flex cursor-pointer items-center gap-3 rounded-control px-3 py-2.5", i === index && "bg-sunken")}><o.icon size={18} className="text-ink-2" aria-hidden />{o.label}</li>
            ))}
          </ul>
        </div>
      )}
    </dialog>
  );
}
