"use client";
import clsx from "clsx";
import {
  ArrowLeftRight, Banknote, Bus, Car, Check, CircleHelp, Clapperboard, CreditCard, Droplets, Gift, HandHeart, HeartPulse, House, Landmark,
  MonitorSmartphone, PiggyBank, Plane, Plus, Repeat, Search, ShieldCheck, ShoppingBag, ShoppingBasket, Tag, TrendingUp, Utensils, type LucideIcon,
} from "lucide-react";
import { useEffect, useRef, useState } from "react";
import type { Kind } from "@/lib/categories";
import { useApi } from "@/lib/client";
import { Popover } from "./ui";

export type Category = { name: string; kind: Kind; builtIn: boolean; count: number };

type Family = "food" | "home" | "travel" | "fun" | "care" | "money" | "other";
const LOOK: [RegExp, LucideIcon, Family][] = [
  [/^income$/i, Banknote, "money"], [/^invest/i, TrendingUp, "money"], [/^cash$/i, Banknote, "money"], [/^transfer$/i, ArrowLeftRight, "other"],
  [/^uncategorized$/i, CircleHelp, "other"], [/grocer|supermarket/i, ShoppingBasket, "food"], [/dining|food|restaurant|coffee|lunch|\beat/i, Utensils, "food"],
  [/\b(?:cars?|auto|gas|fuel|parking)\b/i, Car, "travel"], [/transport|transit|uber|taxi/i, Bus, "travel"], [/travel|flight|vacation|\btrips?\b|hotel/i, Plane, "travel"],
  [/insurance/i, ShieldCheck, "home"], [/utilit|water|electric|internet|phone/i, Droplets, "home"], [/hous(?:e|ing)|\bhome\b|\brent\b|mortgage/i, House, "home"],
  [/subscri|member/i, Repeat, "fun"], [/software|tech|\bapps?\b/i, MonitorSmartphone, "fun"], [/entertain|movie|\bgames?\b|\bfun\b|hobb/i, Clapperboard, "fun"],
  [/shop|cloth|amazon/i, ShoppingBag, "fun"], [/health|medic|doctor|pharm|\bgym\b|fitness/i, HeartPulse, "care"], [/charit|donat|zakat|tithe/i, HandHeart, "care"],
  [/gift|present|birthday/i, Gift, "care"], [/\bfees?\b|bank|interest|\btax/i, Landmark, "other"], [/saving|fund|goal/i, PiggyBank, "money"], [/card|loan|debt/i, CreditCard, "other"],
];
const look = (name: string) => LOOK.find(([re]) => re.test(name));

export function CategoryIcon({ name, size = 38 }: { name: string; size?: number }) {
  const [, Icon, family] = look(name) ?? [null, Tag, "other" as Family];
  return (
    <span aria-hidden className="inline-flex shrink-0 items-center justify-center rounded-[30%]" style={{ width: size, height: size, background: `var(--t-${family})`, color: `var(--i-${family})` }}>
      <Icon size={Math.round(size * 0.48)} strokeWidth={2} />
    </span>
  );
}

export const useCategories = () => useApi<{ categories: Category[] }>("/api/categories").data?.categories;

/** Search, pick, or type a new name to create it. */
export function CategoryList({ value, onPick, only, footer }: { value?: string; onPick: (name: string) => void; only?: (c: Category) => boolean; footer?: React.ReactNode }) {
  const all = useCategories();
  const [query, setQuery] = useState("");
  const [active, setActive] = useState(0);
  const input = useRef<HTMLInputElement>(null), list = useRef<HTMLDivElement>(null);
  useEffect(() => { input.current?.focus({ preventScroll: true }); }, []);

  const q = query.trim().toLowerCase();
  const names = (all ?? []).filter((c) => (only ? only(c) : true) && c.name.toLowerCase().includes(q)).map((c) => c.name);
  const isNew = q.length > 1 && !(all ?? []).some((c) => c.name.toLowerCase() === q);
  const options = isNew ? [...names, query.trim()] : names;
  const index = Math.min(active, options.length - 1);
  useEffect(() => { list.current?.querySelector('[data-active="true"]')?.scrollIntoView({ block: "nearest" }); }, [index]);

  return (
    <div>
      <div className="relative">
        <Search size={16} className="pointer-events-none absolute left-3 top-[11px] text-ink-3" aria-hidden />
        <input ref={input} value={query} placeholder="Find or create a category" aria-label="Find or create a category" role="combobox" aria-expanded="true" aria-controls="category-options" autoComplete="off"
          className="field field-sm !pl-9" onChange={(e) => { setQuery(e.target.value); setActive(0); }}
          onKeyDown={(e) => {
            if (e.key === "ArrowDown") { e.preventDefault(); setActive(Math.min(index + 1, options.length - 1)); }
            if (e.key === "ArrowUp") { e.preventDefault(); setActive(Math.max(index - 1, 0)); }
            if (e.key === "Enter" && options[index]) { e.preventDefault(); onPick(options[index]); }
          }} />
      </div>
      <div ref={list} id="category-options" role="listbox" aria-label="Categories" className="mt-1.5 max-h-60 overflow-y-auto">
        {options.map((name, i) => {
          const create = isNew && i === options.length - 1;
          return (
            <button key={create ? "new" : name} type="button" role="option" aria-selected={name === value} data-active={i === index} tabIndex={-1} onClick={() => onPick(name)} onMouseMove={() => setActive(i)}
              className={clsx("flex w-full items-center gap-2.5 rounded-lg px-2 py-1.5 text-left text-sm", i === index && "bg-sunken")}>
              {create ? <span className="inline-flex h-7 w-7 items-center justify-center rounded-[30%] bg-accent-soft text-accent"><Plus size={15} /></span> : <CategoryIcon name={name} size={28} />}
              <span className="min-w-0 flex-1 truncate">{create ? <>Create “{name}”</> : name}</span>
              {name === value && !create && <Check size={16} className="text-accent" aria-label="Current" />}
            </button>
          );
        })}
        {all && !options.length && <p className="px-2 py-3 text-sm text-ink-2">Type a name to create a category.</p>}
      </div>
      {footer}
    </div>
  );
}

/** A form field that opens the category list. */
export function CategoryField({ id, value, onChange, only, placeholder = "Choose a category" }: { id?: string; value: string; onChange: (v: string) => void; only?: (c: Category) => boolean; placeholder?: string }) {
  return (
    <span id={id}>
      <Popover width={284} label={value ? `Category: ${value}` : placeholder} buttonClassName="field flex items-center gap-2.5 text-left"
        button={<>{value ? <CategoryIcon name={value} size={26} /> : null}<span className={clsx("min-w-0 flex-1 truncate", !value && "text-ink-3")}>{value || placeholder}</span></>}>
        {(close) => <CategoryList value={value} only={only} onPick={(c) => { onChange(c); close(); }} />}
      </Popover>
    </span>
  );
}
