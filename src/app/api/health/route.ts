import { NextResponse } from "next/server";
import { db } from "@/lib/db";

export const dynamic = "force-dynamic";

/** Lets the launcher and the offline page check that this is FinanceOS, and that it can reach its data. */
export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json({ app: "financeos", ok: true, build: process.env.FINANCEOS_BUILD ?? null }, { headers: { "Cache-Control": "no-store" } });
  } catch {
    return NextResponse.json({ app: "financeos", ok: false }, { status: 503 });
  }
}
