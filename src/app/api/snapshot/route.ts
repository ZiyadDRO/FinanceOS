import { api } from "@/lib/api";
import { db } from "@/lib/db";
import { saveSnapshot } from "@/lib/finance";

/** Clears the net worth history and starts again from today. */
export const DELETE = api(async () => {
  await db.financialSnapshot.deleteMany();
  await saveSnapshot();
});
