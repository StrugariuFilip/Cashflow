import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { Link, useLocation } from "react-router";

import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { formatCategory } from "../lib/categories";
import { getSeenFlowAlerts, markFlowAlertsSeen } from "../lib/notifications";

type PetTransaction = {
  id: number;
  type: "income" | "expense";
  amount: string;
  category: string;
  description: string | null;
  transaction_date: string;
};

type PetGoal = {
  id: number;
  title: string;
  target_amount: string;
  current_amount: string;
  progress_percentage: number;
  target_date: string | null;
};

type PetGroup = {
  id: number;
  name: string;
  group_type: "savings" | "spending";
  target_amount: string;
  total_contributed: string;
  current_period_spending: string;
  progress_percentage: number;
};

type PetData = {
  transactions: PetTransaction[];
  goals: PetGoal[];
  groups: PetGroup[];
};

type PetAction = { label: string; to: string };
type PetSplit = { total: number; categories: [string, number][] };
type PetAnswer = { text: string; action?: PetAction; split?: PetSplit };
type PetExchange = { id: number; label: string; answer?: PetAnswer };
type PetQuestion = "spending" | "goals" | "groups" | "tip";
type Insight = { title: string; message: string; action: string; to: string; overLimit?: { name: string; limit: number; spent: number } };
type PetMood = "normal" | "worried" | "happy";
type PetSession = { token: string; data: PetData | null; loadedAt: number; attempted: boolean };

let session: PetSession = { token: "", data: null, loadedAt: 0, attempted: false };

function getSession() {
  const token = getToken();
  if (session.token !== token) session = { token, data: null, loadedAt: 0, attempted: false };
  return session;
}

const FLOW_TIPS = [
  "Round every purchase up to the next ten and move the difference to a savings goal.",
  "A short note on each expense makes your monthly review much faster.",
  "Try a 50/30/20 split: needs, wants, and savings. Adjust it to fit your income.",
  "Set one small goal for this month. Small steps add up faster than big plans.",
  "Check your top spending category once a week. That is where the easiest savings hide.",
  "Add savings right after payday, before everyday spending starts.",
];

function toNumber(value: string | number | null | undefined) {
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

function currency(value: number) {
  return new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(value);
}

async function petFetch<T>(path: string, signal: AbortSignal): Promise<T> {
  const response = await fetch(`${API_URL}/api/v1${path}`, {
    headers: { Authorization: `Bearer ${getToken()}` },
    signal,
  });
  if (!response.ok) throw new Error("Could not load your data.");
  return response.json() as Promise<T>;
}

function monthKey(date = new Date()) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

function monthlyStats(transactions: PetTransaction[]) {
  const key = monthKey();
  let spent = 0;
  let income = 0;
  let expenseCount = 0;
  const byCategory = new Map<string, number>();
  for (const transaction of transactions) {
    if (!transaction.transaction_date.startsWith(key)) continue;
    const value = toNumber(transaction.amount);
    if (transaction.type === "expense") {
      spent += value;
      expenseCount += 1;
      byCategory.set(transaction.category, (byCategory.get(transaction.category) ?? 0) + value);
    } else {
      income += value;
    }
  }
  const topCategories = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 3);
  return { spent, income, expenseCount, topCategories, topCategory: topCategories[0] };
}

function isGroupComplete(group: PetGroup) {
  return group.group_type === "savings" && toNumber(group.total_contributed) >= toNumber(group.target_amount);
}

function isGroupOverLimit(group: PetGroup) {
  return group.group_type === "spending" && toNumber(group.current_period_spending) > toNumber(group.target_amount);
}

function getMood(data: PetData | null): PetMood {
  if (data?.groups.some(isGroupOverLimit)) return "worried";
  return data?.groups.some(isGroupComplete) ? "happy" : "normal";
}

function getAlerts(data: PetData | null) {
  if (!data) return [];
  return [
    ...data.groups.filter(isGroupOverLimit).map((group) => `limit:${group.id}:${monthKey()}`),
    ...data.groups.filter(isGroupComplete).map((group) => `goal:${group.id}`),
  ];
}

