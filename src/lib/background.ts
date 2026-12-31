import net from "node:net";
import { db } from "./db";
import { krakenEnabled } from "./kraken";
import { plaidEnabled } from "./plaid";
import { applyNewRules } from "./recategorize";
import { syncAll } from "./sync";
import { syncStatus } from "./sync-status";

const CHECK_MINUTES = 15;

/** How often to sync without being asked. AUTO_SYNC_HOURS=0 in .env turns it off. */
function syncHours(): number {
  const n = Number(process.env.AUTO_SYNC_HOURS ?? 6);
  return Number.isFinite(n) && n >= 0 ? n : 6;
}

let lastTry = 0;

async function syncIfDue(hours: number) {
  const { lastSyncedAt, connections } = await syncStatus();
  if (!connections) return;
  if (lastSyncedAt && Date.now() - Date.parse(lastSyncedAt) < hours * 3_600_000) return;
  if (Date.now() - lastTry < 3_600_000) return; // a bank that keeps failing is retried hourly at most
  lastTry = Date.now();
  const report = await syncAll();
  console.log(`[sync] ${report.results.map((r) => `${r.name} ${r.ok ? "ok" : "failed"}`).join(", ")}; ${report.added} new`);
}

/**
 * "localhost" can mean ::1 as well as 127.0.0.1, and browsers try ::1 first. Answering there too means
 * another program that opens the same port can't take over http://localhost.
 */
function answerOnIPv6(port: number) {
  const server = net.createServer((browser) => {
    const app = net.connect(port, "127.0.0.1");
    browser.on("error", () => app.destroy());
    app.on("error", () => browser.destroy());
    browser.pipe(app).pipe(browser);
  });
  server.on("error", (e) => console.error("[ipv6]", e.message)); // the site still works on 127.0.0.1
  server.listen(port, "::1").unref();
}

/** Runs once when the server starts. */
export function startBackground(): void {
  const g = globalThis as unknown as { financeosBackground?: boolean };
  if (g.financeosBackground) return;
  g.financeosBackground = true;

  if (process.env.NODE_ENV === "production" && Number(process.env.PORT)) answerOnIPv6(Number(process.env.PORT));

  const quietly = (what: string, job: () => Promise<unknown>) => job().catch((e) => console.error(`[${what}]`, e));
  void quietly("start", applyNewRules).then(() => {
    const hours = syncHours();
    if (process.env.NODE_ENV !== "production" || !hours || !(plaidEnabled || krakenEnabled)) return;
    // Checking often and syncing rarely means a computer that was asleep catches up soon after waking.
    setTimeout(() => quietly("sync", () => syncIfDue(hours)), 10_000);
    setInterval(() => quietly("sync", () => syncIfDue(hours)), CHECK_MINUTES * 60_000).unref();
  });
  for (const signal of ["SIGTERM", "SIGINT"] as const) process.once(signal, () => void db.$disconnect());
}
