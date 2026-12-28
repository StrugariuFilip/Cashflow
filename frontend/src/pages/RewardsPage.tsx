import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { Link } from "react-router";
import { toast } from "sonner";

import Coins from "../components/Coins";
import { CountUp } from "../components/Motion";
import CommunityAvatar from "../components/CommunityAvatar";
import LevelSteps from "../components/LevelSteps";
import PageLayout from "../components/PageLayout";
import TitleBadge from "../components/TitleBadge";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import {
  awardRewardOnce,
  claimRewardOnServer,
  formatReward,
  getDailyTransactionQuestActionId,
  getLevelInfo,
  getRewardStorageKey,
  getRewardTitleName,
  GOLD_BLACK_THEME_COST,
  LEGEND_FRAME_ID,
  LEVEL_TEN_TITLE_ID,
  MAX_LEVEL,
  REWARDS_UPDATED_EVENT,
  saveRewardProgress,
  syncRewardCosmetics,
  XP_PER_POINT,
} from "../lib/rewards";

type Reward = {
  id: string;
  name: string;
  cost: number;
  requiredLevel?: number;
  type: "Theme" | "Title" | "Profile frame";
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
  avatar_data: string | null;
};

const rewards: Reward[] = [
  {
    id: "gold-black",
    name: "Cherry Noir",
    cost: GOLD_BLACK_THEME_COST,
    type: "Theme",
  },
  {
    id: "steady-builder",
    name: "Steady Builder",
    cost: 250,
    type: "Title",
  },
  {
    id: "orbit-frame",
    name: "Orbit",
    cost: 300,
    type: "Profile frame",
  },
  {
    id: LEVEL_TEN_TITLE_ID,
    name: "CashFlow Legend",
    cost: 0,
    type: "Title",
    requiredLevel: MAX_LEVEL,
  },
  {
    id: LEGEND_FRAME_ID,
    name: "Legend Aura",
    cost: 0,
    type: "Profile frame",
    requiredLevel: MAX_LEVEL,
  },
];

const cardClass = "rounded-[22px] border border-border/70 bg-surface p-5 sm:p-6";
const headingClass = "page-title text-lg text-text";
const countClass = "ml-1 font-sans text-xs font-normal tabular-nums text-muted";
const buttonClass = "inline-flex min-h-11 cursor-pointer items-center justify-center gap-1.5 rounded-xl px-3 text-xs font-semibold transition focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent";
const primaryButtonClass = "bg-accent text-white hover:brightness-110";
const friendButtonClass = "border border-accent/35 bg-accent/10 text-accent hover:border-accent/60 disabled:cursor-default disabled:opacity-60";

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

