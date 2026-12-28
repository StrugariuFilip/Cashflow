import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

import { saveToken } from "../lib/auth";
import CashFlowPet from "./CashFlowPet";

const today = new Date();
const thisMonth = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-01`;
const expense = (id: number, amount: string, category: string) => ({ id, type: "expense", amount, category, description: null, transaction_date: thisMonth });
const overLimit = { id: 4, name: "FOOD", group_type: "spending", target_amount: "500.00", total_contributed: "0", current_period_spending: "2241.43", progress_percentage: 100 };
const reachedGoal = { id: 5, name: "Ski trip", group_type: "savings", target_amount: "900.00", total_contributed: "900.00", current_period_spending: "0", progress_percentage: 100 };

let account = 0;

function mockApi(groups: unknown, transactions: unknown[] = []) {
  const request = vi.fn(async (url: string) => {
    if (groups === null) throw new TypeError("offline");
    return { ok: true, json: async () => (url.endsWith("/groups") ? groups : url.endsWith("/transactions") ? transactions : []) };
  });
  vi.stubGlobal("fetch", request);
  return request;
}

function renderPet() {
  return render(<MemoryRouter><CashFlowPet /></MemoryRouter>);
}

beforeEach(() => {
  localStorage.clear();
  account += 1;
  saveToken(`x.${btoa(JSON.stringify({ sub: String(account) }))}.x`);
});

const mood = () => document.querySelector(".pet-trigger [data-mood]")?.getAttribute("data-mood");

it("warns about a passed group limit until the panel is opened, also after changing the page", async () => {
  const user = userEvent.setup();
  const request = mockApi([overLimit, reachedGoal]);
  const first = renderPet();

  const trigger = await screen.findByRole("button", { name: "Open Flow companion, 1 new message" });
  expect(mood()).toBe("worried");
  expect(request).toHaveBeenCalledTimes(3);

  await user.click(trigger);
  const panel = screen.getByRole("dialog", { name: "Flow" });
  for (const text of ["Group limit passed", "FOOD", "+1,741.43", "Limit 500.00", "Spent 2,241.43"]) expect(panel).toHaveTextContent(text);
  expect(screen.getByRole("link", { name: "Open shared plans" })).toHaveAttribute("href", "/goals");

  await user.keyboard("{Escape}");
  expect(screen.queryByRole("dialog")).not.toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Open Flow companion" })).toBeInTheDocument();

  first.unmount();
  renderPet();
  expect(screen.getByRole("button", { name: "Open Flow companion" })).toBeInTheDocument();
  expect(mood()).toBe("worried");
  expect(request).toHaveBeenCalledTimes(3);
});

it("is happy about a reached group goal and opens on that message", async () => {
  const user = userEvent.setup();
  mockApi([reachedGoal], [expense(1, "50.00", "Food")]);
  renderPet();

  await user.click(await screen.findByRole("button", { name: "Open Flow companion, 1 new message" }));
  expect(mood()).toBe("happy");
  expect(screen.getByText("A shared goal is complete")).toBeInTheDocument();
});

it("stays normal and silent when the background request fails", async () => {
  const request = mockApi(null);
  renderPet();

  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(mood()).toBe("normal");
  expect(screen.getByRole("button", { name: "Open Flow companion" })).toBeInTheDocument();
  expect(screen.queryByRole("alert")).not.toBeInTheDocument();
});

it("ignores a response that is not a list", async () => {
  const request = mockApi({ detail: "unexpected" });
  renderPet();

  await waitFor(() => expect(request).toHaveBeenCalledTimes(3));
  expect(mood()).toBe("normal");
});

it("splits this month's spending into the three largest categories", async () => {
  const user = userEvent.setup();
  mockApi([], [expense(1, "1256.00", "Utilities"), expense(2, "68.75", "Groceries"), expense(3, "45.00", "Cinema"), expense(4, "5.00", "Coffee")]);
  renderPet();

  await user.click(screen.getByRole("button", { name: "Open Flow companion" }));
  await user.click(await screen.findByRole("button", { name: "Spent this month?" }));

  expect(await screen.findByText(/You spent 1,374.75 this month across 4 expenses/)).toBeInTheDocument();
  expect(screen.getAllByRole("listitem").map((item) => item.textContent)).toEqual(["Utilities1,256.00", "Groceries68.75", "Cinema45.00"]);
});
