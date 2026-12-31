// ---------------------------------------------------------------------------
// Calendar days
// ---------------------------------------------------------------------------
// Bank dates, bills and paydays are calendar days, not moments in time. They
// are stored at midnight UTC, so reading one through a local-time method shows
// it a day early anywhere west of London. Everything in the app therefore
// passes days around as "YYYY-MM-DD" strings and converts only at the database.
// ---------------------------------------------------------------------------

export type Day = string; // "2026-09-27"
export type Month = string; // "2026-09"

export const CADENCES = ["weekly", "biweekly", "monthly", "quarterly", "semiannual", "annual"] as const;
export type Cadence = (typeof CADENCES)[number];

export const CADENCE_LABEL: Record<Cadence, string> = {
  weekly: "Every week", biweekly: "Every 2 weeks", monthly: "Every month", quarterly: "Every 3 months", semiannual: "Every 6 months", annual: "Every year",
};

const DAY_MS = 86_400_000;
const pad = (n: number) => String(n).padStart(2, "0");

/** The calendar day a person would read off the wall right now. */
export function today(now: Date = new Date()): Day {
  return `${now.getFullYear()}-${pad(now.getMonth() + 1)}-${pad(now.getDate())}`;
}

/** Day of a stored value. Midnight UTC means "a calendar day"; anything else is a real timestamp. */
export function dayOf(value: Date | string | number): Day {
  const d = value instanceof Date ? value : new Date(value);
  return d.getTime() % DAY_MS === 0 ? d.toISOString().slice(0, 10) : today(d);
}

/** The database representation of a calendar day. */
export function toDate(day: Day): Date {
  return new Date(`${day}T00:00:00.000Z`);
}

export function isDay(v: unknown): v is Day {
  if (typeof v !== "string" || !/^\d{4}-\d{2}-\d{2}$/.test(v)) return false;
  const d = new Date(`${v}T00:00:00.000Z`);
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === v;
}

export function isMonth(v: unknown): v is Month {
  return typeof v === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(v);
}

export function addDays(day: Day, n: number): Day {
  return new Date(toDate(day).getTime() + n * DAY_MS).toISOString().slice(0, 10);
}

/** Whole days from `a` to `b` (negative when `b` is earlier). */
export function daysBetween(a: Day, b: Day): number {
  return Math.round((toDate(b).getTime() - toDate(a).getTime()) / DAY_MS);
}

export const monthOf = (day: Day): Month => day.slice(0, 7);
export const firstOfMonth = (month: Month): Day => `${month}-01`;

export function daysInMonth(month: Month): number {
  const [y, m] = month.split("-").map(Number);
  return new Date(Date.UTC(y, m, 0)).getUTCDate();
}

export const lastOfMonth = (month: Month): Day => `${month}-${pad(daysInMonth(month))}`;

export function shiftMonth(month: Month, n: number): Month {
  const [y, m] = month.split("-").map(Number);
  const i = y * 12 + (m - 1) + n;
  return `${Math.floor(i / 12)}-${pad((((i % 12) + 12) % 12) + 1)}`;
}

/** Same day of the month `n` months away, held to the end of shorter months. */
export function addMonths(day: Day, n: number): Day {
  const month = shiftMonth(monthOf(day), n);
  return `${month}-${pad(Math.min(Number(day.slice(8)), daysInMonth(month)))}`;
}

/** 0 = Sunday. */
export const weekday = (day: Day): number => toDate(day).getUTCDay();

// --- recurring dates ------------------------------------------------------

const STEP_DAYS: Partial<Record<Cadence, number>> = { weekly: 7, biweekly: 14 };
const STEP_MONTHS: Partial<Record<Cadence, number>> = { monthly: 1, quarterly: 3, semiannual: 6, annual: 12 };

export function isCadence(v: unknown): v is Cadence {
  return CADENCES.includes(v as Cadence);
}

/**
 * The nth date after `anchor`. Always measured from the anchor itself, never
 * from the previous date: stepping Jan 31 → Feb 28 → Mar 28 loses three days.
 */
export function occurrence(anchor: Day, cadence: Cadence, n: number): Day {
  const days = STEP_DAYS[cadence];
  return days ? addDays(anchor, days * n) : addMonths(anchor, (STEP_MONTHS[cadence] ?? 1) * n);
}

