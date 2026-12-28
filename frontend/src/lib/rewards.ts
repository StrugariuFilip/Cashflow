import { getToken } from "./auth";
import { API_URL } from "./api";

export const REWARDS_UPDATED_EVENT = "cashflow:rewards-updated";
export const GOLD_BLACK_THEME_ID = "gold-black";
export const GOLD_BLACK_THEME_COST = 500;
export const GOLD_BLACK_ACCENT = "#E4798F";
export const ORBIT_FRAME_ID = "orbit-frame";
export const DAILY_TRANSACTION_QUEST_POINTS = 25;
export const FIRST_GOAL_POINTS = 50;
export const FIRST_BUDGET_POINTS = 50;
export const COMPLETED_GOAL_POINTS = 100;
export const XP_PER_POINT = 10;
export const MAX_LEVEL = 10;
export const XP_PER_LEVEL = 1000;
export const LEVEL_TEN_TITLE_ID = "cashflow-legend";
export const LEGEND_FRAME_ID = "legend-aura";
export const LEVEL_RANKS = [
  "First Steps",
  "Getting Started",
  "Steady Saver",
  "Budget Builder",
  "Halfway Hero",
  "Money Minded",
  "Wealth Builder",
  "CashFlow Pro",
  "Elite Planner",
  "CashFlow Legend",
] as const;

export type LevelInfo = {
  level: number;
  rank: string;
  xpIntoLevel: number;
  xpForLevel: number;
  progressPercent: number;
  xpToNextLevel: number;
  isMaxLevel: boolean;
  lifetimeXp: number;
};

export function getLevelInfo(lifetimeXp: number): LevelInfo {
  const safeXp = Number.isFinite(lifetimeXp) && lifetimeXp > 0 ? Math.floor(lifetimeXp) : 0;
  const level = Math.min(MAX_LEVEL, Math.floor(safeXp / XP_PER_LEVEL) + 1);
  const isMaxLevel = level >= MAX_LEVEL;
  const xpIntoLevel = isMaxLevel ? XP_PER_LEVEL : safeXp % XP_PER_LEVEL;
  return {
    level,
    rank: LEVEL_RANKS[level - 1],
    xpIntoLevel,
    xpForLevel: XP_PER_LEVEL,
    progressPercent: isMaxLevel ? 100 : (xpIntoLevel / XP_PER_LEVEL) * 100,
    xpToNextLevel: isMaxLevel ? 0 : XP_PER_LEVEL - xpIntoLevel,
    isMaxLevel,
    lifetimeXp: safeXp,
  };
}

export function getRewardTitleName(titleId?: string | null) {
  if (titleId === "steady-builder") return "Steady Builder";
  if (titleId === LEVEL_TEN_TITLE_ID) return "CashFlow Legend";
  return null;
}

export function getProfileFrameAvatarClass(frameId?: string | null) {
  if (frameId === ORBIT_FRAME_ID) return "orbit-frame-avatar";
  if (frameId === LEGEND_FRAME_ID) return "legend-frame-avatar";
  return "border-border";
}

const STORAGE_PREFIX = "cashflow_rewards_preview_v1";
const LEGACY_STORAGE_KEY = STORAGE_PREFIX;
let lastCosmeticSyncKey = "";
let loadedCosmeticsKey = "";
let loadingCosmeticsKey = "";

type StoredRewards = {
  points?: number;
  lifetimeXp?: number;
  claimedActions?: string[];
  unlockedRewards?: string[];
  equippedRewardId?: string | null;
  [key: string]: unknown;
};

function accountStorageKey() {
  const token = getToken();
  if (!token) return `${STORAGE_PREFIX}:guest`;

  try {
    const payloadPart = token.split(".")[1];
    if (!payloadPart) return `${STORAGE_PREFIX}:guest`;
    const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payloadPart.length / 4) * 4, "=");
    const payload = JSON.parse(atob(base64)) as { sub?: unknown };
    return `${STORAGE_PREFIX}:${typeof payload.sub === "string" ? payload.sub : "guest"}`;
  } catch {
    return `${STORAGE_PREFIX}:guest`;
  }
}

export function getRewardStorageKey() {
  const key = accountStorageKey();
  try {
    // Moves points from the old shared key to the account once.
    if (key !== LEGACY_STORAGE_KEY && !localStorage.getItem(key)) {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    }
  } catch {
    // Ignored: storage can be blocked in private browsing.
  }
  return key;
}

