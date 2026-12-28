import type { ReactNode } from "react";
import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import GoalsPage from "./GoalsPage";

vi.mock("../components/PageLayout", () => ({
  default: ({ actions, children }: { actions?: ReactNode; children: ReactNode }) => <>{actions}{children}</>,
}));

const group = {
  id: 7,
  name: "Flat food",
  description: null,
  group_type: "spending",
  target_amount: "100.00",
  category: "Food",
  total_contributed: "0.00",
  current_period_spending: "80.00",
  progress_percentage: 80,
  members: [{ user_id: 1, first_name: "Ana", last_name: "Pop", role: "owner" }],
  activities: [1, 2, 3, 4, 5].map((id) => ({ id, user_id: 1, name: "Ana Pop", activity_type: "spending", amount: "16.00", description: `Expense ${id}`, created_at: "2026-12-10T10:00:00" })),
};
const budget = { id: 1, category: "Home", monthly_limit: "50.00", spent_amount: "60.00", remaining_amount: "-10.00", progress_percentage: 120, month: "2026-12" };
const goal = {
  id: 1, title: "Trip", target_amount: "500.00", current_amount: "40.00", target_date: null, created_at: "2026-01-01T00:00:00", progress_percentage: 8,
  contributions: [1, 2, 3, 4].map((id) => ({ id, amount: "10.00", description: `Saving ${id}`, created_at: `2026-12-0${id}T10:00:00` })),
};

it("orders the sections, shows a group limit once and keeps its history short", async () => {
  const responses: Record<string, unknown> = {
    "/goals": [goal],
    "/budgets": [budget, { ...budget, id: -7, category: "Food", is_shared: true, group_id: 7, group_name: "Flat food" }],
    "/social/groups": [group],
    "/social/groups/7": group,
  };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => responses[url.split("/api/v1")[1]] })));
  const user = userEvent.setup();
  render(<GoalsPage />);

  const card = within((await screen.findByRole("heading", { name: "Flat food" })).closest("article") as HTMLElement);
  const order = ["Savings goals", "Monthly limits", "Savings activity", "Friends’ shared plans"].map((name) => screen.getByRole("heading", { name }));
  order.slice(1).forEach((heading, index) => expect(order[index].compareDocumentPosition(heading) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy());

  expect(screen.getAllByText("Flat food")).toHaveLength(1);
  expect(screen.queryByRole("heading", { name: "Food" })).not.toBeInTheDocument();
  expect(card.getByText("1 friend")).toBeInTheDocument();
  expect(screen.getByText("Over limit")).toBeInTheDocument();

  expect(card.getAllByText(/^Expense \d$/)).toHaveLength(3);
  await user.click(card.getByRole("button", { name: /^Show all/ }));
  expect(card.getAllByText(/^Expense \d$/)).toHaveLength(5);

  expect(screen.getAllByText(/^Saving \d$/).map((entry) => entry.textContent)).toEqual(["Saving 4", "Saving 3", "Saving 2"]);
  await user.click(screen.getByRole("button", { name: "Show all savings activity" }));
  expect(screen.getAllByText(/^Saving \d$/)).toHaveLength(4);
});

it("keeps a goal open and below 100% until the full amount is saved", async () => {
  const almost = { ...goal, target_amount: "2000.00", current_amount: "1999.00", progress_percentage: 99.9 };
  const responses: Record<string, unknown> = { "/goals": [almost], "/budgets": [], "/social/groups": [] };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => responses[url.split("/api/v1")[1]] })));
  render(<GoalsPage />);

  expect(await screen.findByText("99%")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Add savings" })).toBeInTheDocument();
  expect(screen.queryByText("Target achieved")).not.toBeInTheDocument();
});
