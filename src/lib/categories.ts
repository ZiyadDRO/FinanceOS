/** What a category means for your totals. */
export type Kind = "spending" | "income" | "investing" | "transfer" | "cash";

/** Everyone starts with these. More can be added, and most can be renamed or removed. */
export const DEFAULT_CATEGORIES = [
  "Charity", "Dining", "Entertainment", "Fees", "Groceries", "Health", "Housing", "Income", "Insurance",
  "Investments", "Shopping", "Software", "Subscriptions", "Transfer", "Transportation", "Travel",
  "Uncategorized", "Utilities",
];

/** Categories the maths depends on. They can't be renamed or removed. */
export const BUILT_IN: Record<string, Kind> = {
  Income: "income",
  Transfer: "transfer",
  Investments: "investing",
  Cash: "cash",
  Uncategorized: "spending",
};
export const isBuiltIn = (name: string) => Object.hasOwn(BUILT_IN, name);

export type Kinds = Record<string, Kind>;
export const kindOf = (category: string, kinds: Kinds = {}): Kind =>
  isBuiltIn(category) ? BUILT_IN[category] : kinds[category] ?? "spending";

/** Plaid's own category for a transaction → ours. The most specific prefix wins. */
const PLAID: Array<[string, string]> = [
  ["LOAN_PAYMENTS_CREDIT_CARD_PAYMENT", "Transfer"],
  ["LOAN_PAYMENTS_MORTGAGE_PAYMENT", "Housing"],
  ["LOAN_PAYMENTS_CAR_PAYMENT", "Transportation"],
  ["TRANSFER_OUT_INVESTMENT_AND_RETIREMENT_FUNDS", "Investments"],
  ["TRANSFER_IN_INVESTMENT_AND_RETIREMENT_FUNDS", "Investments"],
  ["TRANSFER_OUT_WITHDRAWAL", "Cash"],
  ["TRANSFER_", "Transfer"],
  ["INCOME_", "Income"],
  ["BANK_FEES_", "Fees"],
  ["FOOD_AND_DRINK_GROCERIES", "Groceries"],
  ["FOOD_AND_DRINK_", "Dining"],
  ["ENTERTAINMENT_", "Entertainment"],
  ["GENERAL_MERCHANDISE_SUPERSTORES", "Groceries"],
  ["GENERAL_MERCHANDISE_", "Shopping"],
  ["HOME_IMPROVEMENT_", "Housing"],
  ["MEDICAL_", "Health"],
  ["PERSONAL_CARE_", "Health"],
  ["GENERAL_SERVICES_INSURANCE", "Insurance"],
  ["GENERAL_SERVICES_AUTOMOTIVE", "Transportation"],
  ["GENERAL_SERVICES_POSTAGE_AND_SHIPPING", "Shopping"],
  ["GOVERNMENT_AND_NON_PROFIT_DONATIONS", "Charity"],
  ["TRANSPORTATION_", "Transportation"],
  ["TRAVEL_", "Travel"],
  ["RENT_AND_UTILITIES_RENT", "Housing"],
  ["RENT_AND_UTILITIES_", "Utilities"],
];

export type PlaidCategory = { primary?: string; detailed?: string; confidence_level?: string | null };

export function fromPlaid(pfc?: PlaidCategory | null): string | null {
  const detailed = pfc?.detailed ?? "";
  if (!detailed || pfc?.confidence_level === "LOW") return null;
  return PLAID.find(([prefix]) => detailed.startsWith(prefix))?.[1] ?? null;
}
