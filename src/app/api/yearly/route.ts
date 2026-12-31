import { api } from "@/lib/api";
import { loadKinds } from "@/lib/data";
import { db } from "@/lib/db";
import { loadFacts } from "@/lib/finance";
import { yearView } from "@/lib/totals";

export const GET = api(async (req) => {
  const [facts, budgets, kinds] = await Promise.all([loadFacts(), db.budget.findMany(), loadKinds()]);
  const last = facts.txns[0]?.day ?? facts.today, first = facts.txns.at(-1)?.day ?? facts.today;
  const [firstYear, lastYear] = [first, last].map((d) => Number(d.slice(0, 4)));
  const asked = Number(new URL(req.url).searchParams.get("year"));
  const year = asked >= firstYear && asked <= lastYear ? asked : lastYear;
  const m = (day: string) => Number(day.slice(5, 7)) - 1;
  return {
    years: Array.from({ length: lastYear - firstYear + 1 }, (_, i) => lastYear - i),
    ...yearView(facts.txns, budgets, kinds, year, {
      from: year === firstYear ? m(first) : 0,
      to: year === lastYear ? m(last) : 11,
      partial: year === lastYear && last.slice(0, 7) === facts.today.slice(0, 7),
    }),
  };
});
