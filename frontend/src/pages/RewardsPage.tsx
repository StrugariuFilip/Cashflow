import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import PageLayout from "../components/PageLayout";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import {
  awardRewardOnce,
  claimRewardOnServer,
  getDailyTransactionQuestActionId,
  getLevelInfo,
  getProfileFrameAvatarClass,
  getRewardStorageKey,
  getRewardTitleName,
  LEGEND_FRAME_ID,
  LEVEL_TEN_TITLE_ID,
  MAX_LEVEL,
  REWARDS_UPDATED_EVENT,
  saveRewardProgress,
  syncRewardCosmetics,
  XP_PER_LEVEL,
  type LevelInfo,
} from "../lib/rewards";

type Reward = {
  id: string;
  name: string;
  description: string;
  cost: number;
  requiredLevel?: number;
  type: "Theme" | "Title" | "Profile frame";
  accent: string;
};

type PreviewProgress = {
  points: number;
  lifetimeXp: number;
  checkinDates: string[];
  claimedChallengeWeek: string | null;
  unlockedRewards: string[];
  equippedThemeId: string | null;
  equippedTitleId: string | null;
  equippedProfileFrameId: string | null;
  claimedActions: string[];
};

type LeaderboardEntry = {
  user_id: number;
  name: string;
  xp: number;
  avatar_data: string | null;
  equipped_title_id: string | null;
  equipped_profile_frame_id: string | null;
  relationship?: "none" | "outgoing" | "incoming" | "friends" | "self";
};

type UserProfile = {
  first_name: string;
  last_name: string;
  email: string;
  avatar_data: string | null;
};

const rewards: Reward[] = [
  {
    id: "gold-black",
    name: "Cherry Noir",
    description: "A deep cherry palette with rosewood, terracotta, and muted copper chart colors.",
    cost: 25,
    type: "Theme",
    accent: "#b93653",
  },
  {
    id: "steady-builder",
    name: "Steady Builder",
    description: "A title earned through consistent habits.",
    cost: 250,
    type: "Title",
    accent: "var(--color-primary)",
  },
  {
    id: "orbit-frame",
    name: "Orbit Frame",
    description: "A fine-line frame for your profile portrait.",
    cost: 300,
    type: "Profile frame",
    accent: "var(--color-chart-3)",
  },
  {
    id: LEVEL_TEN_TITLE_ID,
    name: "CashFlow Legend",
    description: "The exclusive title for members who reach Level 10.",
    cost: 0,
    type: "Title",
    accent: "#f5c56b",
    requiredLevel: MAX_LEVEL,
  },
  {
    id: LEGEND_FRAME_ID,
    name: "Legend Aura",
    description: "An animated golden-violet aura with orbiting particles, unlocked at Level 10.",
    cost: 0,
    type: "Profile frame",
    accent: "#f5c56b",
    requiredLevel: MAX_LEVEL,
  },
];

const LEGEND_SPARK_COUNT = 8;
const LEVEL_UP_SPARK_COUNT = 12;

function dateKey(date: Date) {
  return [date.getFullYear(), String(date.getMonth() + 1).padStart(2, "0"), String(date.getDate()).padStart(2, "0")].join("-");
}

function parseDate(key: string) {
  const [year, month, day] = key.split("-").map(Number);
  return new Date(year, month - 1, day, 12);
}

function getWeekStart(date: Date) {
  const start = new Date(date.getFullYear(), date.getMonth(), date.getDate(), 12);
  const mondayOffset = (start.getDay() + 6) % 7;
  start.setDate(start.getDate() - mondayOffset);
  return start;
}

function getWeekKey(date = new Date()) {
  return dateKey(getWeekStart(date));
}

function initialCheckins() {
  const today = new Date();
  today.setHours(12, 0, 0, 0);
  return Array.from({ length: 4 }, (_, index) => {
    const day = new Date(today);
    day.setDate(today.getDate() - (4 - index));
    return dateKey(day);
  });
}

function getInitialProgress(): PreviewProgress {
  return {
    points: 680,
    lifetimeXp: 0,
    checkinDates: initialCheckins(),
    claimedChallengeWeek: null,
    unlockedRewards: [],
    equippedThemeId: null,
    equippedTitleId: null,
    equippedProfileFrameId: null,
    claimedActions: [],
  };
}

function readProgress(): PreviewProgress {
  const initial = getInitialProgress();
  try {
    const raw = localStorage.getItem(getRewardStorageKey());
    if (!raw) return initial;
    const saved = JSON.parse(raw) as Partial<PreviewProgress> & { equippedRewardId?: string | null; streak?: number; weekCheckins?: number; lastCheckinDate?: string; challengeClaimed?: boolean };

    // Keep progress created by the first preview version when its shape changes.
    let checkinDates = Array.isArray(saved.checkinDates)
      ? saved.checkinDates.filter((date): date is string => typeof date === "string")
      : initial.checkinDates;
    if (!checkinDates.length && saved.streak) {
      const today = new Date();
      today.setHours(12, 0, 0, 0);
      const last = saved.lastCheckinDate === dateKey(today) ? 0 : 1;
      checkinDates = Array.from({ length: Math.min(saved.streak, 365) }, (_, index) => {
        const day = new Date(today);
        day.setDate(today.getDate() - (last + saved.streak! - 1 - index));
        return dateKey(day);
      });
    }

    return {
      points: typeof saved.points === "number" ? saved.points : initial.points,
      lifetimeXp: typeof saved.lifetimeXp === "number" ? saved.lifetimeXp : initial.lifetimeXp,
      checkinDates: [...new Set(checkinDates)],
      claimedChallengeWeek: saved.claimedChallengeWeek ?? (saved.challengeClaimed ? getWeekKey() : null),
      unlockedRewards: Array.isArray(saved.unlockedRewards) ? saved.unlockedRewards : [],
      equippedThemeId: saved.equippedThemeId === "copper-ledger" ? null : saved.equippedThemeId ?? null,
      equippedTitleId: saved.equippedTitleId ?? (saved.equippedRewardId === "steady-builder" ? "steady-builder" : null),
      equippedProfileFrameId: saved.equippedProfileFrameId ?? (saved.equippedRewardId === "orbit-frame" ? "orbit-frame" : null),
      claimedActions: Array.isArray(saved.claimedActions) ? saved.claimedActions : [],
    };
  } catch {
    return initial;
  }
}

function getConsecutiveStreak(checkins: string[], todayKey: string) {
  const dates = new Set(checkins);
  let cursor = parseDate(todayKey);
  if (!dates.has(todayKey)) cursor.setDate(cursor.getDate() - 1);
  let streak = 0;
  while (dates.has(dateKey(cursor))) {
    streak += 1;
    cursor.setDate(cursor.getDate() - 1);
  }
  return streak;
}