function getInitialProgress(): PreviewProgress {
  return {
    points: 0,
    lifetimeXp: 0,
    checkinDates: [],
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

    // Reads progress saved by the first preview version.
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

async function fetchLeaderboard() {
  const response = await fetch(`${API_URL}/api/v1/users/leaderboard`, { headers: { Authorization: `Bearer ${getToken()}` } });
  if (!response.ok) throw new Error("Could not load the XP leaderboard.");
  return await response.json() as LeaderboardEntry[];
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
  const [confirmReset, setConfirmReset] = useState(false);
  const [devToolBusy, setDevToolBusy] = useState(false);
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
  const nextLevelSummary = levelInfo.isMaxLevel ? "max level reached" : `${levelInfo.xpToNextLevel.toLocaleString("en-US")} XP to level ${level + 1}`;
  const previousLevelRef = useRef(level);
  const milestoneStates = [
    { title: "First entry", detail: "A transaction", earned: hasFirstTransaction === true },
    { title: "A plan", detail: "A savings goal", earned: hasSavingsGoal === true },
    { title: "Daily habit", detail: "5-day streak", earned: streak >= 5 },
    { title: "Full week", detail: "Weekly challenge", earned: challengeClaimed },
    { title: "Level 5", detail: "Reach level 5", earned: level >= 5 },
    { title: "Legend", detail: "Reach level 10", earned: levelTenReached },
  ];
  const earnedMilestones = milestoneStates.filter((milestone) => milestone.earned).length;
  const unlockedRewardCount = rewards.filter((reward) => rewardIsUnlocked(reward, progress)).length;
  const equippedTitleId = progress.equippedTitleId;
  const equippedProfileFrameId = progress.equippedProfileFrameId;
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

    fetchLeaderboard()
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

  async function runDevTool(method: "POST" | "DELETE", path: string, update: () => PreviewProgress, message: string) {
    setDevToolBusy(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/users/me/reward-claims${path}`, { method, headers: { Authorization: `Bearer ${getToken()}` } });
      if (response.status === 404) throw new Error("Set ALLOW_DEV_TOOLS=true in backend/.env and restart the backend.");
      if (!response.ok) throw new Error("The server could not update your test rewards.");
      const next = update();
      setProgress(next);
      saveRewardProgress(next);
      setConfirmReset(false);
      setNotice(message);
      setLeaderboard(await fetchLeaderboard());
      setLeaderboardError("");
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "The server could not update your test rewards.");
    } finally {
      setDevToolBusy(false);
    }
  }

  function addTestXp() {
    void runDevTool("POST", "/test-xp", () => {
      const current = readProgress();
      return { ...current, points: current.points + 10, lifetimeXp: current.lifetimeXp + 100 };
    }, "Test reward added · 100 XP and 10 coins");
  }

  function resetRewards() {
    void runDevTool("DELETE", "", getInitialProgress, "Rewards reset · 0 XP and 0 coins");
  }

  function recordCheckIn() {
    if (checkedInToday) return;
    const next = {
      ...progress,
      points: progress.points + 25,
      lifetimeXp: progress.lifetimeXp + 25 * XP_PER_POINT,
      checkinDates: [...progress.checkinDates, today],
    };
    setProgress(next);
    saveRewardProgress(next);
    claimRewardOnServer(`check-in:${today}`);
    setNotice(`Check-in recorded · ${formatReward(25)}`);
  }

  function claimCommunityQuest(actionId: "first-friend-accepted" | "first-group-task", eligible: boolean | null, points: number, label: string) {
    if (!eligible || progress.claimedActions.includes(actionId)) return;
    if (awardRewardOnce(actionId, points)) {
      setProgress(readProgress());
      setNotice(`${label} completed · ${formatReward(points)}`);
    }
  }

  function claimChallenge() {
    if (!challengeComplete || challengeClaimed) return;
    const next = {
      ...progress,
      points: progress.points + 80,
      lifetimeXp: progress.lifetimeXp + 80 * XP_PER_POINT,
      claimedChallengeWeek: currentWeek,
    };
    setProgress(next);
    saveRewardProgress(next);
    claimRewardOnServer(`weekly-challenge:${currentWeek}`);
    setNotice(`Weekly reward claimed · ${formatReward(80)}`);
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
    <PageLayout
      title="Progress & rewards"
      actions={<>
        <Coins counting value={progress.points} size={22} className="gap-2 self-center rounded-full border border-border bg-surface py-1.5 pr-4 pl-2 text-lg font-bold text-text" />
        {import.meta.env.DEV && import.meta.env.VITE_SHOW_DEV_TOOLS === "true" && <>
          <button type="button" disabled={devToolBusy} onClick={addTestXp} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted transition hover:border-accent/40 hover:text-text disabled:cursor-default disabled:opacity-60">+100 XP test</button>
          <button type="button" disabled={devToolBusy} onClick={() => setConfirmReset(true)} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-medium text-muted transition hover:border-accent/40 hover:text-text disabled:cursor-default disabled:opacity-60">Reset</button>
        </>}
      </>}
    >
      <div className="space-y-6 pb-10">
        {notice && <p role="status" aria-live="polite" className="text-sm text-accent">{notice}</p>}

        <section className={`rewards-hero ${cardClass} flex items-center gap-5 sm:gap-8 sm:p-8`}>
          <CommunityAvatar name={profileName || "You"} image={profile?.avatar_data} frameId={equippedProfileFrameId} xl />
          <div className="min-w-0 flex-1">
            <h2 className="page-title text-2xl leading-tight tracking-tight text-text [overflow-wrap:anywhere] sm:text-3xl">{profileName || (profileLoading ? "Loading profile…" : "Your profile")}</h2>
            {equippedTitleId && <div className="mt-1.5 flex origin-left max-[359px]:scale-80"><TitleBadge titleId={equippedTitleId} large /></div>}
            <div className="mt-4" role="progressbar" aria-label="Level progress" aria-valuemin={0} aria-valuemax={MAX_LEVEL} aria-valuenow={level} aria-valuetext={`Level ${level} of ${MAX_LEVEL} · ${levelInfo.lifetimeXp.toLocaleString("en-US")} lifetime XP · ${nextLevelSummary}`}>
              <LevelSteps level={level} percent={levelInfo.progressPercent} />
            </div>
            <p className="mt-2 text-xs leading-5 tabular-nums text-muted">Level {level} of {MAX_LEVEL} · <CountUp value={levelInfo.lifetimeXp} /> lifetime XP · {nextLevelSummary}</p>
          </div>
        </section>

        <div className="grid gap-4 lg:grid-cols-[3fr_2fr]">
          <section className={cardClass}>
            <h2 className={headingClass}>Today</h2>
            <ul className="mt-2 divide-y divide-border/60">
              <Quest title="Log one transaction" points={25} done={dailyTransactionQuestClaimed} detail={dailyTransactionQuestClaimed ? "Done · back tomorrow" : <QuestLink to="/transactions">Add a transaction</QuestLink>} />
              <Quest
                title="Make a friend"
                points={40}
                done={firstFriendQuestClaimed}
                detail={firstFriendQuestClaimed ? "Done" : hasAcceptedFriend === null ? "Checking your friends…" : hasAcceptedFriend ? "Ready to claim" : <QuestLink to="/friends">Find friends</QuestLink>}
                onClaim={hasAcceptedFriend ? () => claimCommunityQuest("first-friend-accepted", hasAcceptedFriend, 40, "Friend quest") : undefined}
              />
              <Quest
                title="Add savings to a group goal"
                points={50}
                done={firstGroupQuestClaimed}
                detail={firstGroupQuestClaimed ? "Done" : hasGroupTask === null ? "Checking shared goals…" : hasGroupTask ? "Ready to claim" : <QuestLink to="/goals">View shared goals</QuestLink>}
                onClaim={hasGroupTask ? () => claimCommunityQuest("first-group-task", hasGroupTask, 50, "Group quest") : undefined}
              />
              <Quest
                title="Show up five days this week"
                points={80}
                done={challengeClaimed}
                detail={<>
                  {!challengeClaimed && <span className="my-1.5 flex max-w-52 gap-1" aria-hidden="true">{Array.from({ length: 5 }, (_, index) => <span key={index} className={`h-1 flex-1 rounded-sm ${index < weekCount ? "accent-mark bg-accent" : "bg-border"}`} />)}</span>}
                  {challengeClaimed ? "Done" : `${Math.min(5, weekCount)} of 5`} · resets Monday
                </>}
                onClaim={challengeComplete ? claimChallenge : undefined}
              />
            </ul>
          </section>

          <section className={cardClass}>
            <h2 className={headingClass}>{streak} day streak</h2>
            <p className="mt-1 text-xs text-muted">One check-in a day keeps it going.</p>
            <ol className="mt-4 grid grid-cols-7 gap-1.5" aria-label="Check-ins for this week">
              {weekDays.map((day) => {
                const active = progress.checkinDates.includes(day.key);
                return (
                  <li key={day.key} className="flex min-w-0 flex-col items-center gap-1.5">
                    <span className={`text-xs ${day.isToday ? "font-semibold text-text" : "text-muted"}`}>{day.label}</span>
                    <span className={`flex h-10 w-full items-center justify-center rounded-lg text-sm font-semibold tabular-nums ${active ? "accent-mark bg-accent text-white" : day.isToday ? "border border-dashed border-accent text-text" : "border border-border text-muted"}`}>
                      {active ? <><CheckIcon /><span className="sr-only">{day.date}, checked in</span></> : day.date}
                    </span>
                  </li>
                );
              })}
            </ol>
            {checkedInToday
              ? <p className="mt-4 text-xs text-muted">Checked in today. Come back tomorrow.</p>
              : <button type="button" onClick={recordCheckIn} className={`${buttonClass} ${primaryButtonClass} mt-4 w-full`}>Check in <Coins value={25} /> <span className="tabular-nums">+{25 * XP_PER_POINT} XP</span></button>}
          </section>
        </div>

        <section className={cardClass}>
          <h2 className={headingClass}>Milestones <span className={countClass}>{earnedMilestones} of {milestoneStates.length}</span></h2>
          <ol className="mt-3 sm:flex sm:h-18">
            {milestoneStates.map((milestone, index) => {
              const last = index === milestoneStates.length - 1;
              return (
                <li key={milestone.title} className={`relative flex gap-3 sm:block sm:pb-0 ${last ? "sm:w-6" : "pb-5 sm:flex-1"}`}>
                  {!last && <span className={`absolute bottom-0 left-3 top-6 w-0.5 -translate-x-1/2 sm:bottom-auto sm:left-6 sm:right-0 sm:top-3 sm:h-0.5 sm:w-auto sm:translate-x-0 sm:-translate-y-1/2 ${milestone.earned ? "accent-mark bg-accent" : "bg-border"}`} aria-hidden="true" />}
                  <span className={`relative flex size-6 shrink-0 items-center justify-center rounded-full ${milestone.earned ? "accent-mark bg-accent text-white" : "border border-border bg-surface text-muted"}`}>
                    {milestone.earned ? <CheckIcon /> : <span className="size-1 rounded-full bg-current" />}
                  </span>
                  <span className={`min-w-0 sm:absolute sm:top-8 sm:whitespace-nowrap ${index === 0 ? "sm:left-0" : last ? "sm:right-0 sm:text-right" : "sm:left-3 sm:-translate-x-1/2 sm:text-center"}`}>
                    <span className="block text-sm font-semibold text-text">{milestone.title}<span className="sr-only">{milestone.earned ? ", earned" : ", not earned yet"}</span></span>
                    <span className="block text-xs leading-5 text-muted">{milestone.detail}</span>
                  </span>
                </li>
              );
            })}
          </ol>
        </section>

        <section>
          <h2 className={headingClass}>Reward shelf <span className={countClass}>{unlockedRewardCount} of {rewards.length} collected</span></h2>
          <div className="mt-3 grid grid-cols-2 gap-3 sm:grid-cols-3 xl:grid-cols-5">
            {rewards.map((reward) => {
              const levelLocked = reward.requiredLevel !== undefined && level < reward.requiredLevel;
              const isUnlocked = rewardIsUnlocked(reward, progress);
              const isEquipped = reward.type === "Theme"
                ? progress.equippedThemeId === reward.id
                : reward.type === "Title"
                  ? progress.equippedTitleId === reward.id
                  : progress.equippedProfileFrameId === reward.id;
              const canAfford = progress.points >= reward.cost;
              const kind = reward.type === "Profile frame" ? "Photo frame" : reward.type;
              const actionLabel = isUnlocked ? reward.type === "Theme" ? "Use theme" : "Equip" : levelLocked ? `Reach Level ${reward.requiredLevel}` : canAfford ? "Unlock" : `Need ${(reward.cost - progress.points).toLocaleString("en-US")} more coins`;

              return (
                <article key={reward.id} id={`reward-${reward.id}`} className={`flex min-w-0 flex-col rounded-[22px] border bg-surface p-3 sm:p-4 ${reward.requiredLevel ? "profile-legend-card" : "border-border/70"} ${recentlyUnlockedRewardId === reward.id ? "reward-unlocked-pop" : ""}`}>
                  <div className="flex h-20 items-center justify-center">
                    {reward.type === "Theme"
                      ? <span className="flex gap-1.5" aria-hidden="true">{[1, 2, 3].map((color) => <span key={color} className="cherry-noir-swatch h-9 w-6 rounded-md" />)}</span>
                      : reward.type === "Title"
                        ? <span className="flex shrink-0 max-sm:scale-85"><TitleBadge titleId={reward.id} /></span>
                        : <CommunityAvatar name={profileName || "You"} image={profile?.avatar_data} frameId={reward.id} />}
                  </div>
                  <div className="mt-2 mb-3">
                    <h3 className="text-sm font-semibold text-text">{reward.name}</h3>
                    <p className="text-xs leading-5 text-muted">{reward.requiredLevel ? `Level ${reward.requiredLevel} ${reward.type === "Title" ? "title" : "frame"}` : kind}</p>
                    {!isUnlocked && reward.cost > 0 && <Coins value={reward.cost} className="mt-1 text-sm font-bold text-text" />}
                  </div>
                  {isEquipped ? (
                    <button type="button" onClick={() => redeemOrEquip(reward)} aria-label={`Equipped, ${reward.type === "Theme" ? "turn off" : "unequip"} ${reward.name}`} className={`${buttonClass} ${primaryButtonClass} accent-mark group/equipped mt-auto`}>
                      <span className="group-hover/equipped:hidden group-focus-visible/equipped:hidden">Equipped</span>
                      <span className="hidden group-hover/equipped:inline group-focus-visible/equipped:inline">{reward.type === "Theme" ? "Turn off" : "Unequip"}</span>
                    </button>
                  ) : (
                    <button type="button" onClick={() => redeemOrEquip(reward)} disabled={!isUnlocked && (levelLocked || !canAfford)} aria-label={`${actionLabel}, ${reward.name}`} className={`${buttonClass} mt-auto border border-border text-text hover:border-accent/50 hover:text-accent disabled:cursor-default disabled:border-border disabled:text-muted`}>
                      {!isUnlocked && <LockIcon />}{isUnlocked || levelLocked || canAfford ? actionLabel : <>Need <Coins value={reward.cost - progress.points} /></>}
                    </button>
                  )}
                </article>
              );
            })}
          </div>
        </section>

        <section className={cardClass}>
          <h2 className={headingClass}>XP leaderboard</h2>
          {leaderboardLoading ? <p className="mt-3 text-sm text-muted">Loading the leaderboard…</p> : leaderboardError ? <p role="alert" className="mt-3 text-sm text-danger">{leaderboardError}</p> : leaderboard.length === 0 ? <p className="mt-3 text-sm text-muted">No one has earned shared XP yet. Complete a transaction quest, savings goal, or monthly limit to appear here.</p> : <ol className="-mx-3 mt-3 divide-y divide-border/60 border-t border-border/60">
            {leaderboard.map((entry, index) => {
              const isSelf = entry.relationship === "self";
              const relationship = entry.relationship ?? "none";
              const titleName = getRewardTitleName(isSelf ? equippedTitleId : entry.equipped_title_id);
              const requestSent = relationship === "outgoing" || friendRequestsSent.includes(entry.user_id);
              return (
                <li key={entry.user_id} className={`flex min-h-18 flex-wrap items-center gap-x-3 gap-y-1 px-3 py-3 sm:gap-x-4 ${isSelf ? "bg-accent/10" : ""}`}>
                  <span className={`flex size-7 shrink-0 items-center justify-center rounded-full text-sm tabular-nums ${index < 3 ? `leaderboard-medal leaderboard-medal-${index + 1} font-bold` : "text-muted"}`}>{index + 1}</span>
                  <CommunityAvatar name={entry.name} image={entry.avatar_data} frameId={isSelf ? equippedProfileFrameId : entry.equipped_profile_frame_id} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold text-text">{isSelf ? "You" : entry.name}</span>
                    {titleName && <span className="block truncate text-xs text-muted">{titleName}</span>}
                    <span className="mt-1.5 block h-1 overflow-hidden rounded-full bg-border" aria-hidden="true"><span className="accent-mark block h-full rounded-full bg-accent" style={{ width: `${(entry.xp / Math.max(1, leaderboard[0].xp)) * 100}%` }} /></span>
                  </span>
                  <span className={`flex items-center text-xs text-muted max-sm:order-last max-sm:basis-full max-sm:pl-23 sm:w-32 sm:justify-end ${isSelf ? "max-sm:hidden" : ""}`}>
                    {isSelf ? null : relationship === "friends" ? <span className="inline-flex items-center gap-1"><CheckIcon /> Friends</span> : requestSent ? "Request sent" : relationship === "incoming" ? <Link to="/friends" className={`${buttonClass} ${friendButtonClass}`}>Review request</Link> : <button type="button" disabled={addingFriendId === entry.user_id} onClick={() => void addLeaderboardPlayer(entry.user_id)} className={`${buttonClass} ${friendButtonClass}`}>
                      <FriendPlusIcon /> {addingFriendId === entry.user_id ? "Sending…" : "Add friend"}
                    </button>}
                  </span>
                  <span className="min-w-18 shrink-0 text-right text-base font-bold tabular-nums text-text sm:min-w-24 sm:text-xl">{entry.xp.toLocaleString("en-US")} <span className="text-xs font-semibold text-muted">XP</span></span>
                </li>
              );
            })}
          </ol>}
        </section>
      </div>
      {levelUp && (
        <div className="level-up-overlay" role="status" aria-live="polite">
          <div className="w-full max-w-sm rounded-[22px] border border-border bg-surface p-6 text-center sm:p-8">
            <p className="page-title text-4xl text-text">Level {levelUp.level}</p>
            <p className="mt-1 mb-5 text-sm font-semibold text-muted">{levelUp.rank}</p>
            <LevelSteps level={levelUp.level} percent={levelInfo.progressPercent} animated />
            {levelUp.level >= MAX_LEVEL && <p className="mt-4 text-xs text-muted">CashFlow Legend title and Legend Aura frame unlocked</p>}
          </div>
        </div>
      )}
      {confirmReset && (
        <div className="fixed inset-0 z-[230] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget && !devToolBusy) setConfirmReset(false); }}>
          <section role="alertdialog" aria-modal="true" aria-labelledby="reset-rewards-title" className="w-full max-w-md rounded-[24px] border border-border bg-surface p-6 shadow-2xl">
            <h2 id="reset-rewards-title" className="text-xl font-bold text-text">Reset your rewards?</h2>
            <p className="mt-2 text-sm leading-6 text-muted">Your XP, coins, check-ins, claimed quests and unlocked rewards will be removed, here and on the leaderboard. This cannot be undone.</p>
            <div className="mt-6 flex justify-end gap-2">
              <button type="button" autoFocus disabled={devToolBusy} onClick={() => setConfirmReset(false)} className="cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 border border-border text-muted hover:border-accent hover:text-text">Cancel</button>
              <button type="button" disabled={devToolBusy} onClick={resetRewards} className="cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold transition disabled:cursor-not-allowed disabled:opacity-60 bg-danger text-background hover:brightness-110">{devToolBusy ? "Resetting…" : "Yes, reset"}</button>
            </div>
          </section>
        </div>
      )}
    </PageLayout>
  );
}

function QuestLink({ to, children }: { to: string; children: ReactNode }) {
  return <Link to={to} className="inline-block rounded py-1 font-semibold text-accent underline-offset-4 hover:underline focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">{children} <span aria-hidden="true">›</span></Link>;
}

function Quest({ title, detail, points, done, onClaim }: { title: string; detail: ReactNode; points: number; done: boolean; onClaim?: () => void }) {
  return (
    <li className="flex min-h-16 items-center gap-3 py-2">
      <span className={`flex size-5 shrink-0 items-center justify-center rounded-full ${done ? "accent-mark bg-accent text-white" : "border-2 border-muted"}`}>{done && <CheckIcon />}</span>
      <div className="min-w-0 flex-1">
        <p className={`text-sm font-semibold ${done ? "text-muted line-through" : "text-text"}`}>{title}</p>
        <div className="text-xs leading-5 text-muted">{detail}</div>
      </div>
      <span className="flex shrink-0 flex-col items-end gap-1 sm:flex-row sm:items-center sm:gap-3">
        <span className="flex items-center gap-2 text-xs sm:text-sm">
          <Coins value={points} className="font-bold text-text" />
          <span className="tabular-nums text-muted">+{points * XP_PER_POINT} XP</span>
        </span>
        {onClaim && !done && <button type="button" onClick={onClaim} aria-label={`Claim ${formatReward(points)} for ${title}`} className={`${buttonClass} ${primaryButtonClass}`}>Claim</button>}
      </span>
    </li>
  );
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