function readStoredRewards(): StoredRewards {
  try {
    const raw = localStorage.getItem(getRewardStorageKey());
    return raw ? JSON.parse(raw) as StoredRewards : {};
  } catch {
    return {};
  }
}

function writeStoredRewards(progress: StoredRewards) {
  try {
    localStorage.setItem(getRewardStorageKey(), JSON.stringify(progress));
    applyEquippedRewardTheme();
    syncRewardCosmetics();
    window.dispatchEvent(new Event(REWARDS_UPDATED_EVENT));
  } catch {
    // Ignored: rewards still work in memory when storage is blocked.
  }
}

/** Points stay in the browser; only XP claims checked by the server count on the leaderboard. */
export function claimRewardOnServer(actionId: string) {
  const token = getToken();
  if (!token) return;
  void fetch(`${API_URL}/api/v1/users/me/reward-claims`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action_id: actionId }),
  }).catch(() => undefined);
}

export function awardRewardOnce(actionId: string, points: number) {
  const current = readStoredRewards();
  const claimed = Array.isArray(current.claimedActions) ? current.claimedActions : [];
  if (claimed.includes(actionId)) {
    claimRewardOnServer(actionId);
    return false;
  }

  writeStoredRewards({
    ...current,
    points: (typeof current.points === "number" ? current.points : 0) + points,
    lifetimeXp: (typeof current.lifetimeXp === "number" ? current.lifetimeXp : 0) + points * XP_PER_POINT,
    claimedActions: [...claimed, actionId],
  });
  claimRewardOnServer(actionId);
  return true;
}

export function formatReward(points: number) {
  return `+${points} coins and +${(points * XP_PER_POINT).toLocaleString("en-US")} XP`;
}

export function saveRewardProgress(progress: object) {
  writeStoredRewards(progress as StoredRewards);
}

