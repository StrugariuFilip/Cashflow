import type { ReactNode } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { afterEach, beforeEach, expect, it, vi } from "vitest";

import { getRewardStorageKey } from "../lib/rewards";
import RewardsPage from "./RewardsPage";

vi.mock("../components/PageLayout", () => ({
  default: ({ actions, children }: { actions?: ReactNode; children: ReactNode }) => <>{actions}{children}</>,
}));

const responses: Record<string, unknown> = {
  "/users/leaderboard": [
    { user_id: 2, name: "Ana Pop", xp: 295, avatar_data: null, equipped_title_id: "steady-builder", equipped_profile_frame_id: null, relationship: "none" },
    { user_id: 1, name: "Dan Ionescu", xp: 265, avatar_data: null, equipped_title_id: null, equipped_profile_frame_id: null, relationship: "self" },
    { user_id: 3, name: "Ion Rusu", xp: 59, avatar_data: null, equipped_title_id: null, equipped_profile_frame_id: null, relationship: "friends" },
    { user_id: 4, name: "Eva Dima", xp: 0, avatar_data: null, equipped_title_id: null, equipped_profile_frame_id: null, relationship: "outgoing" },
  ],
  "/users/me": { first_name: "Dan", last_name: "Ionescu", avatar_data: null, equipped_title_id: null, equipped_profile_frame_id: null },
  "/users/me/quest-status": { has_accepted_friend: true, has_group_task: false },
  "/transactions/history?page=1&page_size=1": { total: 1 },
  "/goals": [],
};

function open(progress: object) {
  localStorage.setItem(getRewardStorageKey(), JSON.stringify({ checkinDates: [], ...progress }));
  render(<MemoryRouter><RewardsPage /></MemoryRouter>);
}

const stepWidths = (element: HTMLElement) => [...element.querySelectorAll<HTMLElement>("[style*=width]")].map((step) => step.style.width);

function mockDevTools(status: number) {
  vi.stubEnv("VITE_SHOW_DEV_TOOLS", "true");
  const calls: string[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    const path = url.split("/api/v1")[1];
    calls.push(`${init?.method ?? "GET"} ${path}`);
    return { ok: !path.includes("/reward-claims") || status < 400, status: path.includes("/reward-claims") ? status : 200, json: async () => responses[path] ?? {} };
  }));
  return calls;
}

const balance = () => screen.getAllByRole("img", { name: /coins$/ })[0];
const savedProgress = () => JSON.parse(localStorage.getItem(getRewardStorageKey()) ?? "null");

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async (url: string) => ({ ok: true, status: 200, json: async () => responses[url.split("/api/v1")[1]] ?? {} })));
});

afterEach(() => { vi.unstubAllEnvs(); });

it("shows what is locked, sells what fits the balance and unequips it again", async () => {
  const user = userEvent.setup();
  open({ points: 260, lifetimeXp: 2450 });

  expect(await screen.findByText("Level 3 of 10 · 2,450 lifetime XP · 550 XP to level 4")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Need 40 more coins, Orbit" })).toBeDisabled();
  expect(screen.getByRole("button", { name: "Reach Level 10, Legend Aura" })).toBeDisabled();

  await user.click(screen.getByRole("button", { name: "Unlock, Steady Builder" }));
  expect(balance()).toHaveAccessibleName("10 coins");
  await user.click(screen.getByRole("button", { name: "Equipped, unequip Steady Builder" }));
  expect(screen.getByRole("button", { name: "Equip, Steady Builder" })).toBeEnabled();
});

it("claims a finished quest once and offers a friend request only to other people", async () => {
  const user = userEvent.setup();
  open({ points: 0, lifetimeXp: 0 });

  await user.click(await screen.findByRole("button", { name: "Claim +40 coins and +400 XP for Make a friend" }));
  expect(balance()).toHaveAccessibleName("40 coins");
  expect(screen.getByText("Friend quest completed · +40 coins and +400 XP")).toBeInTheDocument();
  expect(savedProgress()).toMatchObject({ points: 40, lifetimeXp: 400 });
  expect(screen.queryByRole("button", { name: /^Claim/ })).not.toBeInTheDocument();

  const [other, self, friend, pending] = within(screen.getByText("Ana Pop").closest("ol") as HTMLElement).getAllByRole("listitem");
  expect(within(other).getByRole("button", { name: "Add friend" })).toBeEnabled();
  expect(self).toHaveTextContent("You");
  expect(within(self).queryByRole("button")).not.toBeInTheDocument();
  expect(friend).toHaveTextContent("Friends");
  expect(pending).toHaveTextContent("Request sent");
  expect(within(friend).queryByRole("button")).not.toBeInTheDocument();
  expect(within(pending).queryByRole("button")).not.toBeInTheDocument();
});

it("announces a new level and closes by itself", async () => {
  open({ points: 0, lifetimeXp: 5990 });
  await screen.findByText("Ana Pop");
  vi.useFakeTimers();
  try {
    fireEvent.click(screen.getByRole("button", { name: "Check in 25 coins +250 XP" }));
    const popup = screen.getByText("Level 7").closest("[role=status]") as HTMLElement;
    expect(popup).toHaveTextContent("Wealth Builder");
    const steps = ["100%", "100%", "100%", "100%", "100%", "100%", "100%", "24%", "0%", "0%"];
    expect(stepWidths(popup)).toEqual(steps);
    expect(stepWidths(screen.getByRole("progressbar"))).toEqual(steps);
    expect(savedProgress()).toMatchObject({ points: 25, lifetimeXp: 6240 });
    act(() => { vi.advanceTimersByTime(3400); });
    expect(screen.queryByText("Level 7")).not.toBeInTheDocument();
  } finally {
    vi.useRealTimers();
  }
});

it("starts a new account with nothing earned", async () => {
  render(<MemoryRouter><RewardsPage /></MemoryRouter>);

  expect(await screen.findByText("Ana Pop")).toBeInTheDocument();
  expect(balance()).toHaveAccessibleName("0 coins");
  expect(screen.getByRole("heading", { name: "0 day streak" })).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "Need 500 more coins, Cherry Noir" })).toBeDisabled();
});

