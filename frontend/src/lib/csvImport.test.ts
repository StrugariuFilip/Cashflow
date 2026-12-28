import { expect, it } from "vitest";

import { findDuplicateLines, previewTransactionsCsv, type CsvTransaction } from "./csvImport";

const existing: CsvTransaction[] = [
  { type: "expense", amount: "45.50", category: "Food", description: "Lunch", transaction_date: "2026-12-01" },
  { type: "expense", amount: "10.00", category: "Food", description: null, transaction_date: "2026-12-02" },
  { type: "expense", amount: "5.00", category: "Food", description: "=note", transaction_date: "2026-12-03" },
];

it("marks only rows that match date, amount, type, category and description", () => {
  const { rows } = previewTransactionsCsv([
    "type,amount,category,date,description",
    "expense,45.5,Food,01.12.2026,Lunch",
    "expense,45.50,Food,2026-12-02,Lunch",
    "expense,45.51,Food,2026-12-01,Lunch",
    "income,45.50,Food,2026-12-01,Lunch",
    "expense,45.50,Transport,2026-12-01,Lunch",
    "expense,45.50,Food,2026-12-01,Dinner",
    "expense,10,Food,2026-12-02,",
    "expense,5,Food,2026-12-03,'=note",
    "expense,wrong,Food,2026-12-01,Lunch",
  ].join("\n"));

  expect([...findDuplicateLines(rows, existing)]).toEqual([2, 8, 9]);
});