function firstIndexOnOrAfter(anchor: Day, cadence: Cadence, day: Day): number {
  const approxDays = STEP_DAYS[cadence] ?? (STEP_MONTHS[cadence] ?? 1) * 30.44;
  let n = Math.floor(daysBetween(anchor, day) / approxDays) - 1;
  while (occurrence(anchor, cadence, n) >= day) n--;
  while (occurrence(anchor, cadence, n) < day) n++;
  return n;
}

export function nextOccurrence(anchor: Day, cadence: Cadence, onOrAfter: Day): Day {
  return occurrence(anchor, cadence, firstIndexOnOrAfter(anchor, cadence, onOrAfter));
}

/** Every occurrence from `from` to `to`, both ends included. */
export function occurrencesBetween(anchor: Day, cadence: Cadence, from: Day, to: Day): Day[] {
  const out: Day[] = [];
  for (let n = firstIndexOnOrAfter(anchor, cadence, from); ; n++) {
    const day = occurrence(anchor, cadence, n);
    if (day > to) return out;
    out.push(day);
  }
}

/** What an amount charged at some cadence costs per month. */
export function monthlyEquivalent(amount: number, cadence: string): number {
  switch (cadence) {
    case "weekly": return (amount * 52) / 12;
    case "biweekly": return (amount * 26) / 12;
    case "quarterly": return amount / 3;
    case "semiannual": return amount / 6;
    case "annual": return amount / 12;
    default: return amount;
  }
}

// --- labels ---------------------------------------------------------------
// Formatted in UTC because that is where calendar days live.

const fmt = (opts: Intl.DateTimeFormatOptions) => new Intl.DateTimeFormat("en-US", { ...opts, timeZone: "UTC" });
const SHORT = fmt({ month: "short", day: "numeric" });
const SHORT_YEAR = fmt({ month: "short", day: "numeric", year: "numeric" });
const LONG = fmt({ weekday: "long", month: "long", day: "numeric" });
const WEEKDAY = fmt({ weekday: "short", month: "short", day: "numeric" });
const MONTH_YEAR = fmt({ month: "long", year: "numeric" });
const MONTH_LONG = fmt({ month: "long" });
const MONTH_SHORT = fmt({ month: "short" });
const MONTH_SHORT_YEAR = fmt({ month: "short", year: "numeric" });

/** "Sep 27", with the year added when it isn't the current one. */
export function shortDay(day: Day, relativeTo: Day = today()): string {
  return (day.slice(0, 4) === relativeTo.slice(0, 4) ? SHORT : SHORT_YEAR).format(toDate(day));
}
export const fullDay = (day: Day) => SHORT_YEAR.format(toDate(day));
export const weekdayDay = (day: Day) => WEEKDAY.format(toDate(day));
export const monthName = (month: Month) => MONTH_YEAR.format(toDate(`${month}-01`));
export const monthLong = (month: Month) => MONTH_LONG.format(toDate(`${month}-01`));
export const monthShort = (month: Month) => MONTH_SHORT.format(toDate(`${month}-01`));
export const monthShortYear = (month: Month) => MONTH_SHORT_YEAR.format(toDate(`${month}-01`));

/** "Today", "Yesterday", "Tomorrow", or "Sunday, September 27". */
export function relativeDay(day: Day, now: Day = today()): string {
  const diff = daysBetween(now, day);
  if (diff === 0) return "Today";
  if (diff === -1) return "Yesterday";
  if (diff === 1) return "Tomorrow";
  return day.slice(0, 4) === now.slice(0, 4) ? LONG.format(toDate(day)) : fullDay(day);
}

/** "just now", "5 minutes ago", "3 hours ago", "yesterday", then the date. */
export function timeAgo(when: string | Date, now: Date = new Date()): string {
  const then = new Date(when), minutes = Math.floor((now.getTime() - then.getTime()) / 60_000);
  if (minutes < 1) return "just now";
  if (minutes < 60) return `${minutes} min ago`;
  const days = daysBetween(today(then), today(now)), hours = Math.floor(minutes / 60);
  if (days === 0 || hours < 6) return `${hours} hour${hours === 1 ? "" : "s"} ago`;
  return days === 1 ? "yesterday" : shortDay(today(then), today(now));
}