export function getDailyTransactionQuestActionId(date = new Date()) {
  const dateKey = [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
  return `daily-transaction:${dateKey}`;
}

export function markRewardActionClaimed(actionId: string) {
  const current = readStoredRewards();
  const claimed = Array.isArray(current.claimedActions) ? current.claimedActions : [];
  if (claimed.includes(actionId)) return;
  writeStoredRewards({ ...current, claimedActions: [...claimed, actionId] });
}

export function getEquippedRewardTitle() {
  return getRewardTitleName(getRewardCosmetics().equippedTitleId);
}

export function getEquippedProfileFrame() {
  return getRewardCosmetics().equippedProfileFrameId;
}

export function getRewardCosmetics() {
  const progress = readStoredRewards();
  return {
    unlockedRewardIds: Array.isArray(progress.unlockedRewards) ? progress.unlockedRewards.filter((rewardId) => rewardId !== "copper-ledger") : [],
    equippedTitleId: "equippedTitleId" in progress
      ? typeof progress.equippedTitleId === "string" ? progress.equippedTitleId : null
      : progress.equippedRewardId === "steady-builder" ? "steady-builder" : null,
    equippedProfileFrameId: "equippedProfileFrameId" in progress
      ? typeof progress.equippedProfileFrameId === "string" ? progress.equippedProfileFrameId : null
      : progress.equippedRewardId === ORBIT_FRAME_ID ? ORBIT_FRAME_ID : null,
    equippedThemeId: typeof progress.equippedThemeId === "string" && progress.equippedThemeId !== "copper-ledger"
      ? progress.equippedThemeId
      : null,
  };
}

async function loadServerCosmetics(token: string, accountKey: string) {
  if (loadingCosmeticsKey === accountKey) return;
  loadingCosmeticsKey = accountKey;
  try {
    const response = await fetch(`${API_URL}/api/v1/users/me`, { headers: { Authorization: `Bearer ${token}` } });
    if (!response.ok) return;
    const profile = await response.json() as { equipped_title_id: string | null; equipped_profile_frame_id: string | null };
    if (accountStorageKey() !== accountKey) return;
    const local = getRewardCosmetics();
    const titleId = local.equippedTitleId ? null : profile.equipped_title_id;
    const frameId = local.equippedProfileFrameId ? null : profile.equipped_profile_frame_id;
    if (titleId || frameId) {
      const owned = [titleId, frameId].filter((id): id is string => Boolean(id));
      localStorage.setItem(getRewardStorageKey(), JSON.stringify({
        ...readStoredRewards(),
        unlockedRewards: [...new Set([...local.unlockedRewardIds, ...owned])],
        equippedTitleId: local.equippedTitleId ?? titleId,
        equippedProfileFrameId: local.equippedProfileFrameId ?? frameId,
      }));
      window.dispatchEvent(new Event(REWARDS_UPDATED_EVENT));
    }
    loadedCosmeticsKey = accountKey;
    syncRewardCosmetics();
  } catch {
    // Ignored: nothing is synced until this loads; the next sync tries again.
  } finally {
    if (loadingCosmeticsKey === accountKey) loadingCosmeticsKey = "";
  }
}

export function syncRewardCosmetics() {
  const token = getToken();
  if (!token) return;
  const accountKey = accountStorageKey();
  // Load first: syncing an empty browser would erase the title and frame on the server.
  if (loadedCosmeticsKey !== accountKey) {
    void loadServerCosmetics(token, accountKey);
    return;
  }
  const cosmetics = getRewardCosmetics();
  const body = {
    equipped_title_id: cosmetics.equippedTitleId,
    equipped_profile_frame_id: cosmetics.equippedProfileFrameId,
  };
  const syncKey = `${accountKey}:${JSON.stringify(body)}`;
  if (syncKey === lastCosmeticSyncKey) return;
  lastCosmeticSyncKey = syncKey;
  void fetch(`${API_URL}/api/v1/users/me/cosmetics`, {
    method: "PATCH",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify(body),
  }).then((response) => {
    if (!response.ok && lastCosmeticSyncKey === syncKey) lastCosmeticSyncKey = "";
  }).catch(() => {
    if (lastCosmeticSyncKey === syncKey) lastCosmeticSyncKey = "";
  });
}

export function setRewardThemeEnabled(themeId: string, enabled: boolean) {
  if (themeId !== GOLD_BLACK_THEME_ID) return false;
  const progress = readStoredRewards();
  const unlocked = Array.isArray(progress.unlockedRewards) ? progress.unlockedRewards : [];
  if (!unlocked.includes(themeId)) return false;
  writeStoredRewards({
    ...progress,
    equippedThemeId: enabled ? themeId : null,
  });
  return true;
}

export function setOrbitFrameEnabled(enabled: boolean) {
  const progress = readStoredRewards();
  const unlocked = Array.isArray(progress.unlockedRewards) ? progress.unlockedRewards : [];
  if (!unlocked.includes(ORBIT_FRAME_ID)) return false;
  writeStoredRewards({
    ...progress,
    equippedRewardId: progress.equippedRewardId === ORBIT_FRAME_ID ? null : progress.equippedRewardId,
    equippedProfileFrameId: enabled ? ORBIT_FRAME_ID : null,
  });
  return true;
}

export function setProfileFrameEnabled(frameId: string, enabled: boolean) {
  const progress = readStoredRewards();
  const unlocked = Array.isArray(progress.unlockedRewards) ? progress.unlockedRewards : [];
  if (!unlocked.includes(frameId)) return false;
  writeStoredRewards({
    ...progress,
    equippedRewardId: progress.equippedRewardId === frameId ? null : progress.equippedRewardId,
    equippedProfileFrameId: enabled ? frameId : null,
  });
  return true;
}

export function applyEquippedRewardTheme() {
  if (typeof document === "undefined") return;
  const rootStyle = document.documentElement.style;
  const rewardThemeProperties = [
    "--color-background", "--color-surface", "--color-border", "--color-text", "--color-muted",
    "--color-primary", "--color-primary-hover", "--color-accent", "--color-danger", "--color-income", "--color-expense",
    "--color-category-1", "--color-category-2", "--color-category-3", "--color-category-4", "--color-category-5", "--color-category-6",
    "--color-chart-1", "--color-chart-2", "--color-chart-3", "--color-chart-4", "--color-chart-5", "--color-chart-6",
  ];
  rewardThemeProperties.forEach((property) => rootStyle.removeProperty(property));
  delete document.documentElement.dataset.rewardTheme;

  if (!getToken()) return;

  const { unlockedRewardIds, equippedThemeId } = getRewardCosmetics();
  if (!equippedThemeId || !unlockedRewardIds.includes(equippedThemeId)) return;
  if (equippedThemeId === GOLD_BLACK_THEME_ID) {
    document.documentElement.dataset.rewardTheme = GOLD_BLACK_THEME_ID;
  } else {
    delete document.documentElement.dataset.rewardTheme;
  }
}