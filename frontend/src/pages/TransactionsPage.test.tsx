import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { toast } from "sonner";
import { beforeEach, describe, expect, it, vi } from "vitest";

import TransactionsPage from "./TransactionsPage";

vi.mock("../components/PageLayout", () => ({
  default: ({ actions, children }: { actions?: ReactNode; children: ReactNode }) => <>{actions}{children}</>,
}));

vi.mock("sonner", () => ({
  toast: {
    error: vi.fn(),
    success: vi.fn(),
    warning: vi.fn(),
  },
}));

type TestTransaction = {
  id: number;
  user_id: number;
  type: "income" | "expense";
  amount: string;
  category: string;
  description: string | null;
  transaction_date: string;
};

function jsonResponse(body: unknown, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
  } as Response;
}

function mockApi(initialTransactions: TestTransaction[] = []) {
  let transactions = [...initialTransactions];
  let nextId = Math.max(0, ...transactions.map((transaction) => transaction.id)) + 1;

  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    const url = String(input);
    const method = init?.method ?? "GET";

    if (url.includes("/transactions/history")) {
      const params = new URL(url).searchParams;
      const type = params.get("type");
      const pageSize = Number(params.get("page_size"));
      const start = (Number(params.get("page") ?? 1) - 1) * pageSize;
      const items = transactions
        .filter((transaction) => !type || transaction.type === type)
        .sort((a, b) => b.transaction_date.localeCompare(a.transaction_date));
      return jsonResponse({
        items: items.slice(start, start + pageSize),
        total: items.length,
        total_pages: Math.ceil(items.length / pageSize),
        categories: [...new Set(transactions.map((transaction) => transaction.category))],
      });
    }

    if (url.endsWith("/dashboard/summary")) {
      const income = transactions
        .filter((transaction) => transaction.type === "income")
        .reduce((total, transaction) => total + Number(transaction.amount), 0);
      const expenses = transactions
        .filter((transaction) => transaction.type === "expense")
        .reduce((total, transaction) => total + Number(transaction.amount), 0);
      return jsonResponse({
        total_income: income.toFixed(2),
        total_expenses: expenses.toFixed(2),
        balance: (income - expenses).toFixed(2),
      });
    }

    if (url.endsWith("/budgets")) return jsonResponse([]);

    if (url.endsWith("/transactions") && method === "POST") {
      const body = JSON.parse(String(init?.body)) as Omit<TestTransaction, "id" | "user_id">;
      const created: TestTransaction = { ...body, id: nextId++, user_id: 1 };
      transactions = [...transactions, created];
      return jsonResponse(created, 201);
    }

    if (url.endsWith("/transactions")) return jsonResponse(transactions);

    if (url.endsWith("/transactions/import")) {
      const { transactions: rows } = JSON.parse(String(init?.body)) as { transactions: Omit<TestTransaction, "id" | "user_id">[] };
      const imported = rows.map((row) => ({ ...row, id: nextId++, user_id: 1 }));
      transactions = [...transactions, ...imported];
      return jsonResponse(imported, 201);
    }

    const transactionUrl = url.match(/\/transactions\/(\d+)$/);
    if (transactionUrl && method === "PATCH") {
      const id = Number(transactionUrl[1]);
      const body = JSON.parse(String(init?.body)) as Partial<TestTransaction>;
      const existing = transactions.find((transaction) => transaction.id === id);
      if (!existing) return jsonResponse({ detail: "Not found" }, 404);
      const updated = { ...existing, ...body };
      transactions = transactions.map((transaction) => transaction.id === id ? updated : transaction);
      return jsonResponse(updated);
    }

    if (transactionUrl && method === "DELETE") {
      const id = Number(transactionUrl[1]);
      transactions = transactions.filter((transaction) => transaction.id !== id);
      return jsonResponse(null, 204);
    }

    throw new Error(`Unexpected API request: ${method} ${url}`);
  });

  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

