import { api, UserError } from "@/lib/api";
import { checkPassword, recordTry, startSession, waitSeconds } from "@/lib/auth";
import { configProblem } from "@/lib/session";

async function signIn(password: unknown): Promise<void> {
  const problem = configProblem();
  if (problem) throw new UserError(`${problem} Close FinanceOS and start it again, and it will be fixed for you.`, 500);
  const wait = waitSeconds();
  if (wait) throw new UserError(`Too many tries. Wait ${wait} seconds and try again.`, 429);
  const ok = typeof password === "string" && checkPassword(password);
  recordTry(ok);
  if (!ok) throw new UserError("That password isn't right.", 401);
  await startSession();
}

export const POST = api(async (req) => {
  if (!req.headers.get("content-type")?.startsWith("application/x-www-form-urlencoded")) {
    const body = (await req.json().catch(() => null)) as { password?: unknown } | null;
    return signIn(body?.password);
  }
  // The form was sent before the page's script had loaded, so the browser needs a page back.
  const password = (await req.formData().catch(() => null))?.get("password");
  const ok = await signIn(password).then(() => true, () => false);
  return new Response(null, { status: 303, headers: { Location: ok ? "/" : "/login" } });
}, { open: true });
