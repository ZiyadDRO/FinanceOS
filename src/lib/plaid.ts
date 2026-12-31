import { Configuration, PlaidApi, PlaidEnvironments, type CountryCode, type Products } from "plaid";

const env = (process.env.PLAID_ENV || "sandbox").toLowerCase();
const secret = env === "production" ? process.env.PLAID_PRODUCTION_SECRET : process.env.PLAID_SANDBOX_SECRET;

export const plaidEnabled = Boolean(process.env.PLAID_CLIENT_ID && secret);

export const plaid = new PlaidApi(new Configuration({
  basePath: PlaidEnvironments[env] ?? PlaidEnvironments.sandbox,
  baseOptions: {
    timeout: 45_000, // without this, a dropped connection waits forever
    headers: { "PLAID-CLIENT-ID": process.env.PLAID_CLIENT_ID || "", "PLAID-SECRET": secret || "" },
  },
}));

const list = (value: string | undefined, fallback: string) =>
  (value || fallback).split(",").map((s) => s.trim()).filter(Boolean);
export const PLAID_PRODUCTS = list(process.env.PLAID_PRODUCTS, "transactions") as Products[];
export const PLAID_COUNTRY_CODES = list(process.env.PLAID_COUNTRY_CODES, "US") as CountryCode[];

export function accountType(plaidType: string): string {
  return ["depository", "credit", "investment", "loan"].includes(plaidType) ? plaidType : plaidType === "brokerage" ? "investment" : "other";
}

/** Problems only the account holder can fix, by signing in to the bank again. */
const NEEDS_SIGN_IN = new Set([
  "ITEM_LOGIN_REQUIRED", "PENDING_EXPIRATION", "PENDING_DISCONNECT", "INVALID_CREDENTIALS", "INVALID_MFA", "ITEM_LOCKED",
  "USER_SETUP_REQUIRED", "INSUFFICIENT_CREDENTIALS", "USER_PERMISSION_REVOKED", "ACCESS_NOT_GRANTED", "NO_ACCOUNTS",
]);
const GONE = new Set(["ITEM_NOT_FOUND", "INVALID_ACCESS_TOKEN"]);

const BUSY = new Set(["INTERNAL_SERVER_ERROR", "PLANNED_MAINTENANCE", "INSTITUTION_DOWN", "INSTITUTION_NOT_RESPONDING", "INSTITUTION_NOT_AVAILABLE"]);
const NETWORK = new Set(["ENOTFOUND", "EAI_AGAIN", "ECONNREFUSED", "ECONNRESET", "ENETUNREACH", "EHOSTUNREACH", "ERR_NETWORK"]);

export type PlaidProblem = { code: string; message: string; reconnect: boolean };

export function plaidProblem(e: unknown): PlaidProblem {
  const err = e as { code?: string; message?: string; response?: { status?: number; data?: { error_code?: string; error_message?: string; display_message?: string | null } } };
  const data = err.response?.data;
  const code = data?.error_code ?? err.code ?? "UNKNOWN";
  if (NEEDS_SIGN_IN.has(code)) return { code, reconnect: true, message: "Your bank wants you to sign in again." };
  if (GONE.has(code)) return { code, reconnect: false, message: "This connection no longer exists. Remove the account and connect it again." };
  if (BUSY.has(code)) return { code, reconnect: false, message: "Your bank isn't answering right now. It will be tried again." };
  if (code === "INVALID_API_KEYS") return { code, reconnect: false, message: "Plaid didn't accept your keys. Check the Plaid keys in .env." };
  if (data) return { code, reconnect: false, message: data.display_message || data.error_message || "Plaid couldn't reach your bank. It will be tried again." };
  if (code === "ECONNABORTED" || code === "ETIMEDOUT") return { code, reconnect: false, message: "Plaid took too long to answer. It will be tried again." };
  if (NETWORK.has(code)) return { code, reconnect: false, message: "Couldn't reach Plaid. Check your internet connection." };
  console.error("[plaid]", e);
  return { code, reconnect: false, message: "Plaid's answer couldn't be read. It will be tried again." };
}
