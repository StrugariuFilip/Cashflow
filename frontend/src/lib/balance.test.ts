import { expect, it } from "vitest";

import type { Transaction } from "../types/transaction";
import { getBalanceSeries } from "./balance";

const transactions = ([
  ["income", "100.10", "2025-12-31"],
  ["expense", "150.30", "2026-11-05"],
  ["income", "20.20", "2026-12-10"],
  ["expense", "5.00", "2026-12-30"],
  ["income", "40.00", "2027-02-01"],
] as const).map(([type, amount, transaction_date]) => ({ type, amount, transaction_date }) as unknown as Transaction);

it.each([
  ["yearly", ["2026-10", "2026-11", "2026-12"]],
  ["daily", ["2026-12-27", "2026-12-28", "2026-12-29"]],
])("ends the %s series on the API balance, including future transactions", (_mode, keys) => {
  expect(getBalanceSeries(transactions, keys, "2026-12-28").at(-1)?.balance).toBe(5);
});

it("carries earlier balances, allows negatives, and stops at today", () => {
  expect(getBalanceSeries(transactions, ["2026-10", "2026-11", "2026-12", "2027-01"], "2026-12-28"))
    .toEqual([{ key: "2026-10", balance: 100.1 }, { key: "2026-11", balance: -50.2 }, { key: "2026-12", balance: 5 }]);
  expect(getBalanceSeries(transactions, ["2025-12"], "2026-12-28")).toEqual([{ key: "2025-12", balance: 100.1 }]);
  expect(getBalanceSeries(transactions, ["2027-01"], "2026-12-28")).toEqual([]);
});