function getWeekDays() {
  const start = getWeekStart(new Date());
  return Array.from({ length: 7 }, (_, index) => {
    const day = new Date(start);
    day.setDate(start.getDate() + index);
    return {
      key: dateKey(day),
      label: new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(day),
      date: day.getDate(),
      isToday: dateKey(day) === dateKey(new Date()),
    };
  });
}

function rewardIsUnlocked(reward: Reward, progress: PreviewProgress) {
  if (progress.unlockedRewards.includes(reward.id)) return true;
  if (reward.requiredLevel !== undefined) return getLevelInfo(progress.lifetimeXp).level >= reward.requiredLevel;
  return false;
}

export default function RewardsPage() {
  const [progress, setProgress] = useState(readProgress);
  const [profile, setProfile] = useState<UserProfile | null>(null);
  const [profileLoading, setProfileLoading] = useState(true);
  const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
  const [leaderboardLoading, setLeaderboardLoading] = useState(true);
  const [leaderboardError, setLeaderboardError] = useState("");
  const [friendRequestsSent, setFriendRequestsSent] = useState<number[]>([]);
  const [addingFriendId, setAddingFriendId] = useState<number | null>(null);
  const [hasFirstTransaction, setHasFirstTransaction] = useState<boolean | null>(null);
  const [hasSavingsGoal, setHasSavingsGoal] = useState<boolean | null>(null);
  const [hasAcceptedFriend, setHasAcceptedFriend] = useState<boolean | null>(null);
  const [hasGroupTask, setHasGroupTask] = useState<boolean | null>(null);
  const [notice, setNotice] = useState("");
  const [recentlyUnlockedRewardId, setRecentlyUnlockedRewardId] = useState<string | null>(null);
  const [levelUp, setLevelUp] = useState<{ level: number; rank: string } | null>(null);
  const today = dateKey(new Date());
  const currentWeek = getWeekKey();
  const checkedInToday = progress.checkinDates.includes(today);
  const dailyTransactionQuestClaimed = progress.claimedActions.includes(getDailyTransactionQuestActionId());
  const firstFriendQuestClaimed = progress.claimedActions.includes("first-friend-accepted");
  const firstGroupQuestClaimed = progress.claimedActions.includes("first-group-task");
  const streak = getConsecutiveStreak(progress.checkinDates, today);
  const weekDays = useMemo(getWeekDays, []);
  const weekCount = weekDays.filter((day) => progress.checkinDates.includes(day.key)).length;
  const challengeComplete = weekCount >= 5;
  const challengeClaimed = progress.claimedChallengeWeek === currentWeek;
  const levelInfo = getLevelInfo(progress.lifetimeXp);
  const level = levelInfo.level;
  const levelTenReached = level >= MAX_LEVEL;
  const previousLevelRef = useRef(level);
  const milestoneStates = [
    { title: "First entry", detail: hasFirstTransaction === null ? "Checking account history…" : hasFirstTransaction ? "Your first transaction is recorded" : "Log your first transaction", earned: hasFirstTransaction === true },
    { title: "A plan in motion", detail: hasSavingsGoal === null ? "Checking savings goals…" : hasSavingsGoal ? "You have a savings goal" : "Create a savings goal", earned: hasSavingsGoal === true },
    { title: "A daily habit", detail: "Reach a 5-day streak", earned: streak >= 5 },
    { title: "A full week", detail: "Complete the weekly challenge", earned: challengeClaimed },
    { title: "Level 5", detail: "Reach Level 5", earned: level >= 5 },
    { title: "CashFlow Legend", detail: "Reach Level 10", earned: levelTenReached },
  ];
  const earnedMilestones = milestoneStates.filter((milestone) => milestone.earned).length;
  const unlockedRewardCount = rewards.filter((reward) => rewardIsUnlocked(reward, progress)).length;
  const equippedTitleId = progress.equippedTitleId;
  const equippedProfileFrameId = progress.equippedProfileFrameId;
  const equippedTheme = rewards.find((reward) => reward.id === progress.equippedThemeId);
  const profileName = profile ? `${profile.first_name} ${profile.last_name}`.trim() : "";

  async function addLeaderboardPlayer(userId: number) {
    setAddingFriendId(userId);
    try {
      const response = await fetch(`${API_URL}/api/v1/social/requests`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${getToken()}` },
        body: JSON.stringify({ user_id: userId }),
      });
      const data = await response.json().catch(() => ({})) as { detail?: string };
      if (!response.ok) throw new Error(data.detail ?? "Could not send this friend request.");
      setFriendRequestsSent((current) => (current.includes(userId) ? current : [...current, userId]));
      setLeaderboard((current) => current.map((entry) => entry.user_id === userId ? { ...entry, relationship: "outgoing" } : entry));
      window.dispatchEvent(new Event("cashflow:social-updated"));
      toast.success("Friend request sent.");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not send this friend request.");
    } finally {
      setAddingFriendId(null);
    }
  }

  useEffect(() => {
    syncRewardCosmetics();
  }, []);

  useEffect(() => {
    if (level > previousLevelRef.current) {
      setLevelUp({ level, rank: levelInfo.rank });
    }
    previousLevelRef.current = level;
  }, [level, levelInfo.rank]);

  useEffect(() => {
    if (!levelUp) return;
    const timeout = window.setTimeout(() => setLevelUp(null), 3400);
    return () => window.clearTimeout(timeout);
  }, [levelUp]);

  useEffect(() => {
    if (!levelTenReached) return;
    const levelTenRewardIds = [LEGEND_FRAME_ID, LEVEL_TEN_TITLE_ID];
    const missing = levelTenRewardIds.filter((id) => !progress.unlockedRewards.includes(id));
    if (!missing.length) return;
    const next = {
      ...progress,
      unlockedRewards: [...progress.unlockedRewards, ...missing],
      equippedTitleId: progress.equippedTitleId ?? LEVEL_TEN_TITLE_ID,
      equippedProfileFrameId: progress.equippedProfileFrameId ?? LEGEND_FRAME_ID,
    };
    setProgress(next);
    saveRewardProgress(next);
    setNotice("Level 10 reached · CashFlow Legend title and Legend Aura frame unlocked");
  }, [levelTenReached, progress]);

  useEffect(() => {
    if (window.location.hash !== "#reward-gold-black") return;
    const frame = window.requestAnimationFrame(() => {
      document.getElementById("reward-gold-black")?.scrollIntoView({ behavior: "smooth", block: "center" });
    });
    return () => window.cancelAnimationFrame(frame);
  }, []);

  useEffect(() => {
    let active = true;
    const headers = { Authorization: `Bearer ${getToken()}` };

    fetch(`${API_URL}/api/v1/users/leaderboard`, { headers })
      .then(async (response) => {
        if (!response.ok) throw new Error("Could not load the XP leaderboard.");
        return await response.json() as LeaderboardEntry[];
      })
      .then((data) => { if (active) setLeaderboard(data); })
      .catch(() => { if (active) setLeaderboardError("Could not load the leaderboard. Check your connection and try again."); })
      .finally(() => { if (active) setLeaderboardLoading(false); });

    fetch(`${API_URL}/api/v1/users/me`, { headers })
      .then(async (response) => response.ok ? await response.json() as UserProfile : null)
      .then((data) => { if (active && data) setProfile(data); })
      .catch(() => undefined)
      .finally(() => { if (active) setProfileLoading(false); });

    fetch(`${API_URL}/api/v1/transactions/history?page=1&page_size=1`, { headers })
      .then(async (response) => response.ok ? await response.json() as { total: number } : null)
      .then((data) => { if (active && data) setHasFirstTransaction(data.total > 0); })
      .catch(() => undefined);

    fetch(`${API_URL}/api/v1/goals`, { headers })
      .then(async (response) => response.ok ? await response.json() as unknown[] : null)
      .then((data) => { if (active && data) setHasSavingsGoal(data.length > 0); })
      .catch(() => undefined);

    const loadQuestStatus = () => {
      fetch(`${API_URL}/api/v1/users/me/quest-status`, { headers })
        .then(async (response) => response.ok ? await response.json() as { has_accepted_friend: boolean; has_group_task: boolean } : null)
        .then((data) => {
          if (!active || !data) return;
          setHasAcceptedFriend(data.has_accepted_friend);
          setHasGroupTask(data.has_group_task);
        })
        .catch(() => undefined);
    };
    loadQuestStatus();
    window.addEventListener("cashflow:social-updated", loadQuestStatus);

    return () => { active = false; window.removeEventListener("cashflow:social-updated", loadQuestStatus); };
  }, []);

  useEffect(() => {
    const syncProgress = () => setProgress(readProgress());
    window.addEventListener(REWARDS_UPDATED_EVENT, syncProgress);
    window.addEventListener("storage", syncProgress);
    return () => {
      window.removeEventListener(REWARDS_UPDATED_EVENT, syncProgress);
      window.removeEventListener("storage", syncProgress);
    };
  }, []);

  useEffect(() => {
    if (!notice) return;
    const timeout = window.setTimeout(() => setNotice(""), 3200);
    return () => window.clearTimeout(timeout);
  }, [notice]);

  function addTestXp() {
    const next = {
      ...progress,
      points: progress.points + 100,
      lifetimeXp: progress.lifetimeXp + 100,
    };
    setProgress(next);
    saveRewardProgress(next);
    setNotice("Test reward added · 100 XP and 100 points");
  }

  function recordCheckIn() {
    if (checkedInToday) return;
    const next = {
      ...progress,
      points: progress.points + 25,
      lifetimeXp: progress.lifetimeXp + 25,
      checkinDates: [...progress.checkinDates, today],
    };
    setProgress(next);
    saveRewardProgress(next);
    claimRewardOnServer(`check-in:${today}`);
    setNotice("Check-in recorded · 25 points and 25 XP added");
  }

  function claimCommunityQuest(actionId: "first-friend-accepted" | "first-group-task", eligible: boolean | null, points: number, label: string) {
    if (!eligible || progress.claimedActions.includes(actionId)) return;
    if (awardRewardOnce(actionId, points, points)) {
      setProgress(readProgress());
      setNotice(`${label} completed · ${points} points and ${points} XP added`);
    }
  }

  function claimChallenge() {
    if (!challengeComplete || challengeClaimed) return;
    const next = {
      ...progress,
      points: progress.points + 80,
      lifetimeXp: progress.lifetimeXp + 80,
      claimedChallengeWeek: currentWeek,
    };
    setProgress(next);
    saveRewardProgress(next);
    claimRewardOnServer(`weekly-challenge:${currentWeek}`);
    setNotice("Weekly reward claimed · 80 points and 80 XP added");
  }

  function redeemOrEquip(reward: Reward) {
    const isUnlocked = rewardIsUnlocked(reward, progress);
    const isEquipped = reward.type === "Theme"
      ? progress.equippedThemeId === reward.id
      : reward.type === "Title"
        ? progress.equippedTitleId === reward.id
        : progress.equippedProfileFrameId === reward.id;

    if (reward.type === "Theme" && isUnlocked) {
      const next = { ...progress, equippedThemeId: isEquipped ? null : reward.id };
      setProgress(next);
      saveRewardProgress(next);
      setNotice(isEquipped ? `${reward.name} theme turned off` : `${reward.name} theme applied across CashFlow`);
      return;
    }

    if (isUnlocked) {
      const unlockedRewards = progress.unlockedRewards.includes(reward.id)
        ? progress.unlockedRewards
        : [...progress.unlockedRewards, reward.id];
      const next = reward.type === "Title"
        ? { ...progress, unlockedRewards, equippedTitleId: isEquipped ? null : reward.id }
        : { ...progress, unlockedRewards, equippedProfileFrameId: isEquipped ? null : reward.id };
      setProgress(next);
      saveRewardProgress(next);
      setNotice(isEquipped ? `${reward.name} unequipped` : `${reward.name} equipped`);
      return;
    }
    if (reward.requiredLevel !== undefined && level < reward.requiredLevel) return;
    if (progress.points < reward.cost) return;
    setRecentlyUnlockedRewardId(reward.id);
    window.setTimeout(() => setRecentlyUnlockedRewardId((current) => current === reward.id ? null : current), 2200);
    const next = {
      ...progress,
      points: progress.points - reward.cost,
      unlockedRewards: [...progress.unlockedRewards, reward.id],
      ...(reward.type === "Theme"
        ? { equippedThemeId: reward.id }
        : reward.type === "Title"
          ? { equippedTitleId: reward.id }
          : { equippedProfileFrameId: reward.id }),
    };
    setProgress(next);
    saveRewardProgress(next);
    setNotice(`${reward.name} unlocked and equipped`);
  }

  return (
    <PageLayout>
      <div className="space-y-8 pb-10">
        <header
          className="dashboard-hero relative isolate flex flex-wrap items-end justify-between gap-x-8 gap-y-5 overflow-hidden rounded-[28px] border border-border/70 p-5 shadow-sm sm:p-7"
          onPointerMove={(event) => {
            const bounds = event.currentTarget.getBoundingClientRect();
            event.currentTarget.style.setProperty("--pointer-x", `${((event.clientX - bounds.left) / bounds.width) * 100}%`);
            event.currentTarget.style.setProperty("--pointer-y", `${((event.clientY - bounds.top) / bounds.height) * 100}%`);
          }}
          onPointerLeave={(event) => {
            event.currentTarget.style.setProperty("--pointer-x", "76%");
            event.currentTarget.style.setProperty("--pointer-y", "45%");
          }}
        >
          <div className="dashboard-grid pointer-events-none absolute inset-0 opacity-20" aria-hidden="true" />
          <div className="dashboard-aura dashboard-aura-primary pointer-events-none absolute -right-20 -top-24 size-64 rounded-full" aria-hidden="true" />
          <div className="relative z-10 min-w-0 flex-1">
            <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">CashFlow habits</p>
            <h1 className="mt-3 text-3xl font-bold tracking-tight text-text sm:text-4xl">Progress & rewards</h1>
            <p className="mt-3 max-w-2xl text-sm leading-6 text-muted">Build steady financial habits, track your consistency, and use points to personalize your profile.</p>
            {equippedTheme && <span className="mt-4 inline-flex items-center gap-2 rounded-full border border-accent/25 bg-background/45 px-3 py-1.5 text-xs font-medium text-accent"><span className="size-1.5 rounded-full bg-accent" />{equippedTheme.name} is active across CashFlow</span>}
          </div>
          <div className="relative z-10 flex w-full flex-wrap items-center justify-between gap-3 border-t border-border/70 pt-4 sm:w-auto sm:justify-end sm:border-t-0 sm:pt-0">
            <div className="flex items-center gap-3 rounded-2xl border border-border/70 bg-background/45 px-4 py-3 backdrop-blur-sm">
              <LevelRing info={levelInfo} />
              <div>
                <p className="text-xs text-muted">Points available</p>
                <p className="mt-1 text-2xl font-semibold tabular-nums">
                  <span className="points-value">{progress.points.toLocaleString("en-US")}</span>{" "}
                  <span className="text-sm font-medium text-muted">pts</span>
                </p>
              </div>
            </div>
            <button type="button" onClick={addTestXp} className="cursor-pointer rounded-xl border border-border bg-background/45 px-4 py-2.5 text-sm font-medium text-muted transition hover:border-accent/40 hover:bg-background hover:text-text">+100 XP test</button>
          </div>
        </header>

        {notice && <p role="status" aria-live="polite" className="text-sm text-accent">{notice}</p>}

        <section className="grid grid-cols-1 items-start gap-5 lg:grid-cols-2">
          <article className={`relative overflow-hidden rounded-[24px] border bg-surface p-5 shadow-sm sm:p-7 ${levelTenReached ? "profile-legend-card" : "border-border/80"}`}>
            {levelTenReached && <span className="legend-card-ribbon absolute right-5 top-5"><StarIcon /> Level {MAX_LEVEL}</span>}
            <div className="flex flex-col gap-5 sm:flex-row sm:items-center sm:justify-between">
              <div className="flex min-w-0 items-center gap-4 sm:gap-5">
                <LevelRing info={levelInfo} />
                <div className="min-w-0">
                  <p className="text-xs text-muted">Level {String(level).padStart(2, "0")} of {MAX_LEVEL}{levelInfo.isMaxLevel ? " · Max level" : ""}</p>
                  <h2 className="mt-1 text-xl font-semibold text-text sm:text-2xl">{levelInfo.rank}</h2>
                  <p className="mt-1 text-sm text-muted">{progress.lifetimeXp.toLocaleString("en-US")} lifetime XP</p>
                  {equippedTitleId && <div className="mt-2"><TitleBadge titleId={equippedTitleId} /></div>}
                </div>
              </div>
              <div className="flex min-w-0 items-center gap-3 border-t border-border pt-4 sm:min-w-[220px] sm:justify-end sm:border-l sm:border-t-0 sm:pl-5 sm:pt-0">
                <Avatar name={profileName || "You"} image={profile?.avatar_data ?? null} frameId={equippedProfileFrameId} size="md" />
                <div className="min-w-0">
                  <p className="max-w-52 truncate text-sm font-medium text-text">{profileName || (profileLoading ? "Loading profile…" : "Your profile")}</p>
                  <p className="max-w-52 truncate text-xs text-muted">{profile?.email ?? "Account details"}</p>
                  {equippedTitleId && <div className="mt-1.5"><TitleBadge titleId={equippedTitleId} /></div>}
                </div>
              </div>
            </div>
            <div className="mt-7">
              <div className="flex items-center justify-between gap-3 text-xs">
                <span className="font-medium text-text">Next level</span>
                <span className="tabular-nums text-muted">{levelInfo.xpIntoLevel.toLocaleString("en-US")} / {XP_PER_LEVEL.toLocaleString("en-US")} XP</span>
              </div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-background" role="progressbar" aria-label="Progress to next level" aria-valuemin={0} aria-valuemax={XP_PER_LEVEL} aria-valuenow={levelInfo.xpIntoLevel}>
                <div className="h-full rounded-full bg-accent transition-[width] duration-500" style={{ width: `${levelInfo.progressPercent}%` }} />
              </div>
              <div className="mt-6 grid grid-cols-3 divide-x divide-border border-t border-border pt-5">
                <div className="min-w-0 pr-2 sm:pr-4"><p className="text-xs text-muted">{levelInfo.isMaxLevel ? "Max level reached" : "To next level"}</p><p className="mt-2 truncate text-base font-semibold tabular-nums text-text">{levelInfo.xpToNextLevel.toLocaleString("en-US")} XP</p></div>
                <div className="min-w-0 px-2 sm:px-4"><p className="text-xs text-muted">Current streak</p><p className="mt-2 truncate text-base font-semibold tabular-nums text-text">{streak} days</p></div>
                <div className="min-w-0 pl-2 sm:pl-4"><p className="text-xs text-muted">Milestones</p><p className="mt-2 truncate text-base font-semibold tabular-nums text-text">{earnedMilestones} / {milestoneStates.length}</p></div>
              </div>
            </div>
          </article>

          <article className="rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-6">
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-sm text-muted">Your track record</p>
                <h2 className="mt-1 text-lg font-semibold text-text">Milestones</h2>
              </div>
              <span className="text-xs tabular-nums text-muted">{earnedMilestones} of {milestoneStates.length} earned</span>
            </div>
            <div className="mt-4 divide-y divide-border">
              {milestoneStates.map((milestone, index) => (
                <Milestone key={milestone.title} title={milestone.title} detail={milestone.detail} earned={milestone.earned} last={index === milestoneStates.length - 1} />
              ))}
            </div>
          </article>
        </section>

        <section className="grid gap-5 md:grid-cols-2 xl:grid-cols-3">
          <article className="flex flex-col rounded-[24px] border border-accent/25 bg-accent/5 p-5 shadow-sm sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-accent">Daily transaction quest</p>
                <h2 className="mt-1 text-xl font-semibold text-text">Log one transaction</h2>
              </div>
              <span className="rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-xs font-semibold text-accent">+25 pts · +25 XP</span>
            </div>
            <p className="mt-3 text-sm leading-6 text-muted">Add your first income or expense today to earn 25 reward points and 25 XP.</p>
            <div className="mt-auto border-t border-border/70 pt-5">
              {dailyTransactionQuestClaimed ? (
                <QuestComplete tone="accent">Daily quest complete · come back tomorrow</QuestComplete>
              ) : (
                <Link to="/transactions" className="inline-flex cursor-pointer items-center justify-center rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">Add a transaction</Link>
              )}
            </div>
          </article>

          <article className="flex flex-col rounded-[24px] border border-primary/25 bg-primary/5 p-5 shadow-sm sm:p-6">
            <div className="flex items-start justify-between gap-4"><div><p className="text-sm text-primary">Community quest</p><h2 className="mt-1 text-xl font-semibold text-text">Make a friend</h2></div><span className="rounded-full border border-primary/25 bg-primary/10 px-2.5 py-1 text-xs font-semibold text-primary">+40 pts · +40 XP</span></div>
            <p className="mt-3 text-sm leading-6 text-muted">Send a friend request and have it accepted to earn your first friendship reward.</p>
            <div className="mt-auto border-t border-border/70 pt-5">{firstFriendQuestClaimed ? <QuestComplete tone="primary">Friend quest complete</QuestComplete> : hasAcceptedFriend === null ? <p className="text-sm text-muted">Checking your friends…</p> : hasAcceptedFriend ? <button type="button" onClick={() => claimCommunityQuest("first-friend-accepted", hasAcceptedFriend, 40, "Friend quest")} className="cursor-pointer rounded-xl bg-primary px-4 py-2.5 text-sm font-semibold text-background transition hover:-translate-y-0.5 hover:brightness-110">Claim 40 pts + 40 XP</button> : <Link to="/friends" className="inline-flex rounded-xl border border-primary/30 bg-primary/10 px-4 py-2.5 text-sm font-semibold text-primary transition hover:border-primary/55 hover:bg-primary/15">Find friends</Link>}</div>
          </article>

          <article className="flex flex-col rounded-[24px] border border-chart-3/25 bg-chart-3/5 p-5 shadow-sm sm:p-6">
            <div className="flex items-start justify-between gap-4"><div><p className="text-sm text-chart-3">Group quest</p><h2 className="mt-1 text-xl font-semibold text-text">Complete a group task</h2></div><span className="rounded-full border border-chart-3/25 bg-chart-3/10 px-2.5 py-1 text-xs font-semibold text-chart-3">+50 pts · +50 XP</span></div>
            <p className="mt-3 text-sm leading-6 text-muted">Add savings to a shared group goal to complete your first team task.</p>
            <div className="mt-auto border-t border-border/70 pt-5">{firstGroupQuestClaimed ? <QuestComplete tone="chart-3">Group quest complete</QuestComplete> : hasGroupTask === null ? <p className="text-sm text-muted">Checking shared goals…</p> : hasGroupTask ? <button type="button" onClick={() => claimCommunityQuest("first-group-task", hasGroupTask, 50, "Group quest")} className="cursor-pointer rounded-xl bg-chart-3 px-4 py-2.5 text-sm font-semibold text-background transition hover:-translate-y-0.5 hover:brightness-110">Claim 50 pts + 50 XP</button> : <Link to="/goals" className="inline-flex rounded-xl border border-chart-3/30 bg-chart-3/10 px-4 py-2.5 text-sm font-semibold text-chart-3 transition hover:border-chart-3/55 hover:bg-chart-3/15">View shared goals</Link>}</div>
          </article>

          <article className="rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-muted">Daily rhythm</p>
                <h2 className="mt-1 text-xl font-semibold text-text">{streak} day streak</h2>
                <p className="mt-1 text-xs text-muted">One check-in each day keeps your streak alive.</p>
              </div>
              <CalendarIcon />
            </div>
            <div className="mt-6 grid grid-cols-7 gap-1.5" aria-label="Check-ins for this week">
              {weekDays.map((day) => {
                const active = progress.checkinDates.includes(day.key);
                return (
                  <div key={day.key} className="flex min-w-0 flex-col items-center gap-2">
                    <span className={`text-xs ${day.isToday ? "font-semibold text-text" : "text-muted"}`}>{day.label}</span>
                    <span className={`flex size-9 items-center justify-center rounded-lg border text-sm tabular-nums ${active ? "border-accent/50 bg-accent/10 text-accent" : day.isToday ? "border-dashed border-accent/40 text-muted" : "border-border/70 bg-background text-muted/80"}`}>
                      {active ? <CheckIcon /> : day.date}
                    </span>
                  </div>
                );
              })}
            </div>
            <button type="button" onClick={recordCheckIn} disabled={checkedInToday} className="mt-6 flex w-full cursor-pointer items-center justify-between gap-3 rounded-lg bg-primary px-4 py-3 text-left text-background transition hover:-translate-y-0.5 hover:bg-primary-hover disabled:cursor-default disabled:bg-background disabled:text-muted">
              <span>
                <span className="block text-sm font-semibold">{checkedInToday ? "Check-in complete" : "Record today's check-in"}</span>
                <span className="mt-0.5 block text-xs opacity-80">{checkedInToday ? "Come back tomorrow to keep your streak." : "Add 25 XP and 25 points"}</span>
              </span>
              <span className="shrink-0 text-sm font-semibold">{checkedInToday ? "Done" : "+25"}</span>
            </button>
          </article>

          <article className="flex flex-col rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-sm text-muted">Weekly challenge</p>
                <h2 className="mt-1 text-xl font-semibold text-text">Show up five days</h2>
              </div>
              <span className="text-sm font-semibold tabular-nums text-text">{weekCount}<span className="text-muted"> / 5</span></span>
            </div>
            <p className="mt-2 max-w-sm text-sm leading-6 text-muted">Log a check-in on five different days this week. Progress starts fresh every Monday.</p>
            <div className="mt-7 flex gap-2" aria-label={`${Math.min(5, weekCount)} of 5 challenge days completed`}>
              {Array.from({ length: 5 }, (_, index) => <span key={index} className={`h-2 flex-1 rounded-sm ${index < weekCount ? "bg-accent" : "bg-background"}`} />)}
            </div>
            <div className="mt-auto flex flex-wrap items-center justify-between gap-3 border-t border-border pt-5">
              {challengeClaimed ? <QuestComplete tone="accent">Reward collected this week</QuestComplete> : <p className="text-sm text-muted">{challengeComplete ? "Challenge complete" : `${5 - weekCount} more ${5 - weekCount === 1 ? "day" : "days"} to go`}</p>}
              <button type="button" onClick={claimChallenge} disabled={!challengeComplete || challengeClaimed} className="cursor-pointer rounded-lg border border-border px-4 py-2.5 text-sm font-semibold text-text transition hover:border-accent/50 hover:text-accent disabled:cursor-default disabled:text-muted">
                {challengeClaimed ? "Collected" : "Claim 80 pts + 80 XP"}
              </button>
            </div>
          </article>
        </section>

        <section>
          <div className="flex flex-wrap items-end justify-between gap-4 rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-6">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">Your collection</p>
              <h2 className="mt-2 text-xl font-semibold text-text">Reward shelf</h2>
              <p className="mt-1 text-sm leading-5 text-muted">Unlock profile details and workspace accents with points you earn.</p>
            </div>
            <div className="w-full max-w-xs rounded-2xl border border-border/70 bg-background/55 px-4 py-3 sm:w-64">
              <div className="flex items-center justify-between gap-3 text-xs"><span className="text-muted">Collection</span><span className="font-semibold tabular-nums text-text">{unlockedRewardCount} / {rewards.length}</span></div>
              <div className="mt-2 h-2 overflow-hidden rounded-full bg-surface" role="progressbar" aria-label="Rewards unlocked" aria-valuemin={0} aria-valuemax={rewards.length} aria-valuenow={unlockedRewardCount}><div className="h-full rounded-full bg-accent transition-[width] duration-300" style={{ width: `${(unlockedRewardCount / rewards.length) * 100}%` }} /></div>
            </div>
          </div>
          <div className="mt-5 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
            {rewards.map((reward) => {
              const isLegendCard = reward.requiredLevel === MAX_LEVEL;
              const isUnlocked = rewardIsUnlocked(reward, progress);
              const isEquipped = reward.type === "Theme"
                ? progress.equippedThemeId === reward.id
                : reward.type === "Title"
                  ? progress.equippedTitleId === reward.id
                  : progress.equippedProfileFrameId === reward.id;
              const justUnlocked = recentlyUnlockedRewardId === reward.id;
              const canAfford = progress.points >= reward.cost;
              const actionLabel = reward.type === "Theme"
                ? isEquipped ? "Turn off" : isUnlocked ? "Use theme" : canAfford ? "Unlock & use" : `Need ${(reward.cost - progress.points).toLocaleString("en-US")} more`
                : isEquipped ? "Unequip" : isUnlocked ? "Equip" : canAfford ? "Unlock" : `Need ${(reward.cost - progress.points).toLocaleString("en-US")} more`;

              if (isLegendCard) {
                const legendBlocked = reward.requiredLevel !== undefined && level < reward.requiredLevel;
                return (
                  <article key={reward.id} className={`group/reward reward-card-legend relative flex min-w-0 flex-col overflow-hidden rounded-[26px] p-5 transition duration-200 hover:-translate-y-1 sm:p-6 ${reward.type === "Title" ? "reward-card-legend-title" : "reward-card-legend-frame"} ${justUnlocked ? "reward-unlocked-pop" : ""}`}>
                    <span className="legend-card-ribbon"><StarIcon /> Level {MAX_LEVEL} exclusive</span>
                    <div className="pointer-events-none absolute -right-16 -top-20 size-52 rounded-full bg-[#b78afa]/25 blur-3xl" aria-hidden="true" />
                    <div className="pointer-events-none absolute -bottom-24 -left-16 size-52 rounded-full bg-[#f5c56b]/20 blur-3xl" aria-hidden="true" />
                    <span className="legend-card-stars pointer-events-none absolute inset-0" aria-hidden="true" />
                    <div className="relative flex items-center justify-between gap-3 pt-8">
                      <span className={`legend-card-emblem ${reward.type === "Title" ? "legend-card-emblem-title" : "legend-card-emblem-frame"}`}><RewardIcon kind={reward.type} /></span>
                      <div className="flex flex-wrap justify-end gap-1.5">
                        {isUnlocked && <span className={`legend-card-owned inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${justUnlocked ? "reward-owned-badge-new" : ""}`}><span className="reward-owned-check inline-flex"><CheckIcon /></span>{justUnlocked ? "Just unlocked" : "Unlocked"}</span>}
                        {isEquipped && <span className="legend-card-active rounded-full border px-2.5 py-1 text-[10px] font-semibold">Active</span>}
                        {!isUnlocked && <span className="legend-card-locked inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold"><LockIcon /> Reach Level {reward.requiredLevel}</span>}
                      </div>
                    </div>
                    <h3 className={`legend-card-name relative mt-5 text-2xl font-bold leading-tight ${reward.type === "Title" ? "legend-card-name-title" : "legend-card-name-frame"}`}>{reward.name}</h3>
                    <p className="relative mt-2 min-h-10 text-sm leading-6 text-[#e6dcf5]/80">{reward.description}</p>
                    <div className="relative mt-5 flex min-h-14 items-center gap-3 rounded-2xl border border-white/10 bg-black/25 px-3.5 py-3">
                      {reward.type === "Title" ? (
                        <>
                          <span className="text-[10px] font-semibold uppercase tracking-[0.14em] text-[#cbb9e6]/70">Preview</span>
                          <TitleBadge titleId={LEVEL_TEN_TITLE_ID} />
                        </>
                      ) : (
                        <>
                          <Avatar name={profileName || "You"} image={profile?.avatar_data ?? null} frameId={LEGEND_FRAME_ID} size="md" />
                          <span className="text-xs leading-5 text-[#e6dcf5]/75">Orbiting rings, 8 sparks, and a moving photo shine on your portrait.</span>
                        </>
                      )}
                    </div>
                    <div className="relative mt-5 flex items-center justify-between gap-3 border-t border-white/10 pt-4">
                      <span className="text-xs font-semibold uppercase tracking-[0.12em] text-[#f5c56b]">Free · Level {MAX_LEVEL} reward</span>
                      <button type="button" onClick={() => redeemOrEquip(reward)} disabled={!isUnlocked && legendBlocked} className="legend-card-button inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-bold transition disabled:cursor-default disabled:opacity-70">
                        <span className={isUnlocked ? "reward-action-check" : "reward-lock-icon"}>{isUnlocked ? <CheckIcon /> : <LockIcon />}</span>
                        {isEquipped ? "Unequip" : isUnlocked ? "Equip" : `Reach Level ${reward.requiredLevel}`}
                      </button>
                    </div>
                    {isEquipped && <p className="relative mt-3 text-xs text-[#f5c56b]">{reward.type === "Title" ? "Displayed on your profile with a golden animated glow" : "Active on your profile · click Unequip to remove it"}</p>}
                  </article>
                );
              }

              return (
                <article key={reward.id} className={`group/reward relative flex min-w-0 flex-col overflow-hidden rounded-[24px] border bg-surface p-5 shadow-sm transition duration-200 hover:-translate-y-1 hover:shadow-xl sm:p-6 ${isUnlocked ? "reward-card-owned" : "reward-card-locked"} ${justUnlocked ? "reward-unlocked-pop border-accent/70" : isEquipped ? "border-accent/55 shadow-accent/10" : "border-border/80 hover:border-border"}`}>
                  <div className="pointer-events-none absolute -right-16 -top-20 size-48 rounded-full opacity-0 blur-3xl transition-opacity duration-300 group-hover/reward:opacity-20" style={{ backgroundColor: reward.accent }} aria-hidden="true" />
                  <div className="relative flex items-center justify-between gap-3">
                    <span className="flex size-11 items-center justify-center rounded-2xl border bg-background transition-transform duration-200 group-hover/reward:scale-105" style={{ borderColor: `color-mix(in srgb, ${reward.accent} 32%, var(--color-border))`, color: reward.accent }}><RewardIcon kind={reward.type} /></span>
                    <div className="flex flex-wrap justify-end gap-1.5">
                      {isUnlocked && <span className={`reward-owned-badge inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${justUnlocked ? "reward-owned-badge-new" : ""}`}><span className="reward-owned-check inline-flex"><CheckIcon /></span>{justUnlocked ? "Just unlocked" : "Unlocked"}</span>}
                      {isEquipped && <span className="rounded-full border border-accent/25 bg-accent/10 px-2.5 py-1 text-[10px] font-semibold text-accent">Active</span>}
                      {!isUnlocked && <span className="reward-locked-badge inline-flex items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-semibold"><span className="reward-status-lock inline-flex"><LockIcon /></span>{reward.type} · Locked</span>}
                    </div>
                  </div>
                  <h3 className="relative mt-5 text-lg font-semibold text-text">{reward.name}</h3>
                  <p className="relative mt-1 min-h-10 text-sm leading-5 text-muted">{reward.description}</p>
                  <div className="relative mt-5 flex items-center justify-between gap-3 border-t border-border pt-4">
                    <span className="text-base font-semibold tabular-nums text-text">{reward.cost.toLocaleString("en-US")} <span className="text-xs font-normal text-muted">pts</span></span>
                    <button type="button" onClick={() => redeemOrEquip(reward)} disabled={!isUnlocked && !canAfford} className={`reward-action-button inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-background/80 px-3.5 py-2.5 text-xs font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent disabled:cursor-default disabled:text-muted ${isUnlocked ? "reward-action-owned" : "reward-action-locked"}`}><span className={isUnlocked ? "reward-action-check" : "reward-lock-icon"}>{isUnlocked ? <CheckIcon /> : <LockIcon />}</span>
                      {actionLabel}
                    </button>
                  </div>
                  {isEquipped && <p className="mt-3 text-xs text-accent">{reward.type === "Theme" ? "Active across CashFlow · also managed in Settings" : reward.type === "Title" ? "Displayed on your profile" : "Active on your profile · click Unequip to remove it"}</p>}
                </article>
              );
            })}
          </div>
        </section>
        <footer className="border-t border-border/70 pt-4 text-xs leading-5 text-muted">
          Points and rewards are saved in this browser and stay separate from your financial account balance.
        </footer>
        <section className="rounded-[24px] border border-border/80 bg-surface p-5 shadow-sm sm:p-7">
          <div className="flex items-end justify-between gap-4">
            <div><p className="text-xs font-semibold uppercase tracking-[0.16em] text-accent">Community</p><h2 className="mt-1 text-xl font-semibold text-text">XP leaderboard</h2><p className="mt-1 text-sm text-muted">Add people to your circle and see their equipped CashFlow style.</p></div>
            <span className="rounded-full border border-accent/25 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent">Top {Math.min(leaderboard.length, 50)}</span>
          </div>
          {leaderboardLoading ? <p className="mt-5 text-sm text-muted">Loading the leaderboard…</p> : leaderboardError ? <p role="alert" className="mt-5 rounded-2xl border border-danger/30 bg-danger/5 p-5 text-sm text-danger">{leaderboardError}</p> : leaderboard.length === 0 ? <p className="mt-5 rounded-2xl border border-dashed border-border p-5 text-sm text-muted">No one has earned shared XP yet. Complete a transaction quest, savings goal, or monthly limit to appear here.</p> : <ol className="mt-5 divide-y divide-border/70">
            {leaderboard.map((entry, index) => {
              const isSelf = entry.relationship === "self";
              const relationship = entry.relationship ?? "none";
              const entryTitleId = isSelf ? equippedTitleId : entry.equipped_title_id;
              const entryFrameId = isSelf ? equippedProfileFrameId : entry.equipped_profile_frame_id;
              const requestSent = relationship === "outgoing" || friendRequestsSent.includes(entry.user_id);
              return (
                <li key={entry.user_id} className={`leaderboard-row flex flex-wrap items-center gap-3 px-2 py-3.5 sm:gap-4 ${isSelf ? "leaderboard-row-self" : ""}`}>
                  <span className={`flex min-w-9 shrink-0 items-center justify-center rounded-full border px-2 text-xs font-bold tabular-nums ${isSelf ? "h-9 border-primary/35 bg-primary/10 text-primary" : index < 3 ? "size-9 border-accent/35 bg-accent/10 text-accent" : "size-9 border-border bg-background text-muted"}`}>{isSelf ? "You" : String(index + 1).padStart(2, "0")}</span>
                  <Avatar name={entry.name} image={entry.avatar_data} frameId={entryFrameId} size="md" />
                  <span className="flex min-w-0 flex-1 flex-wrap items-center gap-x-2 gap-y-1">
                    <span className="truncate text-sm font-semibold text-text">{entry.name}</span>
                    <TitleBadge titleId={entryTitleId} />
                  </span>
                  <span className="shrink-0 text-sm font-semibold tabular-nums"><span className="points-value">{entry.xp.toLocaleString("en-US")}</span> <span className="text-xs font-normal text-muted">XP</span></span>
                  {isSelf ? <span className="shrink-0 rounded-xl border border-primary/25 bg-primary/8 px-3 py-2 text-xs font-semibold text-primary">Your account</span> : relationship === "incoming" ? <Link to="/friends" className="inline-flex shrink-0 items-center gap-2 rounded-xl border border-primary/30 bg-primary/10 px-3.5 py-2.5 text-xs font-semibold text-primary transition hover:border-primary/55 hover:bg-primary/15">Review request <span aria-hidden="true">→</span></Link> : <button type="button" disabled={relationship !== "none" || addingFriendId === entry.user_id || requestSent} onClick={() => void addLeaderboardPlayer(entry.user_id)} className={`leaderboard-add-button inline-flex shrink-0 items-center gap-2 rounded-xl border px-3.5 py-2.5 text-xs font-semibold transition disabled:cursor-default ${relationship === "friends" ? "border-income/25 bg-income/10 text-income disabled:opacity-100" : requestSent ? "border-border bg-background/70 text-muted disabled:opacity-100" : "border-accent/35 bg-accent/10 text-accent shadow-sm hover:border-accent/60 hover:bg-accent/15 hover:shadow-md disabled:opacity-60"}`}>
                    {relationship === "none" && !requestSent && (addingFriendId === entry.user_id ? <span className="size-3.5 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : <FriendPlusIcon />)}
                    {relationship === "friends" ? "Friends" : requestSent ? "Request sent" : addingFriendId === entry.user_id ? "Sending request…" : "Add friend"}
                  </button>}
                </li>
              );
            })}
          </ol>}
        </section>
      </div>
      {levelUp && (
        <div className="level-up-overlay" role="status" aria-live="polite">
          <div className="level-up-card">
            <span className="level-up-halo" aria-hidden="true" />
            {Array.from({ length: LEVEL_UP_SPARK_COUNT }, (_, index) => <span key={index} className={`level-up-spark level-up-spark-${index + 1}`} aria-hidden="true" />)}
            <p className="level-up-kicker">Level up</p>
            <p className="level-up-number">{String(levelUp.level).padStart(2, "0")}</p>
            <p className="level-up-rank">{levelUp.rank}</p>
            {levelUp.level >= MAX_LEVEL && <p className="level-up-unlock">CashFlow Legend title and Legend Aura frame unlocked</p>}
          </div>
        </div>
      )}
    </PageLayout>
  );
}

function LevelRing({ info }: { info: LevelInfo }) {
  const circumference = 2 * Math.PI * 37;
  const offset = circumference * (1 - info.progressPercent / 100);
  return (
    <div className={`level-ring relative flex size-[76px] shrink-0 items-center justify-center ${info.isMaxLevel ? "level-ring-max" : ""}`} role="img" aria-label={`Level ${info.level}, ${info.xpIntoLevel} of ${info.xpForLevel} XP to next level`}>
      <svg viewBox="0 0 88 88" className="absolute inset-0 size-full -rotate-90">
        <circle cx="44" cy="44" r="37" fill="none" stroke="var(--color-border)" strokeWidth="5" />
        <circle cx="44" cy="44" r="37" fill="none" stroke="var(--color-accent)" strokeWidth="5" strokeLinecap="round" strokeDasharray={circumference} strokeDashoffset={offset} className="transition-[stroke-dashoffset] duration-700" />
      </svg>
      <span className="level-ring-number relative text-xl font-semibold tabular-nums">{String(info.level).padStart(2, "0")}</span>
    </div>
  );
}

function TitleBadge({ titleId }: { titleId?: string | null }) {
  const name = getRewardTitleName(titleId);
  if (!name) return null;
  if (titleId === LEVEL_TEN_TITLE_ID) {
    return (
      <span className="legend-title-badge shrink-0" title="Level 10 exclusive title">
        <StarIcon />
        <span className="legend-title-text relative z-[1]">{name}</span>
      </span>
    );
  }
  return <span className="inline-flex shrink-0 rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[10px] leading-4 font-semibold text-accent">{name}</span>;
}

function Avatar({ name, image, frameId, size = "md" }: { name: string; image: string | null; frameId?: string | null; size?: "sm" | "md" | "lg" }) {
  const sizeClass = size === "lg" ? "size-14 text-lg" : size === "sm" ? "size-8 text-[10px]" : "size-10 text-xs";
  const isLegend = frameId === LEGEND_FRAME_ID;
  const initials = name.split(" ").filter(Boolean).map((part) => part[0] ?? "").slice(0, 2).join("").toUpperCase() || "?";
  return (
    <span className={`avatar-shell relative inline-flex shrink-0 items-center justify-center ${sizeClass} ${isLegend ? "legend-avatar-shell" : ""}`}>
      {isLegend && (
        <>
          <span className="legend-avatar-ring legend-avatar-ring-one" aria-hidden="true" />
          <span className="legend-avatar-ring legend-avatar-ring-two" aria-hidden="true" />
          {Array.from({ length: LEGEND_SPARK_COUNT }, (_, index) => <span key={index} className={`legend-avatar-spark legend-avatar-spark-${index + 1}`} aria-hidden="true" />)}
        </>
      )}
      <span className={`avatar-core relative z-[1] flex size-full items-center justify-center overflow-hidden rounded-full border bg-background font-semibold text-accent ${isLegend ? "legend-avatar-core" : getProfileFrameAvatarClass(frameId)}`}>
        {image ? <img src={image} alt="" className="size-full object-cover" /> : initials}
        {isLegend && <span className="legend-avatar-shine" aria-hidden="true" />}
      </span>
    </span>
  );
}

function QuestComplete({ children, tone = "accent" }: { children: ReactNode; tone?: "accent" | "primary" | "chart-3" }) {
  return (
    <span className={`quest-complete quest-complete-${tone}`}>
      <span className="quest-complete-check" aria-hidden="true"><CheckIcon /></span>
      <span className="relative z-[1]">{children}</span>
      <span className="quest-complete-shine" aria-hidden="true" />
    </span>
  );
}

function Milestone({ title, detail, earned, last }: { title: string; detail: string; earned: boolean; last: boolean }) {
  return (
    <div className={`flex min-w-0 items-start gap-3 border-border py-4 ${last ? "border-b-0" : "border-b"}`}>
      <span className={`mt-0.5 flex size-5 shrink-0 items-center justify-center rounded-full ${earned ? "bg-accent/10 text-accent" : "bg-background text-muted"}`}>{earned ? <CheckIcon /> : <LockIcon />}</span>
      <span className="min-w-0"><span className={`block truncate text-sm font-medium ${earned ? "text-text" : "text-muted"}`}>{title}</span><span className="mt-1.5 block truncate text-xs leading-5 text-muted">{detail}</span></span>
    </div>
  );
}

function CalendarIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-5 text-muted"><rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M7.5 3v4M16.5 3v4M4 9.5h16M8 13h.01M12 13h.01M16 13h.01M8 17h.01M12 17h.01"/></svg>;
}

function CheckIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" className="size-3"><path d="m4 10 4 4 8-8"/></svg>;
}

function FriendPlusIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-4"><circle cx="7" cy="6.5" r="3"/><path d="M1.8 16a5.2 5.2 0 0 1 10.4 0M15.5 6.5v6m-3-3h6"/></svg>;
}

function LockIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-3"><rect x="4" y="8.5" width="12" height="9" rx="2"/><path d="M6.5 8.5V6a3.5 3.5 0 0 1 7 0v2.5"/></svg>;
}

function StarIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="currentColor" className="relative z-[1] size-3"><path d="M10 1.6l2.2 5.1 5.5.5-4.2 3.6 1.3 5.4L10 13.4l-4.8 2.8 1.3-5.4L2.3 7.2l5.5-.5L10 1.6Z"/></svg>;
}

function RewardIcon({ kind }: { kind: Reward["type"] }) {
  if (kind === "Theme") return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-4"><path d="M12 3.5a8.5 8.5 0 1 0 0 17h1.1a2.1 2.1 0 0 0 1.5-3.6 1.4 1.4 0 0 1 1-2.4h1.1a3.8 3.8 0 0 0 3.8-3.8c0-4.5-4.3-7.2-8.5-7.2Z"/><circle cx="7.8" cy="10" r=".8"/><circle cx="11" cy="7.7" r=".8"/><circle cx="15" cy="9" r=".8"/></svg>;
  if (kind === "Title") return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-5"><path d="M4.5 16.5 3 6.5l4.6 3.3L12 4.5l4.4 5.3L21 6.5l-1.5 10h-15ZM6 19.5h12"/></svg>;
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" className="size-5"><circle cx="12" cy="12" r="8.5"/><circle cx="12" cy="12" r="5.5"/><path d="m12 7.8 1.2 2.8 3 .3-2.3 2 .7 3-2.6-1.5-2.6 1.5.7-3-2.3-2 3-.3L12 7.8Z"/></svg>;
}
