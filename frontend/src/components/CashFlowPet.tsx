import { Fragment, useCallback, useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router";

import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";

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
type PetAnswer = { text: string; action?: PetAction };
type PetExchange = { id: number; label: string; answer?: PetAnswer };
type PetQuestion = "spending" | "goals" | "groups" | "tip";
type Insight = { title: string; message: string; action: string; to: string };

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
  const topCategory = [...byCategory.entries()].sort((a, b) => b[1] - a[1])[0];
  return { spent, income, expenseCount, topCategory };
}

function isGroupComplete(group: PetGroup) {
  return group.group_type === "savings" && toNumber(group.total_contributed) >= toNumber(group.target_amount);
}

function isGroupOverLimit(group: PetGroup) {
  return group.group_type === "spending" && toNumber(group.current_period_spending) > toNumber(group.target_amount);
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
    const over = toNumber(overGroup.current_period_spending) - toNumber(overGroup.target_amount);
    return {
      title: "A group limit needs a look",
      message: `“${overGroup.name}” is over its limit by ${currency(over)}. Open shared plans to see where the money went.`,
      action: "Open shared plans",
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

  if (completedGroup) {
    return {
      title: "A shared goal is complete",
      message: `“${completedGroup.name}” reached ${currency(toNumber(completedGroup.target_amount))}. Great work — start a new goal or celebrate with the group.`,
      action: "View shared plans",
      to: "/goals",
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

export default function CashFlowPet() {
  const [open, setOpen] = useState(false);
  const [data, setData] = useState<PetData | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);
  const [exchanges, setExchanges] = useState<PetExchange[]>([]);
  const [pendingId, setPendingId] = useState<number | null>(null);
  const [retryKey, setRetryKey] = useState(0);
  const { pathname } = useLocation();
  const logRef = useRef<HTMLDivElement | null>(null);
  const exchangeId = useRef(1);
  const timersRef = useRef<number[]>([]);
  const loadedOnce = useRef(false);
  const loadedAt = useRef(0);

  const loadData = useCallback(async (signal: AbortSignal) => {
    setLoading(true);
    setLoadFailed(false);
    try {
      const [transactions, goals, groups] = await Promise.allSettled([
        petFetch<PetTransaction[]>("/transactions", signal),
        petFetch<PetGoal[]>("/goals", signal),
        petFetch<PetGroup[]>("/social/groups", signal),
      ]);
      if (signal.aborted) return;
      if (transactions.status === "rejected" && goals.status === "rejected" && groups.status === "rejected") {
        throw new Error("Could not load your data.");
      }
      setData({
        transactions: transactions.status === "fulfilled" ? transactions.value : [],
        goals: goals.status === "fulfilled" ? goals.value : [],
        groups: groups.status === "fulfilled" ? groups.value : [],
      });
      loadedOnce.current = true;
      loadedAt.current = Date.now();
    } catch {
      if (!signal.aborted) setLoadFailed(true);
    } finally {
      if (!signal.aborted) setLoading(false);
    }
  }, []);

  useEffect(() => {
    if (!open) return;
    const controller = new AbortController();
    const stale = Date.now() - loadedAt.current > 20_000;
    if (!loadedOnce.current || stale) void loadData(controller.signal);
    return () => controller.abort();
  }, [open, retryKey, loadData]);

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
  const showTyping = loading && !data && !loadFailed;
  const chips: { question: PetQuestion; label: string }[] = [
    { question: "spending", label: "Spent this month?" },
    { question: "goals", label: "My goals" },
    { question: "groups", label: "Shared groups" },
    { question: "tip", label: "Give me a tip" },
  ];

  return (
    <div className="cashflow-pet fixed bottom-5 right-5 z-40 sm:bottom-7 sm:right-7">
      {open && (
        <section
          className="pet-popover mb-3 w-[min(21.5rem,calc(100vw-2.5rem))] rounded-2xl border border-border bg-surface p-4 shadow-2xl"
          role="dialog"
          aria-modal="false"
          aria-labelledby="pet-title"
        >
          <div className="flex items-center gap-3">
            <PetCharacter className="pet-popover-character" />
            <div className="min-w-0 flex-1">
              <div className="flex items-center gap-2">
                <h2 id="pet-title" className="text-sm font-bold text-text">Flow</h2>
                <span className="size-1.5 rounded-full bg-chart-3" aria-label="Online" />
              </div>
              <p className="mt-0.5 text-[11px] text-muted">Ask me about your money</p>
            </div>
            <button
              type="button"
              aria-label="Close Flow companion"
              onClick={() => setOpen(false)}
              className="flex size-7 shrink-0 cursor-pointer items-center justify-center rounded-lg text-muted transition hover:bg-background hover:text-text"
            >
              ×
            </button>
          </div>

          <div ref={logRef} className="pet-chat-log themed-scrollbar mt-3" aria-live="polite">
            {showTyping ? (
              <div className="pet-bubble pet-bubble-flow"><TypingDots /></div>
            ) : (
              <div className="pet-bubble pet-bubble-flow">
                <p className="pet-insight-title">{insight.title}</p>
                <p>{insight.message}</p>
                <Link to={insight.to} onClick={() => setOpen(false)} className="pet-answer-link">
                  {insight.action}
                  <ArrowIcon />
                </Link>
              </div>
            )}

            {exchanges.map((exchange) => (
              <Fragment key={exchange.id}>
                <div className="pet-bubble pet-bubble-user">{exchange.label}</div>
                {exchange.answer ? (
                  <div className="pet-bubble pet-bubble-flow">
                    <p>{exchange.answer.text}</p>
                    {exchange.answer.action && (
                      <Link to={exchange.answer.action.to} onClick={() => setOpen(false)} className="pet-answer-link">
                        {exchange.answer.action.label}
                        <ArrowIcon />
                      </Link>
                    )}
                  </div>
                ) : (
                  <div className="pet-bubble pet-bubble-flow"><TypingDots /></div>
                )}
              </Fragment>
            ))}
          </div>

          <div className="pet-chips mt-3">
            {chips.map((chip) => (
              <button
                key={chip.question}
                type="button"
                disabled={pendingId !== null || showTyping}
                onClick={() => ask(chip.question, chip.label)}
                className="pet-chip"
              >
                {chip.label}
              </button>
            ))}
            {loadFailed && (
              <button type="button" onClick={() => setRetryKey((value) => value + 1)} className="pet-chip pet-chip-retry">
                Try again
              </button>
            )}
          </div>
        </section>
      )}

      <button
        type="button"
        aria-label={open ? "Close Flow companion" : "Open Flow companion"}
        aria-expanded={open}
        onClick={() => setOpen((current) => !current)}
        className={`pet-trigger group/pet flex cursor-pointer items-center gap-2 rounded-full border border-border bg-surface/95 p-1.5 pr-3 text-left shadow-xl backdrop-blur-xl ${open ? "is-open" : ""}`}
      >
        <PetCharacter className="pet-trigger-character" />
        <span className="text-xs font-bold text-text">Flow</span>
        <span className="pet-trigger-dot size-1.5 rounded-full bg-chart-3" aria-hidden="true" />
      </button>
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

function PetCharacter({ className = "" }: { className?: string }) {
  return (
    <span className={`pet-character ${className}`} aria-hidden="true">
      <svg viewBox="0 0 64 64" fill="none" className="size-full">
        <path className="pet-body" d="M32 7c13.4 0 23 9.7 23 22.4v7.2C55 49.2 45.3 57 32 57S9 49.2 9 36.6v-7.2C9 16.7 18.6 7 32 7Z" />
        <path className="pet-fin" d="M24 9.2 19.5 4l8.8 2.4M40 9.2 44.5 4l-8.8 2.4" />
        <g className="pet-eyes"><ellipse cx="24.5" cy="29" rx="2.5" ry="3.2" className="pet-eye" /><ellipse cx="39.5" cy="29" rx="2.5" ry="3.2" className="pet-eye" /></g>
        <path className="pet-smile" d="M26 37c1.6 2.2 3.6 3.3 6 3.3s4.4-1.1 6-3.3" />
        <path className="pet-cheek" d="M16.8 35.5h3.4m23.6 0h3.4" />
        <path className="pet-curve" d="m23 48 5-4 4 2.8 8-9" />
        <circle className="pet-curve-dot" cx="40" cy="37.8" r="1.8" />
      </svg>
    </span>
  );
}
