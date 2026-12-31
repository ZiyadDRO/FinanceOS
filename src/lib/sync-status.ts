import { db } from "./db";
import { krakenEnabled } from "./kraken";
import { plaidEnabled } from "./plaid";

/** After this long without a sync, balances are described as out of date. */
const STALE_HOURS = 30;

export type SyncStatus = {
  /** ISO time of the oldest connection's last good sync, or null if nothing has synced. */
  lastSyncedAt: string | null;
  /** ISO time of the newest one, which changes whenever new numbers may have arrived. */
  latest: string | null;
  stale: boolean;
  running: boolean;
  /** A newly connected bank is still sending its history. */
  preparing: boolean;
  /** Connections that need you. */
  problems: { id: string; institution: string; reconnect: boolean; message: string }[];
  connections: number;
  configured: { plaid: boolean; kraken: boolean };
};

// Shared through globalThis so every route in this server sees the same run.
const state = globalThis as unknown as { financeosSync?: Promise<unknown> | null; financeosLooks?: { count: number; timer?: NodeJS.Timeout } | null };
export const currentSync = () => state.financeosSync ?? null;
export const setCurrentSync = (p: Promise<unknown> | null) => { state.financeosSync = p; };

/** Seconds between looks. Plaid needs a few minutes to gather a new bank's history. */
const LOOK_AGAIN = [5, 10, 20, 30, 60, 120, 300, 600];

/** Syncs again shortly, for as long as a bank is still sending its history (within reason). */
export function lookAgain(preparing: boolean, sync: () => Promise<unknown>) {
  const looks = state.financeosLooks ?? { count: 0 };
  clearTimeout(looks.timer);
  const seconds = LOOK_AGAIN[looks.count];
  if (!preparing || !seconds) { state.financeosLooks = null; return; }
  const timer = setTimeout(() => void sync().catch((e) => console.error("[sync]", e)), seconds * 1000);
  timer.unref();
  state.financeosLooks = { count: looks.count + 1, timer };
}

export async function syncStatus(): Promise<SyncStatus> {
  const [items, kraken] = await Promise.all([
    db.plaidItem.findMany({ where: { status: { not: "disconnected" } } }),
    db.account.findFirst({ where: { source: "kraken" } }),
  ]);
  const problems = items.filter((i) => i.status === "login_required" || i.errorCode).map((i) => ({
    id: i.id, institution: i.institution, reconnect: i.status === "login_required",
    message: i.errorMessage ?? "The last sync didn't finish.",
  }));
  const times = [
    ...items.filter((i) => i.status !== "login_required").map((i) => i.lastSyncedAt),
    ...(kraken ? [kraken.lastSyncedAt] : []),
  ].filter((d): d is Date => d !== null);
  const oldest = times.length ? new Date(Math.min(...times.map((t) => t.getTime()))) : null;
  const newest = times.length ? new Date(Math.max(...times.map((t) => t.getTime()))) : null;
  return {
    lastSyncedAt: oldest?.toISOString() ?? null,
    latest: newest?.toISOString() ?? null,
    stale: oldest !== null && Date.now() - oldest.getTime() > STALE_HOURS * 3_600_000,
    running: currentSync() !== null,
    preparing: Boolean(state.financeosLooks),
    problems, connections: items.length + (kraken ? 1 : 0),
    configured: { plaid: plaidEnabled, kraken: krakenEnabled },
  };
}
