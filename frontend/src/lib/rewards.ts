import { getToken } from "./auth";
import { API_URL } from "./api";

export const REWARDS_UPDATED_EVENT = "cashflow:rewards-updated";
export const COPPER_LEDGER_THEME_ID = "copper-ledger";
export const COPPER_LEDGER_ACCENT = "#c98a55";
export const GOLD_BLACK_THEME_ID = "gold-black";
export const GOLD_BLACK_ACCENT = "#c47788";
export const ORBIT_FRAME_ID = "orbit-frame";
export const DAILY_TRANSACTION_QUEST_POINTS = 25;
export const FIRST_GOAL_POINTS = 50;
export const FIRST_BUDGET_POINTS = 50;
export const COMPLETED_GOAL_POINTS = 100;

const STORAGE_PREFIX = "cashflow_rewards_preview_v1";
const LEGACY_STORAGE_KEY = STORAGE_PREFIX;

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
    // Migrate the original single-browser preview once, so existing demo points remain visible.
    if (key !== LEGACY_STORAGE_KEY && !localStorage.getItem(key)) {
      const legacy = localStorage.getItem(LEGACY_STORAGE_KEY);
      if (legacy) {
        localStorage.setItem(key, legacy);
        localStorage.removeItem(LEGACY_STORAGE_KEY);
      }
    }
  } catch {
    // Storage can be unavailable in private browsing; callers still keep in-memory progress.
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
    window.dispatchEvent(new Event(REWARDS_UPDATED_EVENT));
  } catch {
    // Keep the feature usable in memory if browser storage is unavailable.
  }
}

/** Keeps the demo point balance locally and syncs verified XP claims to the account leaderboard. */
export function claimRewardOnServer(actionId: string) {
  const token = getToken();
  if (!token) return;
  void fetch(`${API_URL}/api/v1/users/me/reward-claims`, {
    method: "POST",
    headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
    body: JSON.stringify({ action_id: actionId }),
  }).catch(() => undefined);
}

export function awardRewardOnce(actionId: string, points: number, xp = points) {
  const current = readStoredRewards();
  const claimed = Array.isArray(current.claimedActions) ? current.claimedActions : [];
  if (claimed.includes(actionId)) {
    claimRewardOnServer(actionId);
    return false;
  }

  writeStoredRewards({
    ...current,
    points: (typeof current.points === "number" ? current.points : 680) + points,
    lifetimeXp: (typeof current.lifetimeXp === "number" ? current.lifetimeXp : 4680) + xp,
    claimedActions: [...claimed, actionId],
  });
  claimRewardOnServer(actionId);
  return true;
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
  const rewardId = getRewardCosmetics().equippedTitleId;
  if (rewardId === "steady-builder") return "Steady Builder";
  return null;
}

export function getEquippedProfileFrame() {
  return getRewardCosmetics().equippedProfileFrameId;
}

export function getRewardCosmetics() {
  const progress = readStoredRewards();
  const legacyThemeEquipped = progress.equippedRewardId === COPPER_LEDGER_THEME_ID;
  return {
    unlockedRewardIds: Array.isArray(progress.unlockedRewards) ? progress.unlockedRewards : [],
    equippedTitleId: "equippedTitleId" in progress
      ? typeof progress.equippedTitleId === "string" ? progress.equippedTitleId : null
      : progress.equippedRewardId === "steady-builder" ? "steady-builder" : null,
    equippedProfileFrameId: "equippedProfileFrameId" in progress
      ? typeof progress.equippedProfileFrameId === "string" ? progress.equippedProfileFrameId : null
      : progress.equippedRewardId === ORBIT_FRAME_ID ? ORBIT_FRAME_ID : null,
    equippedThemeId: typeof progress.equippedThemeId === "string"
      ? progress.equippedThemeId
      : legacyThemeEquipped ? COPPER_LEDGER_THEME_ID : null,
  };
}

export function setRewardThemeEnabled(themeId: string, enabled: boolean) {
  if (themeId !== COPPER_LEDGER_THEME_ID && themeId !== GOLD_BLACK_THEME_ID) return false;
  const progress = readStoredRewards();
  const unlocked = Array.isArray(progress.unlockedRewards) ? progress.unlockedRewards : [];
  if (!unlocked.includes(themeId)) return false;
  writeStoredRewards({
    ...progress,
    equippedRewardId: progress.equippedRewardId === COPPER_LEDGER_THEME_ID ? null : progress.equippedRewardId,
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

export function applyEquippedRewardTheme() {
  if (typeof document === "undefined") return;
  const { unlockedRewardIds, equippedThemeId } = getRewardCosmetics();
  const rootStyle = document.documentElement.style;
  const rewardThemeProperties = [
    "--color-background", "--color-surface", "--color-border", "--color-text", "--color-muted",
    "--color-primary", "--color-primary-hover", "--color-accent", "--color-danger", "--color-income", "--color-expense",
    "--color-category-1", "--color-category-2", "--color-category-3", "--color-category-4", "--color-category-5", "--color-category-6",
    "--color-chart-1", "--color-chart-2", "--color-chart-3", "--color-chart-4", "--color-chart-5", "--color-chart-6",
  ];
  rewardThemeProperties.forEach((property) => rootStyle.removeProperty(property));
  delete document.documentElement.dataset.rewardTheme;

  if (!equippedThemeId || !unlockedRewardIds.includes(equippedThemeId)) return;
  if (equippedThemeId === COPPER_LEDGER_THEME_ID) {
    rootStyle.setProperty("--color-accent", COPPER_LEDGER_ACCENT);
  } else if (equippedThemeId === GOLD_BLACK_THEME_ID) {
    const goldBlack = {
      "--color-background": "#100b0e",
      "--color-surface": "#1b1217",
      "--color-border": "#422a33",
      "--color-text": "#f3e9eb",
      "--color-muted": "#b6a2a8",
      "--color-primary": "#b12f4d",
      "--color-primary-hover": "#c64c66",
      "--color-accent": "#c47788",
      "--color-danger": "#c34b5b",
      "--color-income": "#6e9f91",
      "--color-expense": "#c35a65",
      "--color-category-1": "#b93653",
      "--color-category-2": "#a95462",
      "--color-category-3": "#b76543",
      "--color-category-4": "#874656",
      "--color-category-5": "#9b7049",
      "--color-category-6": "#c17e77",
      "--color-chart-1": "#b93653",
      "--color-chart-2": "#a95462",
      "--color-chart-3": "#b76543",
      "--color-chart-4": "#874656",
      "--color-chart-5": "#9b7049",
      "--color-chart-6": "#c17e77",
    };
    Object.entries(goldBlack).forEach(([property, value]) => rootStyle.setProperty(property, value));
    document.documentElement.dataset.rewardTheme = GOLD_BLACK_THEME_ID;
  } else {
    delete document.documentElement.dataset.rewardTheme;
  }
}
