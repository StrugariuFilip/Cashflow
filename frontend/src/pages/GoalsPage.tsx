import { useCallback, useEffect, useState, type CSSProperties, type FormEvent, type ReactNode } from "react";
import { toast } from "sonner";

import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import DatePicker from "../components/DatePicker";
import ThemedSelect from "../components/ThemedSelect";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { awardRewardOnce, COMPLETED_GOAL_POINTS, FIRST_BUDGET_POINTS, FIRST_GOAL_POINTS, getProfileFrameAvatarClass, getRewardTitleName, markRewardActionClaimed } from "../lib/rewards";
import {
  addGoalCompletedNotification,
  getDaysUntilDate,
  getGoalDeadlineReminderSettings,
  saveGoalDeadlineReminderSettings,
} from "../lib/notifications";
import type { CategoryBudget, SavingsContribution, SavingsGoal } from "../types/financial";

type DialogKind = "goal" | "budget" | "contribution" | null;
type PendingDelete = { kind: "goal" | "budget"; id: number; label: string } | null;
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
  members: { user_id: number; first_name: string; last_name: string; avatar_data?: string | null; equipped_profile_frame_id?: string | null; equipped_title_id?: string | null; role: string }[];
  activities: { id: number; user_id: number; name: string; activity_type: "contribution" | "spending"; amount: string; description: string | null; created_at: string; avatar_data?: string | null; equipped_profile_frame_id?: string | null; equipped_title_id?: string | null }[];
};
type SharedPlanAction = { plan: SharedPlan; action: "delete" | "leave" } | null;