function getRouteTip(path: string): Insight {
  if (path.startsWith("/transactions")) {
    return {
      title: "Your history, at a glance",
      message: "A quick note after each purchase or payday keeps your picture up to date.",
      action: "Add a transaction",
      to: "/transactions?new=1",
    };
  }
  if (path.startsWith("/goals")) {
    return {
      title: "Goals move with small steps",
      message: "Add a little to a goal right after payday. Ask me how your goals are doing.",
      action: "Add savings",
      to: "/goals",
    };
  }
  if (path.startsWith("/friends")) {
    return {
      title: "Saving is easier together",
      message: "Start a shared goal or a spending limit with friends you trust.",
      action: "Open friends",
      to: "/friends",
    };
  }
  if (path.startsWith("/profile")) {
    return {
      title: "Make this space yours",
      message: "Your profile photo and name help make CashFlow feel like your own.",
      action: "Open settings",
      to: "/settings",
    };
  }
  if (path.startsWith("/settings")) {
    return {
      title: "A little more your style",
      message: "Try another palette or switch the daily reminder on when it helps.",
      action: "See dashboard",
      to: "/dashboard",
    };
  }
  return {
    title: "Let’s check your flow",
    message: "Ask me how much you spent this month or how your goals are doing.",
    action: "Add a transaction",
    to: "/transactions?new=1",
  };
}

function buildInsight(data: PetData | null, pathname: string): Insight {
  const fallback = getRouteTip(pathname);
  if (!data) return fallback;
  const { transactions, goals, groups } = data;
  const stats = monthlyStats(transactions);
  const overGroup = groups.find(isGroupOverLimit);
  const completedGroup = groups.find(isGroupComplete);
  const activeGoals = goals.filter((goal) => goal.progress_percentage < 100).sort((a, b) => b.progress_percentage - a.progress_percentage);
  const nearGoal = activeGoals[0];

  if (transactions.length === 0 && goals.length === 0 && groups.length === 0) {
    return {
      title: "Let’s get you started",
      message: "Add your first transaction and I will show you where your money goes.",
      action: "Add a transaction",
      to: "/transactions?new=1",
    };
  }

  if (overGroup) {
    const limit = toNumber(overGroup.target_amount);
    const spent = toNumber(overGroup.current_period_spending);
    return {
      title: "Group limit passed",
      message: `“${overGroup.name}” is over its limit by ${currency(spent - limit)}.`,
      action: "Open shared plans",
      to: "/goals",
      overLimit: { name: overGroup.name, limit, spent },
    };
  }

  if (completedGroup) {
    return {
      title: "A shared goal is complete",
      message: `“${completedGroup.name}” reached ${currency(toNumber(completedGroup.target_amount))}. Great work — start a new goal or celebrate with the group.`,
      action: "View shared plans",
      to: "/goals",
    };
  }

  if (stats.expenseCount === 0) {
    return {
      title: "Your month is quiet",
      message: nearGoal
        ? `No expenses logged this month yet. “${nearGoal.title}” is at ${Math.floor(nearGoal.progress_percentage)}% — a small top-up keeps it moving.`
        : "No expenses logged this month yet. Add a transaction to keep your picture current.",
      action: nearGoal ? "Open goals" : "Add a transaction",
      to: nearGoal ? "/goals" : "/transactions?new=1",
    };
  }

  if (stats.income > 0 && stats.spent > stats.income) {
    return {
      title: "Spending is ahead of income",
      message: `You spent ${currency(stats.spent)} this month and logged ${currency(stats.income)} in income. Check your top category for easy savings.`,
      action: "Review transactions",
      to: "/transactions",
    };
  }

  if (nearGoal && nearGoal.progress_percentage >= 75) {
    const remaining = Math.max(toNumber(nearGoal.target_amount) - toNumber(nearGoal.current_amount), 0);
    return {
      title: "Almost there",
      message: `“${nearGoal.title}” is ${Math.floor(nearGoal.progress_percentage)}% complete — only ${currency(remaining)} left.`,
      action: "Add savings",
      to: "/goals",
    };
  }

  if (stats.topCategory) {
    return {
      title: "This month at a glance",
      message: `You spent ${currency(stats.spent)} so far, mostly on ${stats.topCategory[0]} (${currency(stats.topCategory[1])}).`,
      action: "See transactions",
      to: "/transactions",
    };
  }

  return fallback;
}

