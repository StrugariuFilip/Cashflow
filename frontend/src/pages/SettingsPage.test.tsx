import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MemoryRouter } from "react-router";
import { beforeEach, expect, it, vi } from "vitest";

import { getDailyReminderSettings } from "../lib/notifications";
import { getSavedMode, getSavedTheme, getShowRewardsTag } from "../lib/preferences";
import { getRewardCosmetics, getRewardStorageKey } from "../lib/rewards";
import SettingsPage from "./SettingsPage";

function open(progress: object = {}) {
  localStorage.setItem(getRewardStorageKey(), JSON.stringify(progress));
  render(<MemoryRouter><SettingsPage /></MemoryRouter>);
  return userEvent.setup();
}

const theme = (name: RegExp) => screen.getByRole("button", { name });

beforeEach(() => {
  localStorage.clear();
  vi.stubGlobal("fetch", vi.fn(async () => ({ ok: true, status: 200, json: async () => [] })));
});

it("keeps the color mode in step with the top bar", async () => {
  const user = open();
  const modes = within(screen.getByRole("group", { name: "Color mode" }));

  await user.click(modes.getByRole("button", { name: "Light" }));
  expect(getSavedMode()).toBe("light");
  expect(document.documentElement.dataset.mode).toBe("light");

  await user.click(screen.getByRole("button", { name: "Switch to dark mode" }));
  expect(getSavedMode()).toBe("dark");
  expect(modes.getByRole("button", { name: "Dark" })).toHaveAttribute("aria-pressed", "true");
  expect(modes.getByRole("button", { name: "Light" })).toHaveAttribute("aria-pressed", "false");
});

it("sells Cherry Noir on Rewards while it is locked and hides the frame row", async () => {
  const user = open();

  expect(screen.getByRole("img", { name: "500 coins" })).toBeInTheDocument();
  expect(screen.getByRole("link", { name: "Get Cherry Noir" })).toHaveAttribute("href", "/rewards#reward-gold-black");
  expect(screen.queryByRole("button", { name: /Cherry Noir/ })).not.toBeInTheDocument();
  expect(screen.queryByRole("group", { name: "Photo frame" })).not.toBeInTheDocument();

  await user.click(theme(/Blue hour/));
  expect(getSavedTheme()).toBe("blue");
  expect(theme(/Blue hour/)).toHaveAttribute("aria-pressed", "true");
  expect(theme(/Electric plum/)).toHaveAttribute("aria-pressed", "false");
});

it("selects Cherry Noir like the other themes once it is unlocked", async () => {
  const user = open({ unlockedRewards: ["gold-black"] });

  expect(screen.queryByRole("link", { name: "Get Cherry Noir" })).not.toBeInTheDocument();
  await user.click(theme(/Cherry Noir/));
  expect(getRewardCosmetics().equippedThemeId).toBe("gold-black");
  expect(theme(/Cherry Noir/)).toHaveAttribute("aria-pressed", "true");

  await user.click(theme(/Neon pop/));
  expect(getRewardCosmetics().equippedThemeId).toBeNull();
  expect(theme(/Neon pop/)).toHaveAttribute("aria-pressed", "true");
});

it("offers only the unlocked frames and can take them off", async () => {
  const user = open({ unlockedRewards: ["orbit-frame"] });
  const frames = within(screen.getByRole("group", { name: "Photo frame" }));

  expect(frames.getAllByRole("button").map((button) => button.textContent)).toEqual(["None", "Orbit"]);
  await user.click(frames.getByRole("button", { name: "Orbit" }));
  expect(getRewardCosmetics().equippedProfileFrameId).toBe("orbit-frame");
  await user.click(frames.getByRole("button", { name: "None" }));
  expect(getRewardCosmetics().equippedProfileFrameId).toBeNull();
  expect(frames.getByRole("button", { name: "None" })).toHaveAttribute("aria-pressed", "true");
});

it("sets the reminder and the switches from the keyboard", async () => {
  const user = open();
  const time = screen.getByRole("button", { name: "Choose daily reminder time" });
  expect(time).toBeDisabled();

  screen.getByRole("switch", { name: "Daily reminder" }).focus();
  await user.keyboard(" ");
  expect(time).toBeEnabled();

  time.focus();
  await user.keyboard("{Enter}");
  expect(screen.getByRole("option", { name: /6:00\sPM/ })).toHaveFocus();
  await user.keyboard("{ArrowDown}{ArrowDown}{ArrowUp}{Enter}");
  expect(getDailyReminderSettings()).toMatchObject({ enabled: true, time: "18:15" });
  expect(time).toHaveFocus();

  await user.keyboard("{Enter}{Home}{Escape}");
  expect(screen.queryByRole("listbox")).not.toBeInTheDocument();
  expect(time).toHaveFocus();
  expect(getDailyReminderSettings().time).toBe("18:15");

  screen.getByRole("switch", { name: "Flow tips" }).focus();
  await user.keyboard("{Enter}");
  expect(getDailyReminderSettings().petEnabled).toBe(false);

  screen.getByRole("switch", { name: "Title badge" }).focus();
  await user.keyboard(" ");
  expect(getShowRewardsTag()).toBe(false);
});