it.each([
  ["by default", true, undefined],
  ["when turned off", true, "false"],
  ["outside development", false, "true"],
])("hides the test tools %s", async (_case, dev, value) => {
  vi.stubEnv("DEV", dev);
  vi.stubEnv("VITE_SHOW_DEV_TOOLS", value);
  open({});
  await screen.findByText("Ana Pop");

  expect(screen.queryByRole("button", { name: "+100 XP test" })).not.toBeInTheDocument();
  expect(screen.queryByRole("button", { name: "Reset" })).not.toBeInTheDocument();
});

it("adds test XP on the server before the page and reloads the leaderboard", async () => {
  const user = userEvent.setup();
  const calls = mockDevTools(200);
  open({ points: 10, lifetimeXp: 20 });
  await screen.findByText("Ana Pop");

  await user.click(screen.getByRole("button", { name: "+100 XP test" }));
  expect(await screen.findByText(/^Test reward added/)).toBeInTheDocument();
  expect(savedProgress()).toMatchObject({ points: 20, lifetimeXp: 120 });
  await waitFor(() => expect(calls.filter((call) => call === "GET /users/leaderboard")).toHaveLength(2));
  expect(calls).toContain("POST /users/me/reward-claims/test-xp");
});

it("resets everything only after confirmation and keeps it when the server refuses", async () => {
  const user = userEvent.setup();
  const progress = { points: 900, lifetimeXp: 8500, checkinDates: ["2026-12-01"], claimedChallengeWeek: "2026-11-30", unlockedRewards: ["gold-black", "steady-builder"], equippedThemeId: "gold-black", equippedTitleId: "steady-builder", claimedActions: ["first-friend-accepted"] };
  const refused = mockDevTools(404);
  open(progress);
  await screen.findByText("Ana Pop");

  await user.click(screen.getByRole("button", { name: "Reset" }));
  expect(refused.some((call) => call.startsWith("DELETE"))).toBe(false);
  await user.click(screen.getByRole("button", { name: "Yes, reset" }));
  await waitFor(() => expect(refused).toContain("DELETE /users/me/reward-claims"));
  expect(savedProgress()).toMatchObject(progress);

  mockDevTools(204);
  await user.click(await screen.findByRole("button", { name: "Yes, reset" }));
  expect(await screen.findByText(/^Rewards reset/)).toBeInTheDocument();
  expect(savedProgress()).toEqual({ points: 0, lifetimeXp: 0, checkinDates: [], claimedChallengeWeek: null, unlockedRewards: [], equippedThemeId: null, equippedTitleId: null, equippedProfileFrameId: null, claimedActions: [] });
  expect(screen.queryByRole("alertdialog")).not.toBeInTheDocument();
});

it("lists coins and XP and pays the weekly challenge with both", async () => {
  const user = userEvent.setup();
  const monday = new Date();
  monday.setDate(monday.getDate() - (monday.getDay() + 6) % 7);
  const checkinDates = Array.from({ length: 5 }, (_, index) => {
    const day = new Date(monday);
    day.setDate(monday.getDate() + index);
    return [day.getFullYear(), String(day.getMonth() + 1).padStart(2, "0"), String(day.getDate()).padStart(2, "0")].join("-");
  });
  open({ points: 0, lifetimeXp: 0, checkinDates });
  await screen.findByText("Ana Pop");

  for (const [title, coins, xp] of [["Log one transaction", 25, 250], ["Make a friend", 40, 400], ["Add savings to a group goal", 50, 500], ["Show up five days this week", 80, 800]]) {
    const row = within(screen.getByText(title).closest("li") as HTMLElement);
    expect(row.getByRole("img", { name: `${coins} coins` })).toBeInTheDocument();
    expect(row.getByText(`+${xp} XP`)).toBeInTheDocument();
  }
  expect(document.body).not.toHaveTextContent(/\b(points|pts)\b/i);
  await user.click(screen.getByRole("button", { name: "Claim +80 coins and +800 XP for Show up five days this week" }));
  expect(savedProgress()).toMatchObject({ points: 80, lifetimeXp: 800 });
});
