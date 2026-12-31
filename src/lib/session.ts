import { jwtVerify, SignJWT } from "jose";

// Used by both the middleware and the API, so it can't import anything Node-only.

export const SESSION_COOKIE = "financeos_session";
export const SESSION_DAYS = 30;

/** Missing or guessable settings stop sign-in, rather than falling back to a known secret. */
export function configProblem(): string | null {
  const secret = process.env.AUTH_SECRET ?? "", password = process.env.APP_PASSWORD ?? "";
  if (secret.length < 16 || secret === "a-long-random-string") return "AUTH_SECRET is missing or too short in .env.";
  if (!password) return "APP_PASSWORD is missing in .env.";
  return null;
}

/** The password is part of the key, so changing it signs every browser out. */
function key(): Uint8Array {
  const problem = configProblem();
  if (problem) throw new Error(problem);
  return new TextEncoder().encode(`${process.env.AUTH_SECRET}\n${process.env.APP_PASSWORD}`);
}

export const createToken = () =>
  new SignJWT({ sub: "owner" }).setProtectedHeader({ alg: "HS256" }).setIssuedAt().setExpirationTime(`${SESSION_DAYS}d`).sign(key());

export async function isValidToken(token: string | undefined): Promise<boolean> {
  if (!token) return false;
  try { await jwtVerify(token, key(), { algorithms: ["HS256"] }); return true; } catch { return false; }
}
