import { NextResponse } from "next/server";
import { isSignedIn } from "./auth";
import { isDay, type Day } from "./dates";
import { parseMoney } from "./money";

/** An error whose message is meant for the person using the app. */
export class UserError extends Error {
  constructor(message: string, public status = 400) { super(message); }
}

type Handler = (req: Request) => Promise<unknown>;

/** Browsers say which site a change comes from. Only FinanceOS's own pages may make one. */
function isOwnPage(req: Request): boolean {
  const origin = req.headers.get("origin");
  if (req.method === "GET" || !origin) return true;
  try { return new URL(origin).host === req.headers.get("host"); } catch { return false; }
}

/**
 * Wraps every API route: checks you're signed in, turns the return value into
 * JSON, and turns failures into a message instead of a blank page.
 *
 * Sign-in is checked here as well as in the middleware. Older versions of Next
 * had a flaw that let a request skip the middleware altogether.
 */
export function api(handler: Handler, options: { open?: boolean } = {}) {
  return async (req: Request): Promise<Response> => {
    try {
      if (!isOwnPage(req)) return NextResponse.json({ error: "That request came from another site." }, { status: 403 });
      if (!options.open && !(await isSignedIn())) return NextResponse.json({ error: "Please sign in again." }, { status: 401 });
      const result = await handler(req);
      return result instanceof Response ? result : NextResponse.json(result ?? { ok: true }, { headers: { "Cache-Control": "no-store" } });
    } catch (e) {
      if (e instanceof UserError) return NextResponse.json({ error: e.message }, { status: e.status });
      if ((e as { code?: string })?.code === "P2025") return NextResponse.json({ error: "That was already removed." }, { status: 404 });
      console.error(`[api] ${req.method} ${new URL(req.url).pathname}:`, e);
      return NextResponse.json({ error: "Something went wrong. The details are in the FinanceOS log." }, { status: 500 });
    }
  };
}

export async function readBody<T = Record<string, unknown>>(req: Request): Promise<T> {
  const body = await req.json().catch(() => null);
  if (!body || typeof body !== "object") throw new UserError("That request couldn't be read.");
  return body as T;
}

// --- checking input -----------------------------------------------------------

/** Which item to change. Always checked: to Prisma, a missing id can mean "all of them". */
export function idInput(v: unknown): string {
  if (typeof v !== "string" || !v) throw new UserError("That request didn't say which item to change.");
  return v;
}

export function text(v: unknown, label: string, max = 80): string {
  const s = typeof v === "string" ? v.trim().replace(/\s+/g, " ") : "";
  if (!s) throw new UserError(`${label} is needed.`);
  if (s.length > max) throw new UserError(`${label} is too long.`);
  return s;
}

export function optionalText(v: unknown, max = 500): string | null {
  const s = typeof v === "string" ? v.trim() : "";
  if (s.length > max) throw new UserError("That text is too long.");
  return s || null;
}

export function money(v: unknown, label = "Amount", rule: "positive" | "not-negative" | "any" = "positive"): number {
  const n = parseMoney(v);
  if (n === null) throw new UserError(`${label} should be a number like 1,200.50.`);
  if (rule === "positive" && n <= 0) throw new UserError(`${label} should be more than zero.`);
  if (rule === "not-negative" && n < 0) throw new UserError(`${label} can't be negative.`);
  return n;
}

export function dayInput(v: unknown, label = "Date"): Day {
  if (!isDay(v)) throw new UserError(`${label} is needed.`);
  return v;
}

export function oneOf<T extends string>(v: unknown, options: readonly T[], label: string): T {
  if (!options.includes(v as T)) throw new UserError(`${label} isn't one of the choices.`);
  return v as T;
}
