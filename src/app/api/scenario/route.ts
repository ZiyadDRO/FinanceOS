import { api, money, readBody } from "@/lib/api";
import { loadFacts, loadForecastBasis } from "@/lib/finance";
import { project, type Changes } from "@/lib/forecast";

const FIELDS = { income: "Monthly income", spending: "Monthly spending", invest: "Monthly investing", expense: "One-time cost", windfall: "One-time money in" } as const;

/** The next year as things are, beside the next year with your changes. */
export const POST = api(async (req) => {
  const b = await readBody(req);
  const changes: Changes = {};
  for (const [k, label] of Object.entries(FIELDS) as [keyof typeof FIELDS, string][]) {
    if (b[k] === undefined || b[k] === "" || b[k] === null) continue;
    changes[k] = money(b[k], label, k === "expense" || k === "windfall" ? "not-negative" : "any");
  }
  if (b.yearlyReturn !== undefined) changes.yearlyReturn = Math.min(0.5, Math.max(-0.5, Number(b.yearlyReturn) || 0));
  const basis = await loadForecastBasis(await loadFacts());
  return { base: project(basis, 365), changed: project(basis, 365, changes) };
});