function renderTransactionsPage() {
  return render(
    <MemoryRouter>
      <TransactionsPage />
    </MemoryRouter>,
  );
}

const existingTransaction: TestTransaction = {
  id: 12,
  user_id: 1,
  type: "income",
  amount: "2150.00",
  category: "Work / Salary",
  description: "October salary",
  transaction_date: "2026-10-01",
};

async function addIncome(user: ReturnType<typeof userEvent.setup>, description: string) {
  await user.click(await screen.findByRole("button", { name: "Add transaction" }));
  const dialog = screen.getByRole("dialog", { name: "Add transaction" });
  await user.click(within(dialog).getByRole("button", { name: "Income" }));
  await user.type(within(dialog).getByLabelText(/Amount/), "50");
  await user.click(within(dialog).getByRole("button", { name: "Category group" }));
  await user.click(within(dialog).getByRole("option", { name: /Work/ }));
  await user.click(within(dialog).getByRole("button", { name: "Transaction subcategory" }));
  await user.click(within(dialog).getByRole("option", { name: /Salary/ }));
  await user.type(within(dialog).getByLabelText(/Description/), description);
  await user.click(within(dialog).getByRole("button", { name: "Add transaction" }));
}

/** Lets one write succeed, then makes every later request fail. */
function failAfterWrite(method: "POST" | "DELETE", api: ReturnType<typeof mockApi>) {
  let written = false;
  const fetchMock = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
    if (written) return jsonResponse({ detail: "Refresh failed" }, 500);
    if (init?.method === method) written = true;
    return api(input, init);
  });
  vi.stubGlobal("fetch", fetchMock);
}

