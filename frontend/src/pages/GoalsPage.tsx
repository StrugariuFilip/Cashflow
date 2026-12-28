import { useCallback, useEffect, useRef, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import CommunityAvatar from "../components/CommunityAvatar";
import { ExpandingList } from "../components/Motion";
import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import DatePicker from "../components/DatePicker";
import ThemedSelect from "../components/ThemedSelect";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { awardRewardOnce, COMPLETED_GOAL_POINTS, FIRST_BUDGET_POINTS, FIRST_GOAL_POINTS, formatReward, getRewardTitleName, markRewardActionClaimed } from "../lib/rewards";
import {
  addGoalCompletedNotification,
  getDaysUntilDate,
  getGoalDeadlineReminderSettings,
  saveGoalDeadlineReminderSettings,
} from "../lib/notifications";
import type { CategoryBudget, SavingsContribution, SavingsGoal } from "../types/financial";

type DialogKind = "goal" | "budget" | "contribution" | null;
type PendingDelete = { kind: "goal" | "budget"; id: number; label: string } | null;
type SharedPlanMember = { user_id: number; first_name: string; last_name: string; avatar_data?: string | null; equipped_profile_frame_id?: string | null; equipped_title_id?: string | null; role: string; contributed_amount: string };
type SharedPlan = {
  id: number;
  name: string;
  description: string | null;
  group_type: "savings" | "spending";
  target_amount: string;
  category: string | null;
  total_contributed: string;
  current_period_spending: string;
  progress_percentage: number;
  members: SharedPlanMember[];
  former_members?: SharedPlanMember[];
  activities: { id: number; user_id: number; name: string; activity_type: "contribution" | "spending"; amount: string; description: string | null; created_at: string; avatar_data?: string | null; equipped_profile_frame_id?: string | null; equipped_title_id?: string | null }[];
};
type SharedPlanAction = { plan: SharedPlan; action: "delete" | "leave" } | null;

const budgetCategories = ["Home", "Food", "Transport", "Personal", "Leisure", "Other"];
const inputClass = "w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-text outline-none transition placeholder:text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/15";
const lineInputClass = "line-input w-full min-w-0 bg-transparent px-1 py-2 text-sm text-text placeholder:text-muted";
// Colors follow the account, so they stay the same when amounts change.
const otherContributorColors = [1, 3, 4, 6, 5];

async function apiRequest<T>(path: string, init?: RequestInit): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1${path}`, {
    ...init,
    headers: {
      Authorization: `Bearer ${getToken()}`,
      ...(init?.body instanceof FormData ? {} : { "Content-Type": "application/json" }),
      ...init?.headers,
    },
  });
  if (response.status === 204) return undefined as T;

  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error(typeof data.detail === "string" ? data.detail : "The request could not be completed.");
  }
  return data as T;
}

function formatAmount(value: string | number) {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(Number(value) || 0);
}

function formatWholeAmount(value: string | number) {
  return formatAmount(value).replace(/\.00$/, "");
}

function formatShortDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric" }).format(date);
}

function toggleId(ids: number[], id: number) {
  return ids.includes(id) ? ids.filter((value) => value !== id) : [...ids, id];
}

function getPlanContributors(plan: SharedPlan, myUserId: number | null, overLimit: boolean, complete: boolean) {
  const people = [...plan.members, ...(plan.former_members ?? [])];
  // People who added something pick first, so nobody at 0.00 uses up a color.
  const others = people
    .filter((person) => person.user_id !== myUserId)
    .sort((a, b) => Number(Number(b.contributed_amount) > 0) - Number(Number(a.contributed_amount) > 0) || a.user_id - b.user_id)
    .map((person) => person.user_id);
  return people
    .sort((a, b) => Number(a.role === "former") - Number(b.role === "former") || Number(b.contributed_amount) - Number(a.contributed_amount))
    .map((person, index) => ({
      ...person,
      name: person.user_id === myUserId ? "You" : `${person.first_name} ${person.last_name}`,
      color: person.role === "former" && !complete ? "var(--former-gray)" : overLimit
        ? `color-mix(in srgb, var(--color-expense) ${[100, 70, 50, 35][index % 4]}%, var(--color-surface))`
        : `color-mix(in srgb, var(--color-chart-${person.user_id === myUserId ? 2 : otherContributorColors[others.indexOf(person.user_id) % 5]}), black var(--contributor-shade, 0%))`,
    }));
}

function formatDate(value: string) {
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${value}T12:00:00`));
}

function formatDaysRemaining(days: number) {
  if (days < 0) return `Overdue by ${Math.abs(days)} ${Math.abs(days) === 1 ? "day" : "days"}`;
  if (days === 0) return "Due today";
  return `${days} ${days === 1 ? "day" : "days"} left`;
}

