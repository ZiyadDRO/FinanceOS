import { api } from "@/lib/api";
import { groqEnabled } from "@/lib/groq";
import { syncStatus } from "@/lib/sync-status";

/** Small enough for the page to ask for every minute. */
export const GET = api(async () => ({ ...(await syncStatus()), copilot: groqEnabled }));
