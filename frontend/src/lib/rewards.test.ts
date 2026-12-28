import { beforeEach, expect, it, vi } from "vitest";

const TOKEN = `x.${btoa(JSON.stringify({ sub: "7" }))}.x`;
const equipped = { equipped_title_id: "steady-builder", equipped_profile_frame_id: "orbit-frame" };

let rewards: typeof import("./rewards");

function mockServer(meStatus = 200) {
  const synced: unknown[] = [];
  vi.stubGlobal("fetch", vi.fn(async (url: string, init?: RequestInit) => {
    if (url.endsWith("/users/me/cosmetics")) synced.push(JSON.parse(String(init?.body)));
    return { ok: url.endsWith("/users/me") ? meStatus === 200 : true, json: async () => equipped };
  }));
  return synced;
}

const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

beforeEach(async () => {
  localStorage.clear();
  sessionStorage.clear();
  vi.resetModules();
  const { saveToken } = await import("./auth");
  saveToken(TOKEN);
  rewards = await import("./rewards");
});

it("loads the equipped title and frame before the first sync in an empty browser", async () => {
  const synced = mockServer();

  rewards.syncRewardCosmetics();
  rewards.markRewardActionClaimed("first-goal-created");
  await settle();

  expect(synced).toEqual([equipped]);
  expect(rewards.getRewardCosmetics()).toMatchObject({
    equippedTitleId: "steady-builder",
    equippedProfileFrameId: "orbit-frame",
    unlockedRewardIds: ["steady-builder", "orbit-frame"],
  });
});

it("does not sync while the equipped title and frame could not be loaded", async () => {
  const synced = mockServer(500);

  rewards.syncRewardCosmetics();
  await settle();

  expect(synced).toEqual([]);
});

it("still syncs an unequipped frame after loading", async () => {
  const synced = mockServer();
  rewards.syncRewardCosmetics();
  await settle();

  rewards.setProfileFrameEnabled("orbit-frame", false);
  await settle();

  expect(synced.at(-1)).toEqual({ ...equipped, equipped_profile_frame_id: null });
});

it("gives ten XP for every point and pays each action once", () => {
  mockServer();

  expect(rewards.awardRewardOnce("goal-completed:1", rewards.COMPLETED_GOAL_POINTS)).toBe(true);
  expect(rewards.awardRewardOnce("goal-completed:1", rewards.COMPLETED_GOAL_POINTS)).toBe(false);

  expect(JSON.parse(localStorage.getItem(rewards.getRewardStorageKey()) ?? "")).toMatchObject({ points: 100, lifetimeXp: 1000 });
  expect(rewards.formatReward(100)).toBe("+100 coins and +1,000 XP");
});
