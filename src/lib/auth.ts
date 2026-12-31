import { createHash, timingSafeEqual } from "node:crypto";
import { cookies, headers } from "next/headers";
import { createToken, isValidToken, SESSION_COOKIE, SESSION_DAYS } from "./session";

export async function startSession(): Promise<void> {
  // Safari drops "secure" cookies on http://localhost, so only ask for that over https.
  const https = (await headers()).get("x-forwarded-proto") === "https";
  (await cookies()).set(SESSION_COOKIE, await createToken(), {
    httpOnly: true, sameSite: "lax", path: "/", secure: https, maxAge: SESSION_DAYS * 86_400,
  });
}

export async function endSession(): Promise<void> {
  (await cookies()).delete(SESSION_COOKIE);
}

export async function isSignedIn(): Promise<boolean> {
  return isValidToken((await cookies()).get(SESSION_COOKIE)?.value);
}

const digest = (s: string) => createHash("sha256").update(s).digest();

/** Takes the same time whether the first or last letter is wrong. */
export const checkPassword = (input: string): boolean =>
  Boolean(process.env.APP_PASSWORD) && timingSafeEqual(digest(input), digest(process.env.APP_PASSWORD!));

// --- guessing ----------------------------------------------------------------

const FREE_TRIES = 5;
let failures = 0, lockedUntil = 0;

/** Seconds to wait before another try is allowed. */
export const waitSeconds = () => Math.max(0, Math.ceil((lockedUntil - Date.now()) / 1000));
export function recordTry(ok: boolean): void {
  if (ok) { failures = 0; lockedUntil = 0; return; }
  failures++;
  if (failures >= FREE_TRIES) lockedUntil = Date.now() + Math.min(300, 15 * 2 ** (failures - FREE_TRIES)) * 1000;
}