export default function GoalsPage() {
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [budgets, setBudgets] = useState<CategoryBudget[]>([]);
  const [sharedPlans, setSharedPlans] = useState<SharedPlan[]>([]);
  const [sharedPlansFailed, setSharedPlansFailed] = useState(false);
  const [activityOpen, setActivityOpen] = useState(false);
  const [openMemberIds, setOpenMemberIds] = useState<number[]>([]);
  const [openHistoryIds, setOpenHistoryIds] = useState<number[]>([]);
  const [sharedContributionAmounts, setSharedContributionAmounts] = useState<Record<number, string>>({});
  const [sharedContributionNotes, setSharedContributionNotes] = useState<Record<number, string>>({});
  const [savingSharedPlanId, setSavingSharedPlanId] = useState<number | null>(null);
  const [sharedPlanAction, setSharedPlanAction] = useState<SharedPlanAction>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [dialog, setDialog] = useState<DialogKind>(null);
  const [editingGoal, setEditingGoal] = useState<SavingsGoal | null>(null);
  const [editingBudget, setEditingBudget] = useState<CategoryBudget | null>(null);
  const [activeGoal, setActiveGoal] = useState<SavingsGoal | null>(null);
  const [pendingDelete, setPendingDelete] = useState<PendingDelete>(null);
  const [goalTitle, setGoalTitle] = useState("");
  const [goalTarget, setGoalTarget] = useState("");
  const [goalDate, setGoalDate] = useState("");
  const [budgetCategory, setBudgetCategory] = useState(budgetCategories[0]);
  const [budgetLimit, setBudgetLimit] = useState("");
  const [contribution, setContribution] = useState("");
  const [contributionDescription, setContributionDescription] = useState("");
  const [saving, setSaving] = useState(false);
  const [goalReminderSettings, setGoalReminderSettings] = useState<Record<string, boolean>>(getGoalDeadlineReminderSettings);
  const [clock, setClock] = useState(() => new Date());

  useEffect(() => {
    const interval = window.setInterval(() => setClock(new Date()), 60_000);
    return () => window.clearInterval(interval);
  }, []);

  const latestLoad = useRef(0);
  const loadData = useCallback(async () => {
    const load = ++latestLoad.current;
    const [goalData, budgetData, sharedPlanData] = await Promise.all([
      apiRequest<SavingsGoal[]>("/goals"),
      apiRequest<CategoryBudget[]>("/budgets"),
      apiRequest<Omit<SharedPlan, "activities">[]>("/social/groups").then(async (plans) => Promise.all(plans.map((plan) => apiRequest<SharedPlan>(`/social/groups/${plan.id}`)))).catch(() => null),
    ]);
    // A slow refresh must not replace newer data.
    if (load !== latestLoad.current) return;
    setGoals(goalData);
    setBudgets(budgetData);
    if (sharedPlanData) setSharedPlans(sharedPlanData);
    setSharedPlansFailed(!sharedPlanData);
    if (goalData.length > 0) markRewardActionClaimed("first-goal-created");
    if (budgetData.some((budget) => !budget.is_shared)) markRewardActionClaimed("first-budget-created");
  }, []);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setLoadError("");
    loadData()
      .catch((error: unknown) => {
        if (active) setLoadError(error instanceof Error ? error.message : "Could not load goals and budgets.");
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, [loadData, reloadKey]);

  useEffect(() => {
    if (loading) return;
    // A failed background refresh keeps the last loaded data.
    const refresh = () => { if (document.visibilityState === "visible") void loadData().catch(() => undefined); };
    window.addEventListener("cashflow:social-updated", refresh);
    window.addEventListener("focus", refresh);
    document.addEventListener("visibilitychange", refresh);
    const interval = window.setInterval(refresh, 25_000);
    return () => {
      window.removeEventListener("cashflow:social-updated", refresh);
      window.removeEventListener("focus", refresh);
      document.removeEventListener("visibilitychange", refresh);
      window.clearInterval(interval);
    };
  }, [loadData, loading]);

  function openNewGoal() {
    setEditingGoal(null);
    setGoalTitle("");
    setGoalTarget("");
    setGoalDate("");
    setDialog("goal");
  }

  function openEditGoal(goal: SavingsGoal) {
    setEditingGoal(goal);
    setGoalTitle(goal.title);
    setGoalTarget(goal.target_amount);
    setGoalDate(goal.target_date ?? "");
    setDialog("goal");
  }

  function openNewBudget() {
    setEditingBudget(null);
    setBudgetCategory(budgetCategories.find((category) => !budgets.some((budget) => !budget.is_shared && budget.category === category)) ?? budgetCategories[0]);
    setBudgetLimit("");
    setDialog("budget");
  }

  function openEditBudget(budget: CategoryBudget) {
    setEditingBudget(budget);
    setBudgetCategory(budget.category);
    setBudgetLimit(budget.monthly_limit);
    setDialog("budget");
  }

  async function submitGoal(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      const payload = { title: goalTitle.trim(), target_amount: goalTarget, target_date: goalDate || null };
      const savedGoal = await apiRequest<SavingsGoal>(editingGoal ? `/goals/${editingGoal.id}` : "/goals", {
        method: editingGoal ? "PATCH" : "POST",
        body: JSON.stringify(payload),
      });
      const newlyCompleted = editingGoal !== null
        && editingGoal.progress_percentage < 100
        && savedGoal.progress_percentage >= 100;
      if (newlyCompleted) {
        addGoalCompletedNotification(savedGoal.id, savedGoal.title);
        const rewardEarned = awardRewardOnce(`goal-completed:${savedGoal.id}`, COMPLETED_GOAL_POINTS);
        toast.success("Savings goal completed", {
          description: rewardEarned
            ? `${savedGoal.title} reached its target · ${formatReward(COMPLETED_GOAL_POINTS)}.`
            : `${savedGoal.title} reached its target.`,
        });
      } else {
        const firstGoalReward = !editingGoal && goals.length === 0
          && awardRewardOnce("first-goal-created", FIRST_GOAL_POINTS);
        toast.success(editingGoal ? "Savings goal updated." : "Savings goal created.", firstGoalReward
          ? { description: `First savings goal bonus · ${formatReward(FIRST_GOAL_POINTS)}.` }
          : undefined);
      }
      setDialog(null);
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the savings goal.");
    } finally {
      setSaving(false);
    }
  }

  async function submitBudget(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setSaving(true);
    try {
      await apiRequest<CategoryBudget>(editingBudget ? `/budgets/${editingBudget.id}` : "/budgets", {
        method: editingBudget ? "PUT" : "POST",
        body: JSON.stringify(editingBudget
          ? { monthly_limit: budgetLimit }
          : { category: budgetCategory, monthly_limit: budgetLimit }),
      });
      const firstBudgetReward = !editingBudget && !budgets.some((budget) => !budget.is_shared)
        && awardRewardOnce("first-budget-created", FIRST_BUDGET_POINTS);
      toast.success(editingBudget ? "Monthly limit updated." : "Monthly limit created.", firstBudgetReward
        ? { description: `First monthly limit bonus · ${formatReward(FIRST_BUDGET_POINTS)}.` }
        : undefined);
      setDialog(null);
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not save the monthly limit.");
    } finally {
      setSaving(false);
    }
  }

  async function submitContribution(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!activeGoal) return;
    const rawAmount = contribution.trim();
    if (!rawAmount) { toast.error("Enter the amount you saved."); return; }
    if (!Number.isFinite(Number(rawAmount)) || Number(rawAmount) <= 0) { toast.error("Enter an amount greater than zero."); return; }
    setSaving(true);
    try {
      const savedGoal = await apiRequest<SavingsGoal>(`/goals/${activeGoal.id}/contributions`, {
        method: "POST",
        body: JSON.stringify({ amount: contribution, description: contributionDescription.trim() || null }),
      });
      const newlyCompleted = activeGoal.progress_percentage < 100
        && savedGoal.progress_percentage >= 100;
      if (newlyCompleted) {
        addGoalCompletedNotification(savedGoal.id, savedGoal.title);
        const rewardEarned = awardRewardOnce(`goal-completed:${savedGoal.id}`, COMPLETED_GOAL_POINTS);
        toast.success("Savings goal completed", {
          description: rewardEarned
            ? `${savedGoal.title} reached its target · ${formatReward(COMPLETED_GOAL_POINTS)}.`
            : `${savedGoal.title} reached its target.`,
        });
      }
      else toast.success("Savings progress updated.");
      setDialog(null);
      setActiveGoal(null);
      setContribution("");
      setContributionDescription("");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not record the contribution.");
    } finally {
      setSaving(false);
    }
  }

  async function addSharedContribution(event: FormEvent<HTMLFormElement>, plan: SharedPlan) {
    event.preventDefault();
    const rawAmount = (sharedContributionAmounts[plan.id] ?? "").trim();
    if (!rawAmount) { toast.error("Enter an amount first."); return; }
    const numericAmount = Number(rawAmount);
    if (!Number.isFinite(numericAmount) || numericAmount <= 0) { toast.error("Enter an amount greater than zero."); return; }
    const note = (sharedContributionNotes[plan.id] ?? "").trim();
    setSavingSharedPlanId(plan.id);
    try {
      await apiRequest(`/social/groups/${plan.id}/activities`, {
        method: "POST",
        body: JSON.stringify({ amount: rawAmount, description: note || null }),
      });
      setSharedContributionAmounts((current) => ({ ...current, [plan.id]: "" }));
      setSharedContributionNotes((current) => ({ ...current, [plan.id]: "" }));
      toast.success("Shared savings added.", { description: `+${formatAmount(rawAmount)} added to “${plan.name}”.` });
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not add to this shared goal.");
    } finally {
      setSavingSharedPlanId(null);
    }
  }

  async function confirmDelete() {
    if (!pendingDelete) return;
    setSaving(true);
    try {
      await apiRequest<void>(pendingDelete.kind === "goal" ? `/goals/${pendingDelete.id}` : `/budgets/${pendingDelete.id}`, { method: "DELETE" });
      toast.success(pendingDelete.kind === "goal" ? "Savings goal deleted." : "Monthly limit deleted.");
      setPendingDelete(null);
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not delete this item.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmSharedPlanAction() {
    if (!sharedPlanAction) return;
    const { plan, action } = sharedPlanAction;
    setSaving(true);
    try {
      await apiRequest<void>(`/social/groups/${plan.id}${action === "leave" ? "/leave" : ""}`, { method: "DELETE" });
      setSharedPlanAction(null);
      toast.success(action === "delete" ? "Group deleted." : "You left the group.");
      await loadData();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : action === "delete" ? "Could not delete the group." : "Could not leave the group.");
    } finally {
      setSaving(false);
    }
  }

  function getCurrentUserId() {
    try {
      const payloadPart = getToken().split(".")[1];
      if (!payloadPart) return null;
      const base64 = payloadPart.replace(/-/g, "+").replace(/_/g, "/").padEnd(Math.ceil(payloadPart.length / 4) * 4, "=");
      const payload = JSON.parse(atob(base64)) as { sub?: unknown };
      return typeof payload.sub === "string" && /^\d+$/.test(payload.sub) ? Number(payload.sub) : null;
    } catch {
      return null;
    }
  }

  const savingsActivity = goals.flatMap((goal) => goal.contributions.map((item) => ({ ...item, goalTitle: goal.title })))
    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime());
  // Group limits already show on their shared plan card.
  const personalBudgets = budgets.filter((budget) => !budget.is_shared);
  const monthLabel = budgets[0]?.month
    ? new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(`${budgets[0].month}-01T12:00:00`))
    : new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date());
  const myUserId = getCurrentUserId();

  return (
    <PageLayout
      title="Goals & Budgets"
      actions={<>
        <button type="button" onClick={openNewBudget} className="flex-1 cursor-pointer whitespace-nowrap rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent sm:flex-none sm:px-4">Set a limit</button>
        <button type="button" onClick={openNewGoal} className="flex-1 cursor-pointer whitespace-nowrap rounded-xl bg-accent px-3 py-[11px] text-sm font-semibold text-white transition hover:opacity-85 sm:flex-none sm:px-4">New savings goal</button>
      </>}
    >
      {loading && <PageState kind="loading" title="Loading your plan" message="Gathering your goals and this month’s spending…" />}
      {!loading && loadError && <PageState kind="error" title="Your plan could not be loaded" message={loadError} actionLabel="Try again" onAction={() => setReloadKey((value) => value + 1)} />}

      {!loading && !loadError && (
        <div className="space-y-10">
          <div className="grid items-start gap-x-5 gap-y-10 lg:grid-cols-2">
            <section className="min-w-0">
              <h2 className="mb-4 text-xl font-bold text-text">Savings goals</h2>

              {goals.length === 0 ? (
                <PageState kind="empty" title="Start with one goal" message="A small target makes it easier to see your progress. Create a goal for a trip, a purchase, or your emergency fund." compact />
              ) : (
                <div className="grid gap-4">
                  {goals.map((goal) => {
                    const complete = goal.progress_percentage >= 100;
                    const progress = Math.min(goal.progress_percentage, 100);
                    const daysRemaining = goal.target_date ? getDaysUntilDate(goal.target_date, clock) : null;
                    const remindersEnabled = goalReminderSettings[String(goal.id)] !== false;
                    return (
                      <article key={goal.id} className={`group relative overflow-hidden rounded-[24px] border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-xl sm:p-6 ${complete ? "border-accent/55 bg-surface" : "border-border/70 bg-surface hover:border-accent/35 hover:shadow-black/10"}`}>
                        <div className="relative">
                          <div className="flex items-start justify-between gap-3">
                            <div className="flex min-w-0 items-center gap-3">
                              <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-accent/20 bg-accent/10 text-accent" aria-hidden="true"><GoalIcon /></span>
                              <div className="min-w-0">
                                <h3 className="truncate text-base font-bold text-text">{goal.title}</h3>
                                <p className="mt-1 text-xs text-muted">{goal.target_date ? `Target date · ${formatDate(goal.target_date)}` : "No target date"}</p>
                              </div>
                            </div>
                            <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-xs font-semibold ${complete ? "accent-mark border-accent/35 bg-accent/15 text-accent" : "border-border bg-background/70 text-muted"}`}>{complete && <GoalCompletedIcon />} {complete ? "Completed" : "In progress"}</span>
                          </div>

                          <div className="mt-6 flex items-end justify-between gap-3">
                            <p className="text-2xl font-bold tabular-nums text-cashflow-income">{formatAmount(goal.current_amount)} <span className="text-sm font-medium text-muted">/ {formatAmount(goal.target_amount)}</span></p>
                            <p className="accent-mark text-sm font-bold tabular-nums text-accent">{Math.floor(goal.progress_percentage)}%</p>
                          </div>
                          <ProgressTrack percentage={progress} label={`${goal.title} savings progress`} color="accent" />
                          {complete && <p className="accent-mark mt-3 inline-flex items-center gap-2 rounded-xl border border-accent/20 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent"><GoalCompletedIcon /> Goal reached</p>}
                          {!complete && (
                            <div className="mt-4 flex items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background/55 px-3.5 py-3">
                              <div className="flex min-w-0 items-center gap-2.5">
                                <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 7 ? "bg-primary/12 text-primary" : "bg-accent/10 text-accent"}`} aria-hidden="true"><CalendarClockIcon /></span>
                                <div className="min-w-0">
                                  <p className="text-xs font-semibold text-text">{daysRemaining === null ? "Add a target date for a countdown" : formatDaysRemaining(daysRemaining)}</p>
                                  <p className="mt-0.5 text-xs text-muted">Reminders at 1 month, 1 week, and 3 days</p>
                                </div>
                              </div>
                              <button
                                type="button"
                                role="switch"
                                aria-checked={remindersEnabled}
                                aria-label={`${remindersEnabled ? "Turn off" : "Turn on"} deadline reminders for ${goal.title}`}
                                onClick={() => {
                                  const next = { ...goalReminderSettings, [String(goal.id)]: !remindersEnabled };
                                  setGoalReminderSettings(next);
                                  saveGoalDeadlineReminderSettings(next);
                                }}
                                className={`reminder-switch relative h-7 w-12 shrink-0 cursor-pointer rounded-full border p-1 transition-colors ${remindersEnabled ? "border-accent bg-accent" : "border-border bg-surface"}`}
                              >
                                <span className={`block size-[18px] rounded-full bg-white shadow transition-transform ${remindersEnabled ? "translate-x-5" : "translate-x-0"}`} />
                              </button>
                            </div>
                          )}
                          <div className="mt-5 flex flex-wrap justify-between gap-2">
                            {complete ? <span className="rounded-xl border border-chart-3/25 bg-chart-3/10 px-3.5 py-2.5 text-sm font-semibold text-chart-3">Target achieved</span> : <button type="button" onClick={() => { setActiveGoal(goal); setContribution(""); setContributionDescription(""); setDialog("contribution"); }} className="cursor-pointer rounded-xl bg-accent/10 px-3.5 py-2.5 text-sm font-semibold text-accent transition duration-200 hover:-translate-y-0.5 hover:bg-accent/20 hover:shadow-md hover:shadow-accent/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent">Add savings</button>}
                            <div className="flex gap-2">
                              <button type="button" onClick={() => openEditGoal(goal)} className="cursor-pointer rounded-xl border border-border px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:border-accent/40 hover:text-accent">Edit</button>
                              <button type="button" onClick={() => setPendingDelete({ kind: "goal", id: goal.id, label: goal.title })} className="cursor-pointer rounded-xl border border-danger/25 px-3.5 py-2.5 text-sm font-semibold text-danger/80 transition hover:bg-danger/10 hover:text-danger">Delete</button>
                            </div>
                          </div>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>

            <section className="min-w-0">
              <h2 className="mb-4 text-xl font-bold text-text">Monthly limits</h2>

              {personalBudgets.length === 0 ? (
                <PageState kind="empty" title="No spending limits yet" message="Set a monthly limit for a category. CashFlow will compare it with your expense transactions." compact />
              ) : (
                <div className="grid gap-4">
                  {personalBudgets.map((budget) => {
                    const percent = Math.max(budget.progress_percentage, 0);
                    const barWidth = Math.min(percent, 100);
                    const over = Number(budget.remaining_amount) < 0;
                    const close = percent >= 80;
                    const tone = over ? "text-cashflow-expense" : close ? "text-primary" : "accent-mark text-accent";
                    return (
                      <article key={budget.id} className="group/budget rounded-[22px] border border-border/70 bg-surface p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-lg sm:p-6">
                        <div className="flex items-start justify-between gap-3">
                          <div>
                            <p className="text-xs text-muted">{monthLabel}</p>
                            <h3 className="mt-1 text-lg font-bold text-text">{budget.category}</h3>
                          </div>
                          <span className={`rounded-full border px-2.5 py-1 text-xs font-bold ${over ? "border-current/25 bg-current/5 text-cashflow-expense" : close ? "border-primary/20 bg-primary/10 text-primary" : "accent-mark border-accent/20 bg-accent/10 text-accent"}`}>
                            {over ? "Over limit" : close ? "Near limit" : "On track"}
                          </span>
                        </div>
                        <div className="mt-5 flex items-baseline justify-between gap-2">
                          <p className="text-xl font-bold tabular-nums text-text">{formatAmount(budget.spent_amount)} <span className="text-xs font-medium text-muted">spent</span></p>
                          <p className="text-xs text-muted">of {formatAmount(budget.monthly_limit)}</p>
                        </div>
                        <ProgressTrack percentage={barWidth} label={`${budget.category} monthly limit`} color={over ? "over" : close ? "primary" : "accent"} />
                        <div className="mt-2 flex items-center justify-between text-xs">
                          <span className={tone}>{Math.floor(percent)}% used</span>
                          <span className={over ? "text-cashflow-expense" : "text-muted"}>
                            {formatAmount(Math.abs(Number(budget.remaining_amount)))} {over ? "over" : "left"}
                          </span>
                        </div>
                        <div className="mt-4 flex justify-end gap-2 border-t border-border/60 pt-3">
                          <button type="button" onClick={() => openEditBudget(budget)} className="cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold text-muted transition hover:bg-background hover:text-text">Edit limit</button>
                          <button type="button" onClick={() => setPendingDelete({ kind: "budget", id: budget.id, label: `${budget.category} monthly limit` })} className="cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold text-danger/80 transition hover:bg-danger/10 hover:text-danger">Remove</button>
                        </div>
                      </article>
                    );
                  })}
                </div>
              )}
            </section>
          </div>

          <section className="border-t border-border/70 pt-8">
            <h2 className="mb-4 text-xl font-bold text-text">Savings activity</h2>
            {savingsActivity.length > 0 ? <>
              <div className="overflow-hidden rounded-[22px] border border-border/70 bg-surface">
                <ExpandingList open={activityOpen} className="divide-y divide-border/60">
                  {savingsActivity.map((item) => <SavingsActivityRow key={item.id} item={item} goalTitle={item.goalTitle} />)}
                </ExpandingList>
              </div>
              {savingsActivity.length > 3 && <ShowAllButton open={activityOpen} label="savings activity" onClick={() => setActivityOpen(!activityOpen)} />}
            </> : (
              <div className="rounded-[22px] border border-dashed border-border bg-surface/60 px-5 py-8 text-center">
                <p className="text-sm font-semibold text-text">No savings contributions yet</p>
                <p className="mt-1 text-sm text-muted">Use “Add savings” on a goal to record your first step.</p>
              </div>
            )}
          </section>

          <section className="border-t border-border/70 pt-8">
            <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
              <h2 className="text-xl font-bold text-text">Friends’ shared plans</h2>
              <a href="/friends" className="rounded-xl border border-border px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:border-accent/40 hover:text-accent">Manage groups</a>
            </div>
            {sharedPlans.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-border bg-surface/60 px-5 py-6 text-sm text-muted">{sharedPlansFailed ? "Shared plans could not be loaded. Refresh the page to try again." : "Shared plans you create or join will also appear here."}</div>
            ) : (
              <div className="grid items-start gap-4 lg:grid-cols-2">
                {sharedPlans.map((plan) => {
                  const isSavings = plan.group_type === "savings";
                  const current = isSavings ? plan.total_contributed : plan.current_period_spending;
                  const difference = Math.abs(Number(plan.target_amount) - Number(current));
                  const overLimit = !isSavings && Number(current) > Number(plan.target_amount);
                  const complete = isSavings && Number(current) >= Number(plan.target_amount);
                  const creator = plan.members.find((member) => member.role === "owner");
                  const isOwner = creator !== undefined && creator.user_id === myUserId;
                  const createdBy = `reated by ${isOwner ? "you" : creator ? `${creator.first_name} ${creator.last_name}` : "a group member"}`;
                  const about = [plan.description, plan.category && `${plan.category} limit`].filter(Boolean).join(" · ");
                  const contributors = getPlanContributors(plan, myUserId, overLimit, complete);
                  const membersOpen = openMemberIds.includes(plan.id);
                  const historyOpen = openHistoryIds.includes(plan.id);
                  return <article key={plan.id} className="shared-plan flex min-w-0 flex-col rounded-[22px] border border-border/70 bg-surface p-5 shadow-sm sm:p-6">
                    <div className="flex items-start justify-between gap-3">
                      <h3 className="page-title min-w-0 truncate text-2xl text-text">{plan.name}</h3>
                      <span className={`mt-1.5 shrink-0 text-xs font-semibold tabular-nums ${complete ? "text-cashflow-income" : overLimit ? "text-cashflow-expense" : "text-muted"}`}>{complete ? "Goal reached" : overLimit ? "Over limit" : `${Math.floor(plan.progress_percentage)}%`}</span>
                    </div>
                    <p className="truncate text-xs text-muted">{about ? `${about} · c${createdBy}` : `C${createdBy}`}</p>

                    <p className="mt-4 text-4xl font-bold tracking-tight tabular-nums text-text">{formatWholeAmount(current)} <span className="text-xs font-medium tracking-normal text-muted">of {formatAmount(plan.target_amount)}</span></p>
                    <ContributionBar label={`${plan.name} shared progress, ${Math.floor(plan.progress_percentage)}%`} total={Math.max(Number(plan.target_amount), Number(current))} people={contributors} />
                    {!complete && <p className={`text-xs tabular-nums ${overLimit ? "text-cashflow-expense" : "text-muted"}`}>{formatAmount(difference)} {isSavings ? "to go" : overLimit ? "over this month" : "left this month"}</p>}

                    <ExpandingList open={membersOpen} className="mt-4">
                      {contributors.map((person) => {
                        const added = Number(person.contributed_amount) > 0;
                        const former = person.role === "former";
                        const title = former ? null : getRewardTitleName(person.equipped_title_id);
                        return (
                          <li key={person.user_id} className={`flex min-h-15 items-center gap-4 pl-2 ${former ? "former-member" : ""}`}>
                            <CommunityAvatar name={`${person.first_name} ${person.last_name}`} image={person.avatar_data} frameId={person.equipped_profile_frame_id} />
                            <span className="min-w-0 flex-1">
                              {former ? (
                                <span className="flex flex-wrap items-center gap-x-2 gap-y-1">
                                  <span className="max-w-full truncate text-sm font-semibold">{person.name}</span>
                                  <span className="shrink-0 rounded-full border border-current px-2 py-px text-xs">left the group</span>
                                </span>
                              ) : <span className="block truncate text-sm font-semibold text-text">{person.name}</span>}
                              {title && <span className="block truncate text-xs text-muted">{title}</span>}
                            </span>
                            <span className={`flex shrink-0 items-center gap-2 text-sm font-bold tabular-nums ${former ? "" : added && !isSavings ? "text-cashflow-expense" : "text-text"}`}>
                              {added && <span className="size-2 rounded-full" style={{ background: former ? "var(--former-gray)" : person.color }} aria-hidden="true" />}
                              {formatAmount(person.contributed_amount)}
                            </span>
                          </li>
                        );
                      })}
                    </ExpandingList>
                    {contributors.length > 3 && <ShowAllButton open={membersOpen} label={`members of ${plan.name}`} onClick={() => setOpenMemberIds((ids) => toggleId(ids, plan.id))} />}

                    <h4 className="page-title mt-5 text-sm text-text">History</h4>
                    {plan.activities.length === 0 ? (
                      <p className="mt-2 text-xs text-muted">{isSavings ? "No contributions yet." : "No expenses recorded this month."}</p>
                    ) : <>
                      <ExpandingList open={historyOpen} className="mt-1 divide-y divide-border/60">
                        {plan.activities.map((activity) => (
                          <li key={`${activity.activity_type}-${activity.user_id}-${activity.id}`} className="flex items-baseline gap-4 py-2.5 text-xs">
                            <span className="w-12 shrink-0 tabular-nums text-muted">{formatShortDate(activity.created_at.slice(0, 10))}</span>
                            <span className="min-w-0 flex-1 truncate text-muted"><span className={`font-semibold ${plan.former_members?.some((person) => person.user_id === activity.user_id) ? "text-(--former-gray)" : "text-text"}`}>{activity.user_id === myUserId ? "You" : activity.name}</span>{activity.description && ` · ${activity.description}`}</span>
                            <span className={`shrink-0 font-semibold tabular-nums ${isSavings ? "text-cashflow-income" : "text-cashflow-expense"}`}>{isSavings ? "+" : "−"}{formatAmount(activity.amount)}</span>
                          </li>
                        ))}
                      </ExpandingList>
                      {plan.activities.length > 3 && <ShowAllButton open={historyOpen} label={`history for ${plan.name}`} onClick={() => setOpenHistoryIds((ids) => toggleId(ids, plan.id))} />}
                    </>}

                    <div className="mt-4">
                      {isSavings && !complete && <form noValidate onSubmit={(event) => void addSharedContribution(event, plan)} className="grid grid-cols-[2fr_3fr] items-end gap-3 sm:grid-cols-[2fr_3fr_auto]">
                        <input type="number" inputMode="decimal" min="0.01" step="0.01" value={sharedContributionAmounts[plan.id] ?? ""} onChange={(event) => setSharedContributionAmounts((current) => ({ ...current, [plan.id]: event.target.value }))} placeholder="Amount" aria-label={`Add to ${plan.name}`} className={lineInputClass} />
                        <input value={sharedContributionNotes[plan.id] ?? ""} onChange={(event) => setSharedContributionNotes((current) => ({ ...current, [plan.id]: event.target.value }))} placeholder="Note (optional)" aria-label={`Savings note for ${plan.name}`} className={lineInputClass} />
                        <button type="submit" disabled={savingSharedPlanId === plan.id} className="col-span-2 cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:opacity-85 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 sm:col-span-1">{savingSharedPlanId === plan.id ? "Adding…" : "Add savings"}</button>
                      </form>}
                      <div className="mt-3 text-right">
                        <button type="button" onClick={() => setSharedPlanAction({ plan, action: isOwner ? "delete" : "leave" })} aria-label={`${isOwner ? "Delete" : "Leave"} group ${plan.name}`} className="inline-flex min-h-11 cursor-pointer items-center gap-1.5 rounded-xl border border-current/50 bg-current/5 px-3 text-xs font-semibold text-cashflow-expense transition hover:bg-current/10 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-current">{isOwner ? <TrashIcon /> : <LeaveIcon />}{isOwner ? "Delete group" : "Leave group"}</button>
                      </div>
                    </div>
                  </article>;
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {dialog === "goal" && (
        <Modal title={editingGoal ? "Edit savings goal" : "Create savings goal"} description="Choose a target that feels achievable." onClose={() => setDialog(null)}>
          <form onSubmit={submitGoal} className="space-y-4">
            <label className="block text-sm font-medium text-text">Goal name
              <input autoFocus required maxLength={80} value={goalTitle} onChange={(event) => setGoalTitle(event.target.value)} placeholder="e.g. Emergency fund" className={`${inputClass} mt-2`} />
            </label>
            <div className="grid gap-4 sm:grid-cols-2">
              <label className="block text-sm font-medium text-text">Target amount
                <input required type="number" min="0.01" max="9999999999.99" step="0.01" value={goalTarget} onChange={(event) => setGoalTarget(event.target.value)} placeholder="2500.00" className={`${inputClass} mt-2`} />
              </label>
              <label className="block text-sm font-medium text-text">Target date <span className="font-normal text-muted">· optional</span>
                <div className="mt-2"><DatePicker id="goal-target-date" value={goalDate} onChange={setGoalDate} /></div>
              </label>
            </div>
            <ModalActions onCancel={() => setDialog(null)} saving={saving} submitLabel={editingGoal ? "Save changes" : "Create goal"} />
          </form>
        </Modal>
      )}

      {dialog === "budget" && (
        <Modal title={editingBudget ? "Edit monthly limit" : "Set a monthly limit"} description="Your progress is calculated from this month’s expense transactions." onClose={() => setDialog(null)}>
          <form onSubmit={submitBudget} className="space-y-4">
            <label className="block text-sm font-medium text-text">Expense category
              <div className="mt-2"><ThemedSelect id="budget-category" ariaLabel="Choose an expense category for the limit" value={budgetCategory} placeholder="Choose a category" disabled={Boolean(editingBudget)} options={budgetCategories.map((category) => ({ value: category, label: `${category}${!editingBudget && budgets.some((budget) => !budget.is_shared && budget.category === category) ? " · limit already set" : ""}` }))} onChange={setBudgetCategory} /></div>
            </label>
            <label className="block text-sm font-medium text-text">Monthly limit
              <input required type="number" min="0.01" max="9999999999.99" step="0.01" value={budgetLimit} onChange={(event) => setBudgetLimit(event.target.value)} placeholder="400.00" className={`${inputClass} mt-2`} />
            </label>
            {!editingBudget && budgets.some((budget) => !budget.is_shared && budget.category === budgetCategory) && <p className="text-xs text-primary">A personal limit already exists for this category. Select another category or edit the existing limit.</p>}
            <ModalActions onCancel={() => setDialog(null)} saving={saving} submitLabel={editingBudget ? "Save limit" : "Set limit"} disabled={!editingBudget && budgets.some((budget) => !budget.is_shared && budget.category === budgetCategory)} />
          </form>
        </Modal>
      )}

      {dialog === "contribution" && activeGoal && (
        <Modal title="Add to your savings" description={`Record money you have set aside for “${activeGoal.title}”. This only updates goal progress; it does not create a transaction.`} onClose={() => { setDialog(null); setActiveGoal(null); }}>
          <form noValidate onSubmit={submitContribution} className="space-y-4">
            <label className="block text-sm font-medium text-text">Amount saved
              <input autoFocus required type="number" min="0.01" max="9999999999.99" step="0.01" value={contribution} onChange={(event) => setContribution(event.target.value)} placeholder="100.00" className={`${inputClass} mt-2`} />
            </label>
            <label className="block text-sm font-medium text-text">Description <span className="font-normal text-muted">· optional</span>
              <textarea maxLength={240} rows={3} value={contributionDescription} onChange={(event) => setContributionDescription(event.target.value)} placeholder="e.g. Set aside part of my monthly salary" className={`${inputClass} themed-scrollbar mt-2 resize-y`} />
              <span className="mt-1 block text-right text-xs text-muted">{contributionDescription.length}/240</span>
            </label>
            <ModalActions onCancel={() => { setDialog(null); setActiveGoal(null); }} saving={saving} submitLabel="Add savings" />
          </form>
        </Modal>
      )}

      {pendingDelete && (
        <Modal title={`Remove ${pendingDelete.kind === "goal" ? "savings goal" : "monthly limit"}?`} description={`“${pendingDelete.label}” will be removed from your plan.`} onClose={() => setPendingDelete(null)}>
          <div className="flex justify-end gap-2">
            <button type="button" onClick={() => setPendingDelete(null)} disabled={saving} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:text-text">Cancel</button>
            <button type="button" onClick={confirmDelete} disabled={saving} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-background transition hover:brightness-110 disabled:opacity-60">{saving ? "Removing…" : "Remove"}</button>
          </div>
        </Modal>
      )}
      {sharedPlanAction && <Modal title={sharedPlanAction.action === "delete" ? "Delete this group?" : "Leave this group?"} description={sharedPlanAction.action === "delete" ? `“${sharedPlanAction.plan.name}” and its shared history will be removed for every member.` : `You will leave “${sharedPlanAction.plan.name}” and lose access to its shared history.`} onClose={() => { if (!saving) setSharedPlanAction(null); }}>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={() => setSharedPlanAction(null)} disabled={saving} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:border-accent/40 hover:text-text disabled:cursor-not-allowed disabled:opacity-60">Cancel</button>
          <button type="button" onClick={() => void confirmSharedPlanAction()} disabled={saving} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60">{saving ? "Please wait…" : sharedPlanAction.action === "delete" ? "Yes, delete group" : "Yes, leave group"}</button>
        </div>
      </Modal>}
    </PageLayout>
  );
}

function Modal({ title, description, onClose, children }: { title: string; description: string; onClose: () => void; children: ReactNode }) {
  return (
    <div role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }} className="fixed inset-0 z-[200] flex items-center justify-center overflow-y-auto bg-black/70 p-3 backdrop-blur-sm sm:p-6">
      <section role="dialog" aria-modal="true" aria-labelledby="goal-modal-title" className="my-auto w-full max-w-xl rounded-[26px] border border-border bg-surface p-5 shadow-2xl sm:p-7">
        <div className="mb-5 flex items-start justify-between gap-4">
          <div><h2 id="goal-modal-title" className="text-xl font-bold text-text">{title}</h2><p className="mt-1.5 text-sm leading-6 text-muted">{description}</p></div>
          <button type="button" onClick={onClose} aria-label="Close dialog" className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-muted transition hover:border-accent/40 hover:text-accent">×</button>
        </div>
        {children}
      </section>
    </div>
  );
}

function ModalActions({ onCancel, saving, submitLabel, disabled = false }: { onCancel: () => void; saving: boolean; submitLabel: string; disabled?: boolean }) {
  return (
    <div className="flex justify-end gap-2 border-t border-border/60 pt-4">
      <button type="button" onClick={onCancel} disabled={saving} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:bg-background hover:text-text disabled:opacity-60">Cancel</button>
      <button type="submit" disabled={saving || disabled} className="cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">{saving ? "Saving…" : submitLabel}</button>
    </div>
  );
}

function GoalIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-5"><circle cx="12" cy="12" r="8.5"/><path d="M12 7v5l3.5 2"/><path d="m16.8 4.8 1.6-1.4"/></svg>;
}

function CalendarClockIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-4"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h8"/><circle cx="15.5" cy="15" r="3"/><path d="M15.5 13.5V15l1 0.7"/></svg>;
}

function GoalCompletedIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-3.5"><path d="m5 12 4.2 4.2L19 6.5"/><path d="M12 2.8v2M21.2 12h-2M4.8 12h-2"/></svg>;
}

function TrashIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3.5"><path d="M4 6h12M8 6V4h4v2m2 0-.7 10H6.7L6 6m2.5 3v4m3-4v4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function LeaveIcon() {
  return <svg viewBox="0 0 20 20" fill="none" aria-hidden="true" className="size-3.5"><path d="M8 4H4v12h4m3-3 3-3-3-3m3 3H7" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function ShowAllButton({ open, label, onClick }: { open: boolean; label: string; onClick: () => void }) {
  const text = open ? "Show less" : "Show all";
  return <button type="button" aria-expanded={open} aria-label={`${text} ${label}`} onClick={onClick} className="mt-2 cursor-pointer self-start rounded-lg py-1.5 pr-2 text-xs font-semibold text-muted transition hover:text-text">{text}</button>;
}

function ContributionBar({ label, total, people }: { label: string; total: number; people: ReturnType<typeof getPlanContributors> }) {
  const [activeId, setActiveId] = useState<number | null>(null);
  const added = people.filter((person) => Number(person.contributed_amount) > 0);
  const share = (person: (typeof added)[number]) => Number(person.contributed_amount) / total * 100;
  const activeIndex = added.findIndex((person) => person.user_id === activeId);
  const active = added[activeIndex];
  const center = active ? added.slice(0, activeIndex).reduce((sum, person) => sum + share(person), 0) + share(active) / 2 : 0;
  return (
    <div role="group" aria-label={label} className="relative mt-1 h-7" onMouseLeave={() => setActiveId(null)} onKeyDown={(event) => { if (event.key === "Escape") setActiveId(null); }}>
      <span aria-hidden="true" className="absolute inset-x-0 top-2 h-3 rounded-full bg-background" />
      {/* Taller than the bar, so a thin segment is easy to tap. */}
      <div className="relative flex h-full gap-0.5">
        {added.map((person) => (
          <button key={person.user_id} type="button" aria-label={`${person.name}: ${formatAmount(person.contributed_amount)}`} onMouseEnter={() => setActiveId(person.user_id)} onFocus={() => setActiveId(person.user_id)} onClick={() => setActiveId(person.user_id)} onBlur={() => setActiveId(null)} className="contribution-segment min-w-2 py-2" style={{ width: `${share(person)}%` }}>
            <span className={`block h-full transition-[filter] duration-150 ${person === active ? "brightness-125" : ""}`} style={{ background: person.color }} />
          </button>
        ))}
      </div>
      {/* Shifting by its own position keeps the tooltip inside at both ends. */}
      {active && <span aria-hidden="true" className="pointer-events-none absolute bottom-full z-10 max-w-full truncate rounded-xl border border-border bg-surface px-3 py-1.5 text-xs text-text shadow-sm" style={{ left: `${center}%`, transform: `translateX(-${center}%)` }}>{active.name} · <strong className="font-semibold tabular-nums">{formatAmount(active.contributed_amount)}</strong></span>}
    </div>
  );
}

function ProgressTrack({ percentage, label, color }: { percentage: number; label: string; color: "accent" | "primary" | "over" }) {
  const fillColor = color === "over" ? "var(--color-expense)" : color === "primary" ? "var(--color-primary)" : "var(--color-accent)";
  const progress = Math.max(0, Math.min(percentage, 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.floor(progress)}
      tabIndex={0}
      title={`${label}: ${Math.floor(percentage)}%`}
      className="progress-track mt-3 h-3 overflow-hidden rounded-full bg-background"
      style={{ "--progress-fill": fillColor } as CSSProperties}
    >
      <span className="progress-track-fill block h-full rounded-full transition-[width,filter] duration-500" style={{ width: `${progress}%`, background: fillColor }} />
    </div>
  );
}

function SavingsActivityRow({ item, goalTitle }: { item: SavingsContribution; goalTitle: string }) {
  const date = new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(item.created_at));
  return (
    <li className="flex items-center gap-3 px-4 py-3.5 transition-colors hover:bg-background/55 sm:px-5">
      <span className="flex size-10 shrink-0 items-center justify-center rounded-xl border border-accent/20 bg-accent/10 text-accent" aria-hidden="true"><GoalIcon /></span>
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-semibold text-text">{item.description || "Savings contribution"}</p>
        <p className="mt-0.5 truncate text-xs text-muted">{goalTitle} <span className="px-1">·</span> {date}</p>
      </div>
      <p className="shrink-0 text-sm font-bold tabular-nums text-cashflow-income">+{formatAmount(item.amount)}</p>
    </li>
  );
}
