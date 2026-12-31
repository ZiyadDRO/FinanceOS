"use client";
import clsx from "clsx";
import { Banknote, CreditCard, House, PiggyBank, Repeat, ShieldCheck, ShoppingBag, Droplets, type LucideIcon } from "lucide-react";
import { daysBetween, monthShort, relativeDay } from "@/lib/dates";
import { usdc } from "@/lib/money";
import type { EventType, Upcoming } from "@/lib/planning";

export const EVENT_LOOK: Record<EventType, { label: string; icon: LucideIcon }> = {
  payday: { label: "Payday", icon: Banknote }, subscription: { label: "Subscription", icon: Repeat }, cc_due: { label: "Card payment due", icon: CreditCard }, rent: { label: "Rent or mortgage", icon: House },
  utility: { label: "Utility", icon: Droplets }, insurance: { label: "Insurance", icon: ShieldCheck }, purchase: { label: "Planned purchase", icon: ShoppingBag }, goal: { label: "Goal", icon: PiggyBank },
};

export const eventAmount = (e: Pick<Upcoming, "amount">) => (e.amount === null ? "" : e.amount > 0 ? `+${usdc(e.amount)}` : usdc(-e.amount));

function when({ day, predicted }: Upcoming, today: string) {
  const n = daysBetween(today, day);
  if (n < 2) return relativeDay(day, today);
  return `In ${predicted ? "about " : ""}${n < 14 ? `${n} days` : `${Math.round(n / 7)} weeks`}`;
}

export function UpcomingList({ items, today, empty, action }: { items: Upcoming[]; today: string; empty: string; action?: (e: Upcoming) => React.ReactNode }) {
  if (!items.length) return <p className="py-6 text-ink-2">{empty}</p>;
  return (
    <ul className="space-y-3.5">
      {items.map((e) => (
        <li key={e.id} className="flex items-center gap-3">
          <span className={clsx("flex h-11 w-11 shrink-0 flex-col items-center justify-center rounded-xl leading-none", e.type === "payday" ? "bg-good-soft text-good" : "bg-sunken text-ink-2")}>
            <span className="text-[11px] font-medium">{monthShort(e.day.slice(0, 7))}</span><span className="num mt-0.5 text-[17px] font-semibold">{Number(e.day.slice(8))}</span>
          </span>
          <span className="min-w-0 flex-1"><span className="block truncate font-medium">{e.type === "payday" && e.predicted ? "Payday" : e.title}</span><span className="block truncate text-sm text-ink-2">{when(e, today)}</span></span>
          <span className={clsx("num shrink-0 font-medium", e.type === "payday" && "text-good")}>{eventAmount(e)}</span>
          {action?.(e)}
        </li>
      ))}
    </ul>
  );
}

