import type { ReactNode } from "react";
import { cleanup, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { expect, it, vi } from "vitest";

import FriendsPage from "./FriendsPage";

vi.mock("../components/PageLayout", () => ({
  default: ({ summary, actions, children }: { summary?: ReactNode; actions?: ReactNode; children: ReactNode }) => <><p>{summary}</p>{actions}{children}</>,
}));

const me = { user_id: 1, first_name: "Ana", last_name: "Pop", avatar_data: null, role: "owner", equipped_title_id: null, equipped_profile_frame_id: null };
const friend = { ...me, user_id: 2, first_name: "Ion", last_name: "Radu", role: "member", since: "2026-12-14T10:00:00" };
const plan = { description: null, group_type: "savings", target_amount: "100.00", category: null, total_contributed: "0.00", current_period_spending: "0.00", progress_percentage: 0, members: [me], created_at: "2026-12-01T10:00:00", activities: [] };
const allGroups = [
  { ...plan, id: 1, name: "Trip", total_contributed: "100.00", progress_percentage: 100 },
  { ...plan, id: 2, name: "Snow", total_contributed: "80.00", progress_percentage: 80, members: [{ ...friend, role: "owner" }, { ...me, role: "member" }] },
  { ...plan, id: 3, name: "Groceries", group_type: "spending", category: "Food", current_period_spending: "130.00", progress_percentage: 130 },
];

function renderPage(groups = allGroups) {
  sessionStorage.setItem("cashflow_token", `x.${btoa(JSON.stringify({ sub: "1" }))}.x`);
  let invited: number[] = [];
  const request = vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split("/api/v1")[1];
    if (path === "/social/groups/3/invites") {
      if (init?.method === "POST") invited = JSON.parse(String(init.body)).user_ids;
      return { ok: true, status: 200, json: async () => init?.method === "POST" ? { invites_sent: invited.length } : invited.map((id) => ({ id, invited_user_id: id, status: "pending" })) };
    }
    const data = path === "/social/groups"
      ? init?.method === "POST" ? { ...plan, ...JSON.parse(String(init.body)), id: 9 } : groups
      : path === "/social/friends" ? [friend]
        : /^\/social\/groups\/\d+$/.test(path) ? groups.find((group) => path.endsWith(`/${group.id}`)) : [];
    return { ok: true, status: 200, json: async () => data };
  });
  vi.stubGlobal("fetch", request);
  render(<FriendsPage />);
  return { user: userEvent.setup(), request };
}

it("puts groups over their limit first and reached goals under Completed", async () => {
  const { user } = renderPage();

  await screen.findByRole("heading", { name: "Groceries" });
  expect(screen.getAllByRole("heading").map((heading) => heading.textContent)).toEqual(["Active groups", "Groceries", "Snow", "Completed 1", "Trip", "Friends"]);
  expect(screen.getByText("180.00").parentElement).toHaveTextContent("1 friend · 3 groups · 180.00 saved together");
  expect(screen.getByText("30.00 over this month")).toBeInTheDocument();
  expect(screen.getByText("20.00 to go")).toBeInTheDocument();
  expect(screen.getByText("2 members · by Ion")).toBeInTheDocument();

  await user.click(screen.getByRole("button", { name: "Leave Snow" }));
  expect(screen.getByRole("alertdialog", { name: "Leave this group?" })).toBeInTheDocument();
  expect(screen.queryByRole("region", { name: "Snow details" })).not.toBeInTheDocument();
  await user.click(screen.getByRole("button", { name: "Cancel" }));

  await user.click(screen.getByText("2 members · by Ion"));
  expect(await screen.findByRole("region", { name: "Snow details" })).toBeInTheDocument();
});

it("closes the group form with X, Escape and after creating", async () => {
  const { user, request } = renderPage();
  const newGroup = await screen.findByRole("button", { name: "+ New group" });
  await waitFor(() => expect(newGroup).toBeEnabled());
  const dialog = () => screen.queryByRole("dialog", { name: "Create a group" });

  await user.click(newGroup);
  await user.click(screen.getByRole("button", { name: "Close dialog" }));
  expect(dialog()).not.toBeInTheDocument();
  expect(newGroup).toHaveFocus();

  await user.click(newGroup);
  await user.click(screen.getByRole("button", { name: "Group plan type" }));
  await user.keyboard("{Escape}");
  expect(dialog()).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(dialog()).not.toBeInTheDocument();

  await user.click(newGroup);
  const form = within(dialog() as HTMLElement);
  await user.type(form.getByLabelText("Group name"), "Lake house");
  await user.click(form.getByRole("button", { name: "Create shared group" }));
  expect(dialog()).toBeInTheDocument();
  expect(request.mock.calls.some(([, init]) => init?.method === "POST")).toBe(false);

  await user.type(form.getByLabelText("Savings target"), "250");
  await user.click(form.getByText("Ion Radu"));
  const friendCheckbox = form.getByRole("checkbox", { name: /Ion Radu/ });
  expect(friendCheckbox).toBeChecked();
  expect(friendCheckbox).toHaveFocus();
  await user.keyboard(" ");
  expect(friendCheckbox).not.toBeChecked();
  await user.keyboard(" ");
  await user.click(form.getByRole("button", { name: "Create shared group" }));
  expect(await screen.findByRole("region", { name: "Lake house details" })).toBeInTheDocument();
  expect(dialog()).not.toBeInTheDocument();
  const post = request.mock.calls.find(([, init]) => init?.method === "POST");
  expect(JSON.parse(String(post?.[1]?.body))).toEqual({ name: "Lake house", description: null, group_type: "savings", target_amount: "250", category: null, member_ids: [2] });
});

it("invites one friend from the group details and shows them as invited", async () => {
  const { user, request } = renderPage();

  await user.click(await screen.findByText("30.00 over this month"));
  const details = within(await screen.findByRole("region", { name: "Groceries details" }));
  expect(details.queryByRole("checkbox")).not.toBeInTheDocument();
  await user.click(details.getByRole("button", { name: "Invite Ion Radu" }));

  expect(await details.findByText("Invited")).toBeInTheDocument();
  expect(details.queryByRole("button", { name: "Invite Ion Radu" })).not.toBeInTheDocument();
  const posts = request.mock.calls.filter(([, init]) => init?.method === "POST");
  expect(posts.map(([url, init]) => [url.split("/api/v1")[1], JSON.parse(String(init?.body))])).toEqual([["/social/groups/3/invites", { user_ids: [2] }]]);
});

it("offers a New group card only when the last row of active groups has a free place", async () => {
  const { user } = renderPage(allGroups.slice(0, 2));
  const card = await screen.findByRole("button", { name: /^New group/ });
  expect(card).toHaveTextContent("Save together with friends");

  await user.click(card);
  expect(screen.getByRole("dialog", { name: "Create a group" })).toBeInTheDocument();
  await user.keyboard("{Escape}");
  expect(card).toHaveFocus();

  cleanup();
  renderPage();
  await screen.findByRole("heading", { name: "Groceries" });
  expect(screen.queryByRole("button", { name: /^New group/ })).not.toBeInTheDocument();
});
