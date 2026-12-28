import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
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
  members: [{ user_id: 1, first_name: "Ana", last_name: "Pop", role: "owner", contributed_amount: "80.00" }],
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
  expect(screen.getByText("Over limit")).toBeInTheDocument();

  expect(card.getAllByText(/^· Expense \d$/)).toHaveLength(3);
  await user.click(card.getByRole("button", { name: /^Show all/ }));
  expect(card.getAllByText(/^· Expense \d$/)).toHaveLength(5);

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

it("shows new group savings after returning to the page and keeps what was typed", async () => {
  const savingsGroup = {
    ...group, group_type: "savings", total_contributed: "10.00", progress_percentage: 10,
    members: [{ ...group.members[0], equipped_profile_frame_id: "legend-aura" }, { ...group.members[0], user_id: 2, equipped_profile_frame_id: "orbit-frame" }],
    activities: [{ ...group.activities[0], activity_type: "contribution" }],
  };
  const responses: Record<string, unknown> = { "/goals": [], "/budgets": [], "/social/groups": [savingsGroup], "/social/groups/7": savingsGroup };
  let groupsOnline = true;
  vi.stubGlobal("fetch", vi.fn(async (url: string) => {
    const path = url.split("/api/v1")[1];
    if (!groupsOnline && path.startsWith("/social")) throw new Error("offline");
    return { ok: true, status: 200, json: async () => responses[path] };
  }));
  const user = userEvent.setup();
  const { container } = render(<GoalsPage />);

  await user.type(await screen.findByLabelText("Add to Flat food"), "25");
  await user.type(screen.getByLabelText("Savings note for Flat food"), "From my bonus");
  expect(container.querySelectorAll(".legend-avatar-spark")).toHaveLength(8);
  expect(container.querySelectorAll(".orbit-avatar-spark")).toHaveLength(4);

  responses["/social/groups/7"] = { ...savingsGroup, total_contributed: "40.00", progress_percentage: 40 };
  fireEvent.focus(window);
  expect(await screen.findByText("40%")).toBeInTheDocument();

  groupsOnline = false;
  const requests = vi.mocked(fetch).mock.calls.length;
  fireEvent.focus(window);
  await waitFor(() => expect(vi.mocked(fetch).mock.calls.length).toBeGreaterThan(requests));
  await act(async () => {});
  expect(screen.getByLabelText("Add to Flat food")).toHaveValue(25);
  expect(screen.getByLabelText("Savings note for Flat food")).toHaveValue("From my bonus");
});

it("lists who added what, with you as You, and shortens a long member list", async () => {
  sessionStorage.setItem("cashflow_token", `x.${btoa(JSON.stringify({ sub: "2" }))}.x`);
  const member = (user_id: number, first_name: string, contributed_amount: string, role = "member") => ({ user_id, first_name, last_name: "Pop", role, contributed_amount });
  const plan = {
    ...group, name: "Barcelona", description: "Summer", group_type: "savings", category: null, target_amount: "1000.00", total_contributed: "500.00", progress_percentage: 50,
    members: [member(1, "Ana", "0.00", "owner"), member(2, "Me", "100.00"), member(3, "Ion", "350.00"), member(4, "Eva", "0.00")],
    former_members: [member(5, "Dan", "50.00", "former")],
    activities: [{ ...group.activities[0], user_id: 5, name: "Dan Pop" }, { ...group.activities[1], user_id: 3, name: "Ion Pop" }],
  };
  const responses: Record<string, unknown> = { "/goals": [], "/budgets": [], "/social/groups": [plan], "/social/groups/7": plan };
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => responses[url.split("/api/v1")[1]] })));
  const user = userEvent.setup();
  render(<GoalsPage />);
  const card = within((await screen.findByRole("heading", { name: "Barcelona" })).closest("article") as HTMLElement);
  const names = () => within(card.getAllByRole("list")[0]).getAllByRole("listitem").map((row) => row.textContent);

  expect(card.getByText("Summer · created by Ana Pop")).toBeInTheDocument();
  expect(card.getByText("500.00 to go")).toBeInTheDocument();
  expect(names()).toEqual(["IPIon Pop350.00", "MPYou100.00", "APAna Pop0.00"]);
  expect(card.getByText("Dan Pop")).toHaveClass("text-(--former-gray)");
  expect(card.getByText("Ion Pop", { selector: "li.text-xs span" })).toHaveClass("text-text");

  const bar = within(card.getByRole("group", { name: "Barcelona shared progress, 50%" }));
  expect(bar.getAllByRole("button").map((segment) => segment.getAttribute("aria-label"))).toEqual(["Ion Pop: 350.00", "You: 100.00", "Dan Pop: 50.00"]);
  await user.hover(bar.getByRole("button", { name: "Dan Pop: 50.00" }));
  expect(bar.getByText(/^Dan Pop ·/)).toHaveTextContent("Dan Pop · 50.00");
  await user.unhover(bar.getByRole("button", { name: "Dan Pop: 50.00" }));
  expect(bar.queryByText(/^Dan Pop ·/)).not.toBeInTheDocument();
  fireEvent.focus(bar.getByRole("button", { name: "You: 100.00" }));
  expect(bar.getByText(/^You ·/)).toHaveTextContent("You · 100.00");
  await user.keyboard("{Escape}");
  await user.click(card.getByRole("button", { name: "Show all members of Barcelona" }));
  expect(names().slice(3)).toEqual(["EPEva Pop0.00", "DPDan Popleft the group50.00"]);

  const danSegment = () => card.getByRole("button", { name: "Dan Pop: 50.00" }).firstElementChild?.getAttribute("style");
  expect(danSegment()).toContain("--former-gray");
  responses["/social/groups/7"] = { ...plan, target_amount: "500.00", progress_percentage: 100 };
  fireEvent.focus(window);
  expect(await card.findByText("Goal reached")).toBeInTheDocument();
  expect(danSegment()).toContain("--color-chart-");
  const danRow = card.getByText("left the group").closest("li") as HTMLElement;
  expect(danRow).toHaveClass("former-member");
  expect(danRow.querySelector("[style]")?.getAttribute("style")).toContain("--former-gray");

  await user.click(card.getByRole("button", { name: "Leave group Barcelona" }));
  expect(screen.getByRole("dialog")).toBeInTheDocument();
  sessionStorage.clear();
});
