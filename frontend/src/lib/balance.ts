import type { Transaction } from "../types/transaction";

/**
 * Running balance at the end of each ascending period key ("YYYY-MM" or "YYYY-MM-DD"), up to today.
 * The API balance counts transactions dated after today, so the current point does too.
 */
export function getBalanceSeries(transactions: Transaction[], keys: string[], today: string) {
  const sorted = [...transactions].sort((a, b) => a.transaction_date.localeCompare(b.transaction_date));
  let next = 0;
  let cents = 0;
  return keys
    .filter((key) => key <= today.slice(0, key.length))
    .map((key) => {
      const isCurrent = key === today.slice(0, key.length);
      for (; next < sorted.length && (isCurrent || sorted[next].transaction_date.slice(0, key.length) <= key); next += 1) {
        const amount = Math.round(Number(sorted[next].amount) * 100);
        if (Number.isFinite(amount)) cents += sorted[next].type === "income" ? amount : -amount;
      }
      return { key, balance: cents / 100 };
    });
}