describe("TransactionsPage", () => {
  beforeEach(() => {
    sessionStorage.clear();
    vi.clearAllMocks();
  });

  it("shows a new transaction on page 1 when there are several pages", async () => {
    const user = userEvent.setup();
    mockApi(Array.from({ length: 25 }, (_, index) => ({ ...existingTransaction, id: index + 1, description: `Old ${index + 1}` })));
    renderTransactionsPage();
    await user.click(await screen.findByRole("button", { name: "Next" }));
    await screen.findByText(/Page 2 of 3/);

    await addIncome(user, "Fresh salary");

    expect(await screen.findByText(/^1–10 of 26 · Page 1 of 3$/)).toBeInTheDocument();
    expect(await screen.findByText("Fresh salary")).toBeInTheDocument();
  });

  it("closes the form after saving, even when the refresh fails", async () => {
    const user = userEvent.setup();
    failAfterWrite("POST", mockApi([existingTransaction]));
    renderTransactionsPage();
    await screen.findByText("October salary");

    await addIncome(user, "Fresh salary");

    expect(await screen.findByText("Transactions could not be loaded")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Add transaction" })).not.toBeInTheDocument();
    expect(vi.mocked(toast.success).mock.calls[0][0]).toBe("Transaction added.");
  });

  it("closes the delete confirmation after deleting, even when the refresh fails", async () => {
    const user = userEvent.setup();
    failAfterWrite("DELETE", mockApi([existingTransaction]));
    renderTransactionsPage();
    await user.click(await screen.findByRole("button", { name: "Actions for October salary" }));
    await user.click(screen.getByRole("button", { name: "Delete" }));

    await user.click(screen.getByRole("button", { name: "Yes, delete" }));

    expect(await screen.findByText("Transactions could not be loaded")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Delete this transaction?" })).not.toBeInTheDocument();
    expect(toast.success).toHaveBeenCalledWith("Transaction deleted.");
  });

  it("shows form validation errors and does not create an invalid transaction", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi();
    renderTransactionsPage();

    await user.click(await screen.findByRole("button", { name: "Add transaction" }));
    const dialog = screen.getByRole("dialog", { name: "Add transaction" });
    await user.click(within(dialog).getByRole("button", { name: "Income" }));
    await user.type(within(dialog).getByLabelText(/Amount/), "0");
    await user.click(within(dialog).getByRole("button", { name: "Add transaction" }));

    expect(await within(dialog).findByText("Enter an amount greater than 0.")).toBeInTheDocument();
    expect(within(dialog).getByText("Choose a category group.")).toBeInTheDocument();
    expect(fetchMock).not.toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/transactions$/),
      expect.objectContaining({ method: "POST" }),
    );
  });

  it("creates a transaction with the selected type, category, amount, and description", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi();
    renderTransactionsPage();

    await user.click(await screen.findByRole("button", { name: "Add transaction" }));
    const dialog = screen.getByRole("dialog", { name: "Add transaction" });
    await user.click(within(dialog).getByRole("button", { name: "Income" }));
    await user.type(within(dialog).getByLabelText(/Amount/), "1200.50");
    await user.click(within(dialog).getByRole("button", { name: "Category group" }));
    await user.click(within(dialog).getByRole("option", { name: /Work/ }));
    await user.click(within(dialog).getByRole("button", { name: "Transaction subcategory" }));
    await user.click(within(dialog).getByRole("option", { name: /Salary/ }));
    await user.type(within(dialog).getByLabelText(/Description/), "Monthly pay");
    await user.click(within(dialog).getByRole("button", { name: "Add transaction" }));

    expect(await screen.findByText("Monthly pay")).toBeInTheDocument();
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/transactions$/),
      expect.objectContaining({
        method: "POST",
        body: expect.stringContaining('"category":"Work / Salary"'),
      }),
    );
    expect(screen.queryByRole("dialog", { name: "Add transaction" })).not.toBeInTheDocument();
  });

  it("updates a transaction using PATCH", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi([existingTransaction]);
    renderTransactionsPage();

    await screen.findByText("October salary");
    const row = screen.getByText("October salary").closest("li");
    expect(row).not.toBeNull();
    await user.click(within(row as HTMLElement).getByRole("button", { name: "Actions for October salary" }));
    await user.click(within(row as HTMLElement).getByRole("button", { name: "Edit" }));

    const dialog = screen.getByRole("dialog", { name: "Edit transaction" });
    const amountInput = within(dialog).getByLabelText(/Amount/);
    fireEvent.change(amountInput, { target: { value: "2300" } });
    await user.click(within(dialog).getByRole("button", { name: "Save with PATCH" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/transactions\/12$/),
      expect.objectContaining({
        method: "PATCH",
        body: expect.stringContaining('"amount":2300'),
      }),
    ));
    expect(await screen.findByText("2,300.00")).toBeInTheDocument();
    expect(screen.queryByRole("dialog", { name: "Edit transaction" })).not.toBeInTheDocument();
  });

  it("asks for confirmation before deleting, then removes the transaction", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi([existingTransaction]);
    renderTransactionsPage();

    await screen.findByText("October salary");
    const row = screen.getByText("October salary").closest("li");
    expect(row).not.toBeNull();
    await user.click(within(row as HTMLElement).getByRole("button", { name: "Actions for October salary" }));
    await user.click(within(row as HTMLElement).getByRole("button", { name: "Delete" }));

    const dialog = screen.getByRole("dialog", { name: "Delete this transaction?" });
    expect(within(dialog).getByText(/will be permanently deleted/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole("button", { name: "Yes, delete" }));

    await waitFor(() => expect(fetchMock).toHaveBeenCalledWith(
      expect.stringMatching(/\/api\/v1\/transactions\/12$/),
      expect.objectContaining({ method: "DELETE" }),
    ));
    expect(await screen.findByText("No transactions yet")).toBeInTheDocument();
  });

  it("groups the date order by day and shows active filters as removable labels", async () => {
    const user = userEvent.setup();
    const dayKey = (offset: number) => {
      const date = new Date();
      date.setDate(date.getDate() + offset);
      return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
    };
    const fetchMock = mockApi([
      { ...existingTransaction, id: 1, description: "Coffee", transaction_date: dayKey(0) },
      { ...existingTransaction, id: 2, description: "Bus", transaction_date: dayKey(-1) },
      existingTransaction,
    ]);
    renderTransactionsPage();

    await screen.findByText("Coffee");
    expect(screen.getAllByRole("heading", { level: 2 }).map((heading) => heading.textContent)).toEqual(["Today", "Yesterday", "Oct 1, 2026"]);

    await user.click(screen.getByRole("button", { name: "Filters" }));
    await user.click(screen.getByRole("button", { name: "Filter by category" }));
    await user.click(screen.getByRole("option", { name: /Salary/ }));
    expect(screen.getByRole("button", { name: "Filters, 1 active" })).toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(expect.stringContaining("category=Work+%2F+Salary"), expect.anything());

    await user.click(screen.getByRole("button", { name: /^Remove filter/ }));
    expect(screen.queryByRole("list", { name: "Active filters" })).not.toBeInTheDocument();
    expect(fetchMock).toHaveBeenLastCalledWith(expect.not.stringContaining("category="), expect.anything());
  });

  it("shows the filtered count next to the full count and fades the total that does not apply", async () => {
    const user = userEvent.setup();
    mockApi([existingTransaction, { ...existingTransaction, id: 13, type: "expense", description: "Lunch" }]);
    renderTransactionsPage();
    await screen.findByText("Lunch");
    const totals = within(screen.getByRole("region", { name: "Totals" }));
    expect(totals.getByText("2")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Income" }));
    expect(await totals.findByText("1 of 2")).toBeInTheDocument();
    expect(totals.getByText("Expenses").parentElement).toHaveClass("opacity-40");
    expect(totals.getByText("Income").parentElement).not.toHaveClass("opacity-40");
  });

  it("imports only the selected CSV rows and leaves duplicates unselected at first", async () => {
    const user = userEvent.setup();
    const fetchMock = mockApi([existingTransaction]);
    renderTransactionsPage();
    await screen.findByText("October salary");
    await user.click(screen.getByRole("button", { name: "Import CSV" }));
    const dialog = screen.getByRole("dialog", { name: "Import transactions" });
    await user.upload(within(dialog).getByLabelText(/Browse files/), new File([[
      "type,amount,category,date,description",
      "income,2150,Work / Salary,2026-10-01,October salary",
      "expense,20,Food,2026-10-02,Lunch",
      "expense,30,Food,2026-10-03,Dinner",
      "expense,wrong,Food,2026-10-04,Broken",
    ].join("\n")], "rows.csv", { type: "text/csv" }));

    const importButton = await within(dialog).findByRole("button", { name: "Import 2 selected" });
    const line = (number: number) => within(dialog).getByRole("checkbox", { name: `Select line ${number}` });
    const selectAll = within(dialog).getByRole("checkbox", { name: "Select all ready rows" });
    expect(within(dialog).getByText("Possible duplicate")).toBeInTheDocument();
    expect(line(2)).not.toBeChecked();
    expect(line(5)).toBeDisabled();
    expect(selectAll).toBeChecked();

    await user.click(selectAll);
    expect(importButton).toHaveTextContent("Import 0 selected");
    expect(importButton).toBeDisabled();
    await user.click(selectAll);
    expect(importButton).toHaveTextContent("Import 2 selected");
    expect(line(2)).not.toBeChecked();
    expect(line(5)).not.toBeChecked();
    await user.click(line(3));
    expect(selectAll).toBePartiallyChecked();

    await user.click(line(2));
    await user.click(importButton);

    await waitFor(() => expect(dialog).not.toBeInTheDocument());
    const importCall = fetchMock.mock.calls.find(([url]) => String(url).endsWith("/transactions/import"));
    const body = JSON.parse(String(importCall?.[1]?.body)) as { transactions: TestTransaction[] };
    expect(body.transactions.map((row) => row.description)).toEqual(["October salary", "Dinner"]);
  });
});
