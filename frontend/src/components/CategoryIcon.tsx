import { getCategoryGroup } from "../lib/categories";
import type { Transaction } from "../types/transaction";

const paths = {
  income: "M12 4v11m-5-5 5 5 5-5M5 20h14",
  home: "m4 11 8-7 8 7M6 9.5V20h12V9.5",
  dining: "M7 3v18M4 3v5a3 3 0 0 0 6 0V3M17 21V3c-2.5 1.5-3.5 4.5-3.5 8.500H17",
  food: "M3 4h2l2.5 11h10l2.5-8H6M9 20h.01M16 20h.01",
  transport: "M5 16v3m14-3v3M4 16v-4l2-6h12l2 6v4H4Zm0-4h16M7.5 14h.01M16.5 14h.01",
  personal: "M12 20s-7.5-4.6-7.5-10A4.2 4.2 0 0 1 12 7.5 4.2 4.2 0 0 1 19.5 10c0 5.4-7.5 10-7.5 10Z",
  leisure: "M4 7h16v3a2 2 0 0 0 0 4v3H4v-3a2 2 0 0 0 0-4V7Z",
  other: "M4 4h8l8 8-8 8-8-8V4Zm4 4h.01",
};

export default function CategoryIcon({ transaction }: { transaction: Transaction }) {
  const group = getCategoryGroup(transaction.category).toLowerCase();
  const kind = transaction.type === "income" ? "income"
    : /dining|restaurant/i.test(transaction.category) ? "dining"
      : group in paths ? group as keyof typeof paths : "other";
  return (
    <span aria-hidden="true" className="flex size-11 shrink-0 items-center justify-center rounded-full bg-background text-muted">
      <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-5"><path d={paths[kind]} /></svg>
    </span>
  );
}