function answerQuestion(question: PetQuestion, data: PetData | null): PetAnswer {
  if (question === "tip") {
    return { text: FLOW_TIPS[Math.floor(Math.random() * FLOW_TIPS.length)] };
  }
  if (!data) {
    return {
      text: "I could not load your numbers right now. Try again in a moment.",
      action: { label: "Open dashboard", to: "/dashboard" },
    };
  }

  if (question === "spending") {
    const stats = monthlyStats(data.transactions);
    if (stats.expenseCount === 0) {
      return {
        text: "You have not logged any expenses this month yet. Add one and I will track it for you.",
        action: { label: "Add a transaction", to: "/transactions?new=1" },
      };
    }
    const top = stats.topCategory ? ` Most of it went to ${stats.topCategory[0]} (${currency(stats.topCategory[1])}).` : "";
    const income = stats.income > 0 ? ` Income logged: ${currency(stats.income)}.` : "";
    return {
      text: `You spent ${currency(stats.spent)} this month across ${stats.expenseCount} ${stats.expenseCount === 1 ? "expense" : "expenses"}.${top}${income}`,
      action: { label: "See transactions", to: "/transactions" },
      split: { total: stats.spent, categories: stats.topCategories },
    };
  }

  if (question === "goals") {
    if (data.goals.length === 0) {
      return {
        text: "You do not have any savings goals yet. Create one and I will track your progress.",
        action: { label: "Open goals", to: "/goals" },
      };
    }
    const active = data.goals
      .filter((goal) => goal.progress_percentage < 100)
      .sort((a, b) => b.progress_percentage - a.progress_percentage);
    const completed = data.goals.length - active.length;
    if (active.length === 0) {
      return {
        text: `${data.goals.length === 1 ? "Your savings goal is" : `All ${data.goals.length} of your savings goals are`} complete. Time to set a new target?`,
        action: { label: "Open goals", to: "/goals" },
      };
    }
    const goal = active[0];
    const remaining = Math.max(toNumber(goal.target_amount) - toNumber(goal.current_amount), 0);
    const done = completed > 0 ? ` You also completed ${completed} ${completed === 1 ? "goal" : "goals"}.` : "";
    return {
      text: `“${goal.title}” is at ${Math.floor(goal.progress_percentage)}% — ${currency(remaining)} to go.${done}`,
      action: { label: "Open goals", to: "/goals" },
    };
  }

  if (data.groups.length === 0) {
    return {
      text: "You are not in a shared group yet. Create one with friends to save together.",
      action: { label: "Manage groups", to: "/friends" },
    };
  }
  const completed = data.groups.filter(isGroupComplete).length;
  const over = data.groups.filter(isGroupOverLimit).length;
  const nextSavings = data.groups
    .filter((group) => group.group_type === "savings" && !isGroupComplete(group))
    .sort((a, b) => b.progress_percentage - a.progress_percentage)[0];
  const details = [completed > 0 ? `${completed} completed` : "", over > 0 ? `${over} over limit` : ""].filter(Boolean).join(", ");
  const next = nextSavings ? ` Closest savings goal: “${nextSavings.name}” at ${Math.floor(nextSavings.progress_percentage)}%.` : "";
  return {
    text: `You are in ${data.groups.length} shared ${data.groups.length === 1 ? "group" : "groups"}${details ? ` (${details})` : ""}.${next}`,
    action: { label: "Open shared plans", to: "/goals" },
  };
}

const questions: { question: PetQuestion; label: string; icon: string }[] = [
  { question: "spending", label: "Spent this month?", icon: "M3 6.5h14v9H3zM3 9.5h14M6 12.8h3" },
  { question: "goals", label: "My goals", icon: "M10 3a7 7 0 1 0 0 14 7 7 0 0 0 0-14ZM10 6.8a3.2 3.2 0 1 0 0 6.4 3.2 3.2 0 0 0 0-6.4Z" },
  { question: "groups", label: "Shared groups", icon: "M7.5 4.5a2.5 2.5 0 1 0 0 5 2.5 2.5 0 0 0 0-5ZM2.8 16c.4-2.6 2.2-4 4.7-4s4.3 1.4 4.7 4M12.6 4.8a2.5 2.5 0 0 1 0 4.4M14.4 12.4c1.6.6 2.5 1.8 2.8 3.6" },
  { question: "tip", label: "Give me a tip", icon: "M7.6 13.6c-1.5-1-2.4-2.5-2.4-4.3a4.8 4.8 0 0 1 9.6 0c0 1.8-.9 3.3-2.4 4.3v1.2H7.6zM8.3 17.3h3.4" },
];

