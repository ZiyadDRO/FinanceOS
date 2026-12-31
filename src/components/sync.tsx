"use client";
import clsx from "clsx";
import { CircleAlert, Loader2, RefreshCw } from "lucide-react";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { refreshAll, send, useApi } from "@/lib/client";
import { timeAgo } from "@/lib/dates";
import type { SyncStatus } from "@/lib/sync-status";
import type { SyncReport } from "@/lib/sync";
import { toast, toastError } from "./toast";

export type Status = SyncStatus & { copilot: boolean };
export const useStatus = () => useApi<Status>("/api/status", { refreshInterval: (s) => (s?.running || s?.preparing ? 4000 : 60_000) }).data;

/** FinanceOS also syncs by itself. When it has, the open page shows the new numbers. */
export function useFreshNumbers() {
  const latest = useStatus()?.latest;
  const seen = useRef(latest);
  useEffect(() => {
    if (seen.current && latest && latest !== seen.current) void refreshAll();
    if (latest) seen.current = latest;
  }, [latest]);
}

let running = false;

export function useSync() {
  const status = useStatus();
  const [mine, setMine] = useState(false);
  const sync = async () => {
    if (running) return;
    running = true;
    setMine(true);
    try {
      const r = await send<SyncReport>("POST", "/api/sync");
      const failed = r.results.filter((x) => !x.ok);
      const news = r.added ? `${r.added} new transaction${r.added === 1 ? "" : "s"}` : "no new transactions";
      if (failed.length < r.results.length) toast(r.preparing ? "Your bank is still sending its history. It will appear here by itself in a few minutes." : `Synced: ${news}`);
      for (const f of failed.slice(0, 2)) toastError(`${f.name}: ${f.message}`);
    } catch (e) { toastError(e); } finally { running = false; setMine(false); }
  };
  return { sync, syncing: mine || Boolean(status?.running), status };
}

/** Says how fresh the numbers are, and refreshes them. */
export function SyncButton({ compact }: { compact?: boolean }) {
  const { sync, syncing, status } = useSync();
  const router = useRouter();
  const problem = status?.problems.find((p) => p.reconnect) ?? status?.problems[0];
  const linked = Boolean(status?.connections);
  const text = syncing ? "Syncing…" : problem?.reconnect ? `Reconnect ${problem.institution}` : !status ? "" : !linked ? "Connect a bank" : status.preparing ? "Getting your history…" : status.lastSyncedAt ? `Updated ${timeAgo(status.lastSyncedAt)}` : "Not synced yet";
  const go = () => (problem?.reconnect || (status && !linked) ? router.push("/accounts") : sync());
  const Icon = syncing ? Loader2 : problem ? CircleAlert : RefreshCw;
  const tone = problem ? "text-bad" : status?.stale ? "text-warn" : "text-ink-2";

  if (compact) return (
    <button type="button" onClick={go} disabled={syncing} aria-label={text ? `${text}. Sync now` : "Sync now"} className={clsx("inline-flex h-10 w-10 items-center justify-center rounded-control hover:bg-sunken", tone)}>
      <Icon size={19} className={clsx(syncing && "animate-spin")} aria-hidden />
    </button>
  );
  return (
    <button type="button" onClick={go} disabled={syncing} title={problem?.message ?? "Sync now"}
      className={clsx("flex w-full items-center gap-3 rounded-control px-3 py-2 text-left text-sm transition-colors hover:bg-panel", tone)}>
      <Icon size={17} className={clsx("shrink-0", syncing && "animate-spin")} aria-hidden /><span className="truncate">{text}</span>
    </button>
  );
}