const budgetCategories = ["Home", "Food", "Transport", "Personal", "Leisure", "Other"];
const inputClass = "w-full rounded-xl border border-border bg-background px-4 py-3 text-sm text-text outline-none transition placeholder:text-muted/60 focus:border-accent focus:ring-2 focus:ring-accent/15";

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

  const loadData = useCallback(async () => {
    const [goalData, budgetData, sharedPlanData] = await Promise.all([
      apiRequest<SavingsGoal[]>("/goals"),
      apiRequest<CategoryBudget[]>("/budgets"),
      apiRequest<Omit<SharedPlan, "activities">[]>("/social/groups").then(async (plans) => Promise.all(plans.map((plan) => apiRequest<SharedPlan>(`/social/groups/${plan.id}`)))).catch(() => []),
    ]);
    setGoals(goalData);
    setBudgets(budgetData);
    setSharedPlans(sharedPlanData);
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
            ? `${savedGoal.title} reached its target · +${COMPLETED_GOAL_POINTS} points and XP.`
            : `${savedGoal.title} reached its target.`,
        });
      } else {
        const firstGoalReward = !editingGoal && goals.length === 0
          && awardRewardOnce("first-goal-created", FIRST_GOAL_POINTS);
        toast.success(editingGoal ? "Savings goal updated." : "Savings goal created.", firstGoalReward
          ? { description: `First savings goal bonus · +${FIRST_GOAL_POINTS} points and XP.` }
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
        ? { description: `First monthly limit bonus · +${FIRST_BUDGET_POINTS} points and XP.` }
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
            ? `${savedGoal.title} reached its target · +${COMPLETED_GOAL_POINTS} points and XP.`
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

  const monthLabel = budgets[0]?.month
    ? new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date(`${budgets[0].month}-01T12:00:00`))
    : new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(new Date());
  const myUserId = getCurrentUserId();

  return (
    <PageLayout>
      <header className="mb-7 flex flex-wrap items-end justify-between gap-4 rounded-2xl border border-border/70 bg-surface p-4 shadow-sm sm:p-6">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.2em] text-accent">Plan with purpose</p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-text sm:text-4xl">Goals & Budgets</h1>
          <p className="mt-2 text-sm leading-6 text-muted">Build savings habits and keep monthly spending on track.</p>
        </div>
        <div className="flex w-full flex-wrap gap-2 sm:w-auto">
          <button type="button" onClick={openNewBudget} className="flex-1 cursor-pointer rounded-xl border border-border px-4 py-3 text-sm font-semibold text-text transition hover:border-primary/50 hover:bg-primary/10 hover:text-primary sm:flex-none">Set a limit</button>
          <button type="button" onClick={openNewGoal} className="flex-1 cursor-pointer rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-white shadow-lg shadow-accent/15 transition hover:-translate-y-0.5 hover:brightness-110 sm:flex-none">New savings goal</button>
        </div>
      </header>

      {loading && <PageState kind="loading" title="Loading your plan" message="Gathering your goals and this month’s spending…" />}
      {!loading && loadError && <PageState kind="error" title="Your plan could not be loaded" message={loadError} actionLabel="Try again" onAction={() => setReloadKey((value) => value + 1)} />}

      {!loading && !loadError && (
        <div className="space-y-10">
          <section>
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-accent">Keep moving forward</p>
                <h2 className="mt-1 text-xl font-bold text-text">Savings goals</h2>
                <p className="mt-1 text-sm text-muted">Track a target and add progress when you set money aside.</p>
              </div>
              {goals.length > 0 && <span className="rounded-full border border-accent/20 bg-accent/10 px-3 py-1.5 text-xs font-semibold text-accent">{goals.length} {goals.length === 1 ? "goal" : "goals"}</span>}
            </div>

            {goals.length === 0 ? (
              <PageState kind="empty" title="Start with one goal" message="A small target makes it easier to see your progress. Create a goal for a trip, a purchase, or your emergency fund." compact />
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {goals.map((goal) => {
                  const complete = goal.progress_percentage >= 100;
                  const progress = Math.min(goal.progress_percentage, 100);
                  const daysRemaining = goal.target_date ? getDaysUntilDate(goal.target_date, clock) : null;
                  const remindersEnabled = goalReminderSettings[String(goal.id)] !== false;
                  return (
                    <article key={goal.id} className={`group relative overflow-hidden rounded-[24px] border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-xl sm:p-6 ${complete ? "border-accent/55 bg-gradient-to-br from-accent/15 via-surface to-chart-3/10 shadow-accent/10" : "border-border/70 bg-surface hover:border-accent/35 hover:shadow-black/10"}`}>
                      {complete && <div aria-hidden="true" className="absolute inset-x-0 top-0 h-1 bg-gradient-to-r from-accent via-chart-3 to-primary" />}
                      <div aria-hidden="true" className={`pointer-events-none absolute -right-12 -top-16 size-48 rounded-full blur-3xl transition ${complete ? "bg-chart-3/15 group-hover:bg-chart-3/25" : "bg-accent/10 group-hover:bg-accent/15"}`} />
                      <div className="relative">
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex min-w-0 items-center gap-3">
                            <span className="flex size-11 shrink-0 items-center justify-center rounded-2xl border border-accent/20 bg-accent/10 text-accent" aria-hidden="true"><GoalIcon /></span>
                            <div className="min-w-0">
                              <h3 className="truncate text-base font-bold text-text">{goal.title}</h3>
                              <p className="mt-1 text-xs text-muted">{goal.target_date ? `Target date · ${formatDate(goal.target_date)}` : "No target date"}</p>
                            </div>
                          </div>
                          <span className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border px-2.5 py-1 text-[10px] font-bold uppercase tracking-wide ${complete ? "border-accent/35 bg-accent/15 text-accent" : "border-border bg-background/70 text-muted"}`}>{complete && <GoalCompletedIcon />} {complete ? "Completed" : "In progress"}</span>
                        </div>

                        <div className="mt-6 flex items-end justify-between gap-3">
                          <p className="text-2xl font-bold tabular-nums text-text">{formatAmount(goal.current_amount)} <span className="text-sm font-medium text-muted">/ {formatAmount(goal.target_amount)}</span></p>
                          <p className="text-sm font-bold tabular-nums text-accent">{Math.round(goal.progress_percentage)}%</p>
                        </div>
                        <ProgressTrack percentage={progress} label={`${goal.title} savings progress`} color="accent" />
                        {complete && <p className="mt-3 inline-flex items-center gap-2 rounded-xl border border-accent/20 bg-accent/10 px-3 py-2 text-xs font-semibold text-accent"><GoalCompletedIcon /> Goal reached</p>}
                        {!complete && (
                          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/60 bg-background/55 px-3.5 py-3">
                            <div className="flex min-w-0 items-center gap-2.5">
                              <span className={`flex size-8 shrink-0 items-center justify-center rounded-xl ${daysRemaining !== null && daysRemaining >= 0 && daysRemaining <= 7 ? "bg-primary/12 text-primary" : "bg-accent/10 text-accent"}`} aria-hidden="true"><CalendarClockIcon /></span>
                              <div className="min-w-0">
                                <p className="text-xs font-semibold text-text">{daysRemaining === null ? "Add a target date for a countdown" : formatDaysRemaining(daysRemaining)}</p>
                                <p className="mt-0.5 text-[10px] leading-4 text-muted">Reminders at 1 month, 1 week, and 3 days</p>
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

          <section className="border-t border-border/70 pt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-chart-3">Better together</p>
                <h2 className="mt-1 text-xl font-bold text-text">Friends’ shared plans</h2>
                <p className="mt-1 text-sm text-muted">Group savings goals and spending limits you share with friends.</p>
              </div>
              <a href="/friends" className="rounded-xl border border-border px-3.5 py-2.5 text-sm font-semibold text-muted transition hover:border-accent/40 hover:text-accent">Manage groups</a>
            </div>
            {sharedPlans.length === 0 ? (
              <div className="rounded-[22px] border border-dashed border-border bg-surface/60 px-5 py-6 text-sm text-muted">Shared plans you create or join will also appear here.</div>
            ) : (
              <div className="grid gap-4 lg:grid-cols-2">
                {sharedPlans.map((plan) => {
                  const isSavings = plan.group_type === "savings";
                  const current = isSavings ? plan.total_contributed : plan.current_period_spending;
                  const progress = Math.min(plan.progress_percentage, 100);
                  const overLimit = !isSavings && Number(current) > Number(plan.target_amount);
                  const complete = isSavings && Number(current) >= Number(plan.target_amount);
                  const creator = plan.members.find((member) => member.role === "owner");
                  const isOwner = plan.members.some((member) => member.user_id === myUserId && member.role === "owner");
                  return <article key={plan.id} className={`shared-plan-card relative overflow-hidden rounded-[22px] border p-5 shadow-sm transition hover:-translate-y-0.5 hover:shadow-xl sm:p-6 ${complete ? "shared-plan-card-complete" : overLimit ? "shared-plan-card-over" : "border-border/70 bg-surface hover:border-accent/35"}`}>
                    {complete && <span aria-hidden="true" className="plan-complete-fx" />}
                    {overLimit && <span aria-hidden="true" className="plan-over-fx" />}
                    <div className="relative">
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0"><p className="text-[10px] font-bold uppercase tracking-[0.15em] text-accent">{isSavings ? "Group savings goal" : "Group spending limit"}</p><h3 className="mt-1 truncate text-lg font-bold text-text">{plan.name}</h3>{plan.description && <p className="mt-1 line-clamp-2 text-sm text-muted">{plan.description}</p>}</div>
                      <span className={`plan-status shrink-0 rounded-full border px-2.5 py-1 text-[10px] font-semibold ${complete ? "plan-status-complete" : overLimit ? "plan-status-over" : "border-border bg-background/70 text-muted"}`}>{complete ? <><GoalCompletedIcon /> Completed</> : overLimit ? "Over limit" : `${plan.members.length} friends`}</span>
                    </div>
                    <p className="mt-2 text-xs text-muted">Created by <span className="font-medium text-text">{creator ? `${creator.first_name} ${creator.last_name}` : "a group member"}</span></p>
                    <div className="mt-3 flex flex-wrap gap-2">{plan.members.map((member) => <span key={member.user_id} className="inline-flex min-h-9 items-center gap-2 rounded-full border border-border/70 bg-background/50 py-1 pl-1 pr-3 text-[11px] text-muted"><GroupMemberAvatar name={`${member.first_name} ${member.last_name}`} image={member.avatar_data ?? null} frameId={member.equipped_profile_frame_id ?? null} />{member.first_name} {member.last_name}{getRewardTitleName(member.equipped_title_id) && <span className="rounded-full border border-accent/25 bg-accent/10 px-2 py-0.5 text-[9px] font-semibold text-accent">{getRewardTitleName(member.equipped_title_id)}</span>}</span>)}</div>
                    <div className="mt-5 flex items-end justify-between gap-3"><p className="text-xl font-bold tabular-nums text-text">{formatAmount(current)} <span className="text-xs font-medium text-muted">/ {formatAmount(plan.target_amount)}</span></p><p className={`text-sm font-bold tabular-nums ${complete ? "text-chart-3" : "text-accent"}`}>{Math.round(progress)}%</p></div>
                    <ProgressTrack percentage={progress} label={`${plan.name} shared progress`} color={isSavings ? "accent" : "primary"} />
                    <p className="mt-2 text-xs text-muted">{complete ? "Your group reached its shared savings target." : isSavings ? "Contributed toward the shared target" : `Spent this month${plan.category ? ` · ${plan.category}` : ""}`}</p>
                    {complete && <p className="plan-completed-badge mt-3 inline-flex items-center gap-2 rounded-xl px-3 py-2 text-xs font-semibold"><GoalCompletedIcon /> Group goal completed</p>}
                    <div className="shared-history mt-4 border-t border-border/70 pt-3">
                      <div className="flex items-center justify-between gap-2">
                        <h4 className="text-xs font-semibold text-text">{isSavings ? "Savings history" : "Spending history"}</h4>
                        {plan.activities.length > 0 && <span className="shared-history-count">{plan.activities.length} {plan.activities.length === 1 ? "entry" : "entries"}</span>}
                      </div>
                      {plan.activities.length === 0 ? (
                        <p className="mt-2 rounded-xl border border-dashed border-border/70 bg-background/35 px-3 py-3 text-xs text-muted">{isSavings ? "No contributions yet. Add the first one above." : "No expenses recorded this month."}</p>
                      ) : (
                        <ul className="themed-scrollbar shared-history-list mt-2.5 divide-y divide-border/50 overflow-y-auto">
                          {plan.activities.map((activity) => {
                            const titleName = getRewardTitleName(activity.equipped_title_id);
                            const note = activity.description || (isSavings ? "Saved" : "Spent");
                            return (
                              <li key={`${activity.activity_type}-${activity.user_id}-${activity.id}`} className="shared-history-row">
                                <GroupMemberAvatar name={activity.name} image={activity.avatar_data ?? null} frameId={activity.equipped_profile_frame_id ?? null} />
                                <span className="min-w-0 flex-1">
                                  <span className="flex min-w-0 items-center gap-1.5">
                                    <span className="truncate text-xs font-semibold text-text">{activity.name}</span>
                                    {titleName && <span className="shared-history-title">{titleName}</span>}
                                  </span>
                                  <span className="mt-0.5 flex min-w-0 items-center gap-1.5 text-[11px] leading-4 text-muted">
                                    <span className="truncate">{note}</span>
                                    <span aria-hidden="true">·</span>
                                    <span className="shrink-0">{formatDate(activity.created_at.slice(0, 10))}</span>
                                  </span>
                                </span>
                                <span className={`shared-history-amount ${isSavings ? "text-cashflow-income" : "text-cashflow-expense"}`}>{isSavings ? "+" : "−"}{formatAmount(activity.amount)}</span>
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </div>
                    {isSavings && progress < 100 && <form noValidate onSubmit={(event) => void addSharedContribution(event, plan)} className="mt-4 grid gap-2 border-t border-border/70 pt-4 sm:grid-cols-[.8fr_1.2fr_auto]">
                      <input type="number" inputMode="decimal" min="0.01" step="0.01" value={sharedContributionAmounts[plan.id] ?? ""} onChange={(event) => setSharedContributionAmounts((current) => ({ ...current, [plan.id]: event.target.value }))} placeholder="Amount" aria-label={`Add to ${plan.name}`} className={inputClass} />
                      <input value={sharedContributionNotes[plan.id] ?? ""} onChange={(event) => setSharedContributionNotes((current) => ({ ...current, [plan.id]: event.target.value }))} placeholder="Savings note (optional)" aria-label={`Savings note for ${plan.name}`} className={inputClass} />
                      <button type="submit" disabled={savingSharedPlanId === plan.id} className="cursor-pointer rounded-xl bg-accent px-4 py-3 text-sm font-semibold text-background shadow-sm transition duration-200 hover:-translate-y-0.5 hover:brightness-110 hover:shadow-lg hover:shadow-accent/15 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-accent disabled:cursor-not-allowed disabled:opacity-60 disabled:hover:translate-y-0">{savingSharedPlanId === plan.id ? "Adding…" : "Add savings"}</button>
                    </form>}
                    <div className="mt-4 flex items-center justify-between gap-3 border-t border-border/60 pt-3">
                      <span className="text-[11px] text-muted">{isOwner ? "You created this group" : "Shared with your circle"}</span>
                      <button type="button" onClick={() => setSharedPlanAction({ plan, action: isOwner ? "delete" : "leave" })} className="inline-flex shrink-0 cursor-pointer items-center gap-2 rounded-xl border border-danger/20 bg-danger/5 px-3 py-2 text-xs font-semibold text-danger/90 transition hover:border-danger/45 hover:bg-danger/10 hover:text-danger focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-danger">
                        {isOwner ? <TrashIcon /> : <LeaveIcon />}
                        {isOwner ? "Delete group" : "Leave group"}
                      </button>
                    </div>
                    </div>
                  </article>;
                })}
              </div>
            )}
          </section>

          <section className="border-t border-border/70 pt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-chart-3">Every step counts</p>
                <h2 className="mt-1 text-xl font-bold text-text">Savings activity</h2>
                <p className="mt-1 text-sm text-muted">A history of every contribution across your goals.</p>
              </div>
              <span className="rounded-full border border-border bg-surface px-3 py-1.5 text-xs font-semibold text-muted">{goals.reduce((total, goal) => total + goal.contributions.length, 0)} entries</span>
            </div>
            {goals.some((goal) => goal.contributions.length > 0) ? (
              <div className="overflow-hidden rounded-[22px] border border-border/70 bg-surface">
                <ul className="themed-scrollbar max-h-[26rem] divide-y divide-border/60 overflow-y-auto">
                  {goals.flatMap((goal) => goal.contributions.map((item) => ({ ...item, goalTitle: goal.title })))
                    .sort((a, b) => new Date(b.created_at).getTime() - new Date(a.created_at).getTime())
                    .map((item) => <SavingsActivityRow key={item.id} item={item} goalTitle={item.goalTitle} />)}
                </ul>
              </div>
            ) : (
              <div className="rounded-[22px] border border-dashed border-border bg-surface/60 px-5 py-8 text-center">
                <p className="text-sm font-semibold text-text">No savings contributions yet</p>
                <p className="mt-1 text-sm text-muted">Use “Add savings” on a goal to record your first step.</p>
              </div>
            )}
          </section>

          <section className="border-t border-border/70 pt-8">
            <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
              <div>
                <p className="text-[11px] font-bold uppercase tracking-[0.17em] text-primary">Spend with intention</p>
                <h2 className="mt-1 text-xl font-bold text-text">Monthly category limits</h2>
                <p className="mt-1 text-sm text-muted">Spending is calculated from your expense transactions for {monthLabel}.</p>
              </div>
              {budgets.length > 0 && <span className="rounded-full border border-primary/20 bg-primary/10 px-3 py-1.5 text-xs font-semibold text-primary">Resets next month</span>}
            </div>

            {budgets.length === 0 ? (
              <PageState kind="empty" title="No spending limits yet" message="Set a monthly limit for a category. CashFlow will compare it with your expense transactions." compact />
            ) : (
              <div className="grid gap-4 md:grid-cols-2 xl:grid-cols-3">
                {budgets.map((budget) => {
                  const percent = Math.max(budget.progress_percentage, 0);
                  const barWidth = Math.min(percent, 100);
                  const over = percent >= 100;
                  const close = percent >= 80;
                  const tone = over ? "text-danger" : close ? "text-primary" : "text-accent";
                  return (
                    <article key={budget.id} className="group/budget rounded-[22px] border border-border/70 bg-surface p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:border-primary/35 hover:shadow-lg hover:shadow-primary/5 sm:p-6">
                      <div className="flex items-start justify-between gap-3">
                        <div>
                          <p className="text-[10px] font-bold uppercase tracking-[0.17em] text-muted">{budget.is_shared ? "Group limit" : `${budget.month} budget`}</p>
                          <h3 className="mt-1 text-lg font-bold text-text">{budget.category}</h3>
                          {budget.is_shared && <><p className="mt-1 text-xs font-medium text-accent">{budget.group_name} · created by {budget.created_by}</p><p className="mt-1 text-[11px] leading-5 text-muted">Members: {budget.member_names?.join(", ")}</p></>}
                        </div>
                        <span className={`rounded-full border px-2.5 py-1 text-[10px] font-bold ${over ? "border-danger/25 bg-danger/10 text-danger" : close ? "border-primary/20 bg-primary/10 text-primary" : "border-accent/20 bg-accent/10 text-accent"}`}>
                          {over ? "Over limit" : close ? "Near limit" : "On track"}
                        </span>
                      </div>
                      <div className="mt-5 flex items-baseline justify-between gap-2">
                        <p className="text-xl font-bold tabular-nums text-text">{formatAmount(budget.spent_amount)} <span className="text-xs font-medium text-muted">spent</span></p>
                        <p className="text-xs text-muted">of {formatAmount(budget.monthly_limit)}</p>
                      </div>
                      <ProgressTrack percentage={barWidth} label={`${budget.category} monthly limit`} color={over ? "danger" : close ? "primary" : "accent"} />
                      <div className="mt-2 flex items-center justify-between text-xs">
                        <span className={tone}>{Math.round(percent)}% used</span>
                        <span className={Number(budget.remaining_amount) < 0 ? "text-danger" : "text-muted"}>
                          {Number(budget.remaining_amount) >= 0 ? `${formatAmount(budget.remaining_amount)} left` : `${formatAmount(Math.abs(Number(budget.remaining_amount)))} over`}
                        </span>
                      </div>
                      {!budget.is_shared && <div className="mt-4 flex justify-end gap-2 border-t border-border/60 pt-3">
                        <button type="button" onClick={() => openEditBudget(budget)} className="cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold text-muted transition hover:bg-background hover:text-text">Edit limit</button>
                        <button type="button" onClick={() => setPendingDelete({ kind: "budget", id: budget.id, label: `${budget.category} monthly limit` })} className="cursor-pointer rounded-lg px-3 py-2 text-xs font-semibold text-danger/80 transition hover:bg-danger/10 hover:text-danger">Remove</button>
                      </div>}
                    </article>
                  );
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

function TrashIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-3.5"><path d="M3.5 5.5h13M8 5.5V3.8h4v1.7m-6.8 0 .7 10.1c.1.9.8 1.6 1.7 1.6h4.8c.9 0 1.6-.7 1.7-1.6l.7-10.1M8.5 8.5v5.5m3-5.5v5.5"/></svg>;
}

function LeaveIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" className="size-3.5"><path d="M8.5 4H4.8c-.8 0-1.3.6-1.3 1.3v9.4c0 .8.5 1.3 1.3 1.3h3.7M11 6l4 4-4 4m4-4H7"/></svg>;
}

function CalendarClockIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" className="size-4"><rect x="3.5" y="5" width="17" height="15" rx="3"/><path d="M7.5 3.5v3M16.5 3.5v3M3.5 9.5h8"/><circle cx="15.5" cy="15" r="3"/><path d="M15.5 13.5V15l1 0.7"/></svg>;
}

function GoalCompletedIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-3.5"><path d="m5 12 4.2 4.2L19 6.5"/><path d="M12 2.8v2M21.2 12h-2M4.8 12h-2"/></svg>;
}

function GroupMemberAvatar({ name, image, frameId }: { name: string; image: string | null; frameId: string | null }) {
  return <span className={`flex size-7 shrink-0 items-center justify-center overflow-hidden rounded-full border bg-surface text-[9px] font-semibold text-accent ${getProfileFrameAvatarClass(frameId)}`}>
  {image ? <img src={image} alt="" className="size-full object-cover" /> : name.split(" ").map((part) => part[0] ?? "").slice(0, 2).join("").toUpperCase()}
  </span>;
}

function ProgressTrack({ percentage, label, color }: { percentage: number; label: string; color: "accent" | "primary" | "danger" }) {
  const fillColor = color === "danger" ? "var(--color-danger)" : color === "primary" ? "var(--color-primary)" : "var(--color-accent)";
  const progress = Math.max(0, Math.min(percentage, 100));
  return (
    <div
      role="progressbar"
      aria-label={label}
      aria-valuemin={0}
      aria-valuemax={100}
      aria-valuenow={Math.round(progress)}
      tabIndex={0}
      title={`${label}: ${Math.round(percentage)}%`}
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
      <p className="shrink-0 text-sm font-bold tabular-nums text-accent">+{formatAmount(item.amount)}</p>
    </li>
  );
}