export default function CashFlowPet() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PetData | null>(() => getSession().data);
  const [seenAlerts, setSeenAlerts] = useState(getSeenFlowAlerts);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [exchanges, setExchanges] = useState<PetExchange[]>([]);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const { pathname } = useLocation();
  const logRef = useRef<HTMLDivElement | null>(null);
  const exchangeId = useRef(1);
  const timersRef = useRef<number[]>([]);

  const loadData = useCallback(async (current: PetSession, signal: AbortSignal) => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const results = await Promise.allSettled([
        petFetch<PetTransaction[]>("/transactions", signal),
        petFetch<PetGoal[]>("/goals", signal),
        petFetch<PetGroup[]>("/social/groups", signal),
      ]);
      if (signal.aborted) return;
      if (results.every((result) => result.status === "rejected")) throw new Error("Could not load your data.");
      const [transactions, goals, groups] = results;
      current.data = {
        transactions: transactions.status === "fulfilled" && Array.isArray(transactions.value) ? transactions.value : [],
        goals: goals.status === "fulfilled" && Array.isArray(goals.value) ? goals.value : [],
        groups: groups.status === "fulfilled" && Array.isArray(groups.value) ? groups.value : [],
      };
      current.loadedAt = Date.now();
      setData(current.data);
    } catch {
      if (!signal.aborted) setLoadFailed(true);
    } finally {
      if (!signal.aborted) {
        current.attempted = true;
        setLoading(false);
      }
    }
  }, []);

  useEffect(() => {
    const current = getSession();
    const stale = Date.now() - current.loadedAt > 20_000;
    if (open ? !stale : current.attempted) return;
    const controller = new AbortController();
    void loadData(current, controller.signal);
    return () => controller.abort();
  }, [open, retryKey, loadData]);

  const alerts = getAlerts(data);
  const hasNewAlert = alerts.some((alert) => !seenAlerts.includes(alert));

  useEffect(() => {
    if (!open || !hasNewAlert) return;
    const current = getAlerts(data);
    markFlowAlertsSeen(current);
    setSeenAlerts(current);
  }, [open, hasNewAlert, data]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [open]);

  useEffect(() => () => {
    timersRef.current.forEach((timer) => window.clearTimeout(timer));
  }, []);

  useEffect(() => {
    if (!open) return;
    const node = logRef.current;
    if (node) node.scrollTop = node.scrollHeight;
  }, [open, exchanges, pendingId, loading, data]);

  function ask(question: PetQuestion, label: string) {
    if (pendingId !== null) return;
    const id = exchangeId.current++;
    const answer = answerQuestion(question, data);
    setExchanges((current) => [...current, { id, label }]);
    setPendingId(id);
    const timer = window.setTimeout(() => {
      setExchanges((current) => current.map((item) => (item.id === id ? { ...item, answer } : item)));
      setPendingId((current) => (current === id ? null : current));
    }, 420);
    timersRef.current.push(timer);
  }

  const insight = buildInsight(data, pathname);
  const mood = getMood(data);
  const showTyping = loading && !data && !loadFailed;
  const closedLabel = hasNewAlert ? "Open Flow companion, 1 new message" : "Open Flow companion";

  return (
    <div className="cashflow-pet fixed bottom-5 right-5 z-40 flex flex-col items-end sm:bottom-7 sm:right-7">
      {open && (
        <section
          className="pet-popover mb-3 flex w-[min(400px,calc(100vw-1.5rem))] flex-col overflow-hidden rounded-[28px] border border-border bg-surface"
          role="dialog"
          aria-modal="false"
          aria-labelledby="pet-title"
        >
          <div className="pet-header flex shrink-0 items-center gap-3 p-4">
            <PetCharacter className="pet-header-character" mood={mood} />
            <div className="min-w-0 flex-1">
              <h2 id="pet-title" className="page-title text-2xl leading-tight">Flow</h2>
              <p className="mt-0.5 flex items-center gap-2 text-[13px]">
                <span className="pet-online size-2 shrink-0 rounded-full" role="img" aria-label="Online" />
                Ask me about your money
              </p>
            </div>
            <button
              type="button"
              aria-label="Close Flow companion"
              onClick={() => setOpen(false)}
              className="pet-close flex size-10 shrink-0 cursor-pointer items-center justify-center self-start rounded-xl"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4">
                <path d="m5 5 10 10M15 5 5 15" stroke="currentColor" strokeWidth="2" strokeLinecap="round" />
              </svg>
            </button>
          </div>

          <div ref={logRef} className="pet-chat-log themed-scrollbar" aria-live="polite">
            {showTyping ? <FlowBubble mood={mood}><TypingDots /></FlowBubble> : <InsightCard insight={insight} onOpen={() => setOpen(false)} />}

            {exchanges.map((exchange) => (
              <Fragment key={exchange.id}>
                <div className="pet-bubble pet-bubble-user">{exchange.label}</div>
                <FlowBubble mood={mood}>
                  {exchange.answer ? (
                    <>
                      <p>{exchange.answer.text}</p>
                      {exchange.answer.split && <SpendingSplit split={exchange.answer.split} />}
                      {exchange.answer.action && (
                        <Link to={exchange.answer.action.to} onClick={() => setOpen(false)} className="pet-answer-link">
                          {exchange.answer.action.label}
                          <ArrowIcon />
                        </Link>
                      )}
                    </>
                  ) : (
                    <TypingDots />
                  )}
                </FlowBubble>
              </Fragment>
            ))}
          </div>

          <div className="pet-questions grid shrink-0 grid-cols-2 gap-2 border-t border-border p-4">
            {questions.map((item) => (
              <button
                key={item.question}
                type="button"
                disabled={pendingId !== null || showTyping}
                onClick={() => ask(item.question, item.label)}
                className="pet-question"
              >
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-[18px] shrink-0">
                  <path d={item.icon} stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
                </svg>
                {item.label}
              </button>
            ))}
            {loadFailed && (
              <button type="button" onClick={() => setRetryKey((value) => value + 1)} className="pet-question pet-question-retry col-span-2">
                Try again
              </button>
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        aria-label={open ? "Close Flow companion" : closedLabel}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`pet-trigger relative flex size-[76px] cursor-pointer items-center justify-center rounded-full border bg-surface ${open ? "is-open" : ""}`}
      >
        <PetCharacter className="pet-trigger-character" mood={mood} />
        {hasNewAlert && !open && <span className="pet-badge" aria-hidden="true">1</span>}
      </button>
    </div>
  );
}

function InsightCard({ insight, onOpen }: { insight: Insight; onOpen: () => void }) {
  const over = insight.overLimit;
  return (
    <div className={`pet-card ${over ? "pet-card-warning" : ""}`}>
      <div className="flex items-center gap-2">
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="pet-card-title size-[18px] shrink-0">
          <path d={over ? "M10 3.5 17.5 16.5h-15zM10 8.5v3.6M10 14.4v.1" : "M10 3l1.8 5.2L17 10l-5.2 1.8L10 17l-1.8-5.2L3 10l5.2-1.8z"} stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
        <p className="pet-card-title shrink-0 font-bold">{insight.title}</p>
        {over && <p className="min-w-0 flex-1 truncate text-right text-muted">{over.name}</p>}
      </div>
      {over ? (
        <>
          <p className="mt-2 flex flex-wrap items-baseline gap-x-2">
            <span className="page-title text-[32px] leading-tight tabular-nums">+{currency(over.spent - over.limit)}</span>
            <span className="text-muted">over the limit</span>
          </p>
          <div className="mt-2 flex h-2 gap-0.5 overflow-hidden rounded-full" aria-hidden="true">
            <span className="pet-bar-limit" style={{ width: `${(over.limit / over.spent) * 100}%` }} />
            <span className="flex-1 bg-cashflow-expense" />
          </div>
          <div className="mt-2 flex flex-wrap justify-between gap-x-3 text-muted tabular-nums">
            <span>Limit {currency(over.limit)}</span>
            <span>Spent {currency(over.spent)}</span>
          </div>
        </>
      ) : (
        <p className="mt-2">{insight.message}</p>
      )}
      <Link to={insight.to} onClick={onOpen} className="pet-card-button">
        {insight.action}
        <ArrowIcon />
      </Link>
    </div>
  );
}

function FlowBubble({ mood, children }: { mood: PetMood; children: ReactNode }) {
  return (
    <div className="flex items-end gap-2">
      <PetCharacter className="pet-small-character" mood={mood} />
      <div className="pet-bubble pet-bubble-flow">{children}</div>
    </div>
  );
}

function SpendingSplit({ split }: { split: PetSplit }) {
  return (
    <div className="mt-2.5">
      <div className="flex h-2 gap-0.5 overflow-hidden rounded-full bg-border" aria-hidden="true">
        {split.categories.map(([category, amount], index) => (
          <span key={category} className={`pet-split-${index + 1}`} style={{ width: `${(amount / split.total) * 100}%` }} />
        ))}
      </div>
      <ul className="mt-2 space-y-1 text-xs">
        {split.categories.map(([category, amount], index) => (
          <li key={category} className="flex items-center gap-2">
            <span className={`pet-split-${index + 1} size-2 shrink-0 rounded-full`} aria-hidden="true" />
            <span className="min-w-0 flex-1 truncate">{formatCategory(category)}</span>
            <span className="tabular-nums">{currency(amount)}</span>
          </li>
        ))}
      </ul>
    </div>
  );
}

function TypingDots() {
  return (
    <span className="pet-typing" aria-label="Flow is checking your numbers">
      <span />
      <span />
      <span />
    </span>
  );
}

function ArrowIcon() {
  return (
    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-3.5">
      <path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

function PetCharacter({ className, mood }: { className: string; mood: PetMood }) {
  return (
    <span className={`pet-character ${className}`} data-mood={mood} aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none" className="size-full">
        <path className="pet-body" d="M32 7c13.4 0 23 9.7 23 22.4v7.2C55 49.2 45.3 57 32 57S9 49.2 9 36.6v-7.2C9 16.7 18.6 7 32 7Z" />
        <path className="pet-fin" d="M24 9.2 19.5 4l8.8 2.4M40 9.2 44.5 4l-8.8 2.4" />
        {mood === "happy" ? (
          <path className="pet-smile" d="M21 30.5c.7-2.5 1.9-3.7 3.5-3.7s2.8 1.2 3.5 3.7M36 30.5c.7-2.5 1.9-3.7 3.5-3.7s2.8 1.2 3.5 3.7" />
        ) : (
          <g className="pet-eyes"><ellipse cx="24.5" cy="29" rx="2.5" ry="3.2" className="pet-eye" /><ellipse cx="39.5" cy="29" rx="2.5" ry="3.2" className="pet-eye" /></g>
        )}
        {mood === "worried" && <path className="pet-smile" d="m20 23.6 7-3M44 23.6l-7-3" />}
        {mood === "normal" && <path className="pet-smile" d="M26 37c1.6 2.2 3.6 3.3 6 3.3s4.4-1.1 6-3.3" />}
        {mood === "worried" && <path className="pet-smile" d="M26.5 40c1.4-2.3 3.2-3.4 5.5-3.4s4.1 1.1 5.5 3.4" />}
        {mood === "happy" && <path className="pet-grin" d="M24.5 35h15c-.6 4.6-3.4 7-7.5 7s-6.9-2.4-7.5-7Z" />}
        <path className="pet-cheek" d="M16.8 35.5h3.4m23.6 0h3.4" />
        <g transform={mood === "normal" ? undefined : "translate(6.4 14) scale(.8)"}>
          <path className="pet-curve" d="m23 48 5-4 4 2.8 8-9" />
          <circle className="pet-curve-dot" cx="40" cy="37.8" r="1.8" />
        </g>
      </svg>
    </span>
  );
}
