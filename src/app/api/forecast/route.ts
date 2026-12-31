import { api } from "@/lib/api";
import { loadFacts, loadForecastBasis } from "@/lib/finance";
import { project } from "@/lib/forecast";

const clampDays = (v: unknown, fallback: number) => Math.min(365, Math.max(7, Math.round(Number(v)) || fallback));

export const GET = api(async (req) => {
  const basis = await loadForecastBasis(await loadFacts());
  return { basis, ...project(basis, clampDays(new URL(req.url).searchParams.get("days"), 30)) };
});
