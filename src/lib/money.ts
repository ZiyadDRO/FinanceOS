/** Rounds to cents, so sums of cents don't drift ($0.1 + $0.2). */
export const cents = (n: number): number => Math.round((n + Number.EPSILON) * 100) / 100;

const MONEY = /^(?:\d{1,3}(?:,\d{3})+|\d+)?(?:\.\d+)?$/;

/**
 * Reads an amount the way people type it: "1,200", "$1,200.50", "(45)" or "-45".
 * Returns null when it can't be read, so callers can say so instead of saving NaN.
 */
export function parseMoney(input: unknown): number | null {
  if (typeof input === "number") return Number.isFinite(input) && Math.abs(input) < 1e10 ? cents(input) : null;
  if (typeof input !== "string") return null;
  let s = input.trim().replace(/\u2212/g, "-").replace(/\s+/g, "");
  let sign = 1;
  if (/^\(.*\)$/.test(s)) { sign = -1; s = s.slice(1, -1); }
  s = s.replace(/^\$/, "");
  if (/^[+-]/.test(s)) { if (s[0] === "-") sign *= -1; s = s.slice(1); }
  s = s.replace(/^\$/, "");
  if (!s || s === "." || !MONEY.test(s)) return null;
  const n = Number(s.replace(/,/g, ""));
  return Number.isFinite(n) && n < 1e10 ? cents(sign * n) : null;
}

const whole = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 0, minimumFractionDigits: 0 });
const exact = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", maximumFractionDigits: 2, minimumFractionDigits: 2 });
const short = new Intl.NumberFormat("en-US", { style: "currency", currency: "USD", notation: "compact", maximumFractionDigits: 1, minimumFractionDigits: 0 });

const signed = (f: Intl.NumberFormat, n: number) => {
  const text = f.format(Math.abs(n || 0));
  // a value that rounds to zero has no sign: never show "−$0"
  return n < 0 && /[1-9]/.test(text) ? `\u2212${text}` : text;
};

/** $1,234 */
export const usd = (n: number): string => signed(whole, n);
/** $1,234.50 */
export const usdc = (n: number): string => signed(exact, n);
/** $1.2K, for chart axes */
export const usdk = (n: number): string => signed(Math.abs(n) >= 1000 ? short : whole, n);
/** +$1,234 or −$1,234 */
export const usdDelta = (n: number): string => (n > 0 && /[1-9]/.test(whole.format(n)) ? "+" : "") + usd(n);

export const percent = (n: number): string => `${Math.round((n || 0) * 100)}%`;
