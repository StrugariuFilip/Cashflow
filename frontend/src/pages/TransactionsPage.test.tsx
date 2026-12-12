import type { ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import TransactionsPage from "./TransactionsPage";

vi.mock("../components/PageLayout", () => ({
  default: ({ children }: { children: ReactNode }) => <>{children}</>,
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
      return jsonResponse({
        items: transactions,
        total: transactions.length,
        total_pages: transactions.length ? 1 : 0,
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

describe("TransactionsPage", () => {
  beforeEach(() => {
    sessionStorage.clear();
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
    const row = screen.getByText("October salary").closest("article");
    expect(row).not.toBeNull();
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
    const row = screen.getByText("October salary").closest("article");
    expect(row).not.toBeNull();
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
});
