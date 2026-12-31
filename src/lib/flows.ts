import { kindOf, type Kinds } from "./categories";
import { words } from "./merchant";

// ---------------------------------------------------------------------------
// Where money went
// ---------------------------------------------------------------------------
// Every total in the app comes through flowOf(), so the dashboard, budgets,
// year view and forecast can't disagree about what counts as spending.
//
//   income     money you received
//   spending   money that left for good; refunds reduce it
//   investing  money you still own, somewhere else
//   transfer   between your own accounts, including paying off a card
// ---------------------------------------------------------------------------

export type Flow = "income" | "spending" | "investing" | "transfer";

export type FlowInput = {
  name: string;
  /** Positive = money out, negative = money in. */
  amount: number;
  category: string;
  excluded?: boolean;
  accountType?: string | null;
};

const REFUND = /\b(?:refund|refunded|reversal|reversed|return|returned|adjustment|credit adj|chargeback)\b/;

/** The flow, and how much it adds to that flow's total. Refunds are negative spending. */
export function flowOf(t: FlowInput, kinds: Kinds = {}): { flow: Flow; value: number } {
  if (t.excluded) return { flow: "transfer", value: 0 };
  switch (kindOf(t.category, kinds)) {
    case "income": return { flow: "income", value: -t.amount };
    case "investing": return { flow: "investing", value: t.amount };
    // Cash from an ATM is still yours. It counts once you log what you spent it on.
    case "cash":
    case "transfer": return { flow: "transfer", value: 0 };
  }
  if (t.amount < 0 && t.category === "Uncategorized") {
    const refund = t.accountType === "credit" || t.accountType === "loan" || REFUND.test(words(t.name));
    if (!refund) return { flow: "income", value: -t.amount };
  }
  return { flow: "spending", value: t.amount };
}
