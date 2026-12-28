import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";

import CategoryIcon from "../components/CategoryIcon";
import { CountUp, SlideIn, TabIndicator } from "../components/Motion";
import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import TrendChart from "../components/TrendChart";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import { getBalanceSeries } from "../lib/balance";
import { formatCategory, getCategoryGroup } from "../lib/categories";
import type { CategoryBudget, SavingsGoal } from "../types/financial";
import type { Summary, Transaction } from "../types/transaction";

type MonthlyReport = {
  key: string;
  label: string;
  income: number;
  expenses: number;
};

type CategoryReport = {
  name: string;
  amount: number;
};
type ChartMode = "balance" | "flow";
type OverviewMode = "yearly" | "monthly" | "weekly";

const monthNames = [
  "Jan",
  "Feb",
  "Mar",
  "Apr",
  "May",
  "Jun",
  "Jul",
  "Aug",
  "Sep",
  "Oct",
  "Nov",
  "Dec",
];
const fullMonthNames = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

function formatAmount(amount: number) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(Number.isFinite(amount) ? amount : 0);
}

const shortAmount = new Intl.NumberFormat("en-US", { minimumFractionDigits: 2, trailingZeroDisplay: "stripIfInteger" });

async function fetchJson<T>(url: string): Promise<T> {
  const response = await fetch(url, {
    headers: { Authorization: `Bearer ${getToken()}` },
  });

  const data = await response.json();

  if (!response.ok) {
    throw new Error(
      typeof data.detail === "string"
        ? data.detail
        : "Could not load dashboard data.",
    );
  }

  return data as T;
}

function getMonthlyReport(
  transactions: Transaction[],
  year: number,
): MonthlyReport[] {
  const months = monthNames.map((label, index) => ({
    key: `${year}-${String(index + 1).padStart(2, "0")}`,
    label,
    income: 0,
    expenses: 0,
  }));

  const monthsByKey = new Map(months.map((month) => [month.key, month]));

  for (const transaction of transactions) {
    const month = monthsByKey.get(transaction.transaction_date.slice(0, 7));
    const amount = Number(transaction.amount);

    if (!month || !Number.isFinite(amount)) continue;

    if (transaction.type === "income") {
      month.income += amount;
    } else {
      month.expenses += amount;
    }
  }

  return months;
}

function getDailyReport(
  transactions: Transaction[],
  year: number,
  month: number,
): MonthlyReport[] {
  const monthNumber = String(month + 1).padStart(2, "0");
  const monthPrefix = `${year}-${monthNumber}`;
  const dayCount = new Date(year, month + 1, 0).getDate();
  const days = Array.from({ length: dayCount }, (_, index) => {
    const day = String(index + 1).padStart(2, "0");
    return { key: `${monthPrefix}-${day}`, label: day, income: 0, expenses: 0 };
  });
  const daysByKey = new Map(days.map((day) => [day.key, day]));

  for (const transaction of transactions) {
    const day = daysByKey.get(transaction.transaction_date);
    const amount = Number(transaction.amount);
    if (!day || !Number.isFinite(amount)) continue;
    if (transaction.type === "income") day.income += amount;
    else day.expenses += amount;
  }

  return days;
}

function toLocalDateKey(date: Date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getCurrentWeekStart() {
  const date = new Date();
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return toLocalDateKey(date);
}

function getWeeklyReport(transactions: Transaction[], weekStart: string): MonthlyReport[] {
  const [year, month, day] = weekStart.split("-").map(Number);
  const days = Array.from({ length: 7 }, (_, index) => {
    const date = new Date(year, month - 1, day + index);
    return {
      key: toLocalDateKey(date),
      label: new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(date),
      income: 0,
      expenses: 0,
    };
  });
  const daysByKey = new Map(days.map((item) => [item.key, item]));

  for (const transaction of transactions) {
    const reportDay = daysByKey.get(transaction.transaction_date);
    const amount = Number(transaction.amount);
    if (!reportDay || !Number.isFinite(amount)) continue;
    if (transaction.type === "income") reportDay.income += amount;
    else reportDay.expenses += amount;
  }
  return days;
}

function shiftWeek(weekStart: string, amount: number) {
  const [year, month, day] = weekStart.split("-").map(Number);
  const date = new Date(year, month - 1, day + amount * 7);
  return toLocalDateKey(date);
}

function shiftDate(dateKey: string, amount: number) {
  const [year, month, day] = dateKey.split("-").map(Number);
  return toLocalDateKey(new Date(year, month - 1, day + amount));
}

function AmountBar({ label, amount, target, isLimit = false }: { label: string; amount: number; target: number; isLimit?: boolean }) {
  const over = isLimit && target > 0 && amount > target;
  return (
    <div>
      <div className="flex items-baseline justify-between gap-3 text-base text-text">
        <span className="min-w-0 truncate">{label}</span>
        <span className={`shrink-0 tabular-nums ${over ? "font-semibold text-cashflow-expense" : ""}`}>{over && <span className="sr-only">Over limit: </span>}{shortAmount.format(amount)} / {shortAmount.format(target)}</span>
      </div>
      <div className="mt-2 h-2 overflow-hidden rounded-full bg-border/60"><div className={`h-full rounded-full ${over ? "bg-cashflow-expense" : "accent-mark bg-accent"}`} style={{ width: `${target > 0 ? Math.min(100, amount / target * 100) : 0}%` }} /></div>
    </div>
  );
}

function formatDay(dateKey: string) {
  const isThisYear = dateKey.startsWith(String(new Date().getFullYear()));
  return new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: isThisYear ? undefined : "numeric" }).format(new Date(`${dateKey}T12:00:00`));
}

function formatWeekRange(start: string) {
  const end = shiftDate(start, 6);
  return `${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(`${start}T12:00:00`))} – ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric", year: "numeric" }).format(new Date(`${end}T12:00:00`))}`;
}

function getExpenseCategories(
  transactions: Transaction[],
  year: number,
  month?: number,
  dateRange?: { start: string; end: string },
): CategoryReport[] {
  const totals = new Map<string, number>();

  for (const transaction of transactions) {
    const date = transaction.transaction_date;
    const inPeriod = dateRange
      ? date >= dateRange.start && date <= dateRange.end
      : date.startsWith(month === undefined
        ? String(year)
        : `${year}-${String(month + 1).padStart(2, "0")}`);
    if (transaction.type !== "expense" || !inPeriod) {
      continue;
    }

    const amount = Number(transaction.amount);
    if (!Number.isFinite(amount)) continue;

    const categoryGroup = getCategoryGroup(transaction.category);
    totals.set(categoryGroup, (totals.get(categoryGroup) ?? 0) + amount);
  }

  const sortedCategories = Array.from(totals.entries()).sort(
    (a, b) => b[1] - a[1],
  );

  const categories = sortedCategories
    .slice(0, 5)
    .map(([name, amount]) => ({
      name,
      amount,
    }));

  const otherAmount = sortedCategories
    .slice(5)
    .reduce((total, [, amount]) => total + amount, 0);

  if (otherAmount > 0) {
    categories.push({
      name: "Other",
      amount: otherAmount,
    });
  }

  return categories;
}

export default function DashboardPage() {
  const navigate = useNavigate();
  const [summary, setSummary] = useState<Summary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [goals, setGoals] = useState<SavingsGoal[]>([]);
  const [budgets, setBudgets] = useState<CategoryBudget[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);
  const [selectedYear, setSelectedYear] = useState(() => new Date().getFullYear());
  const [selectedMonth, setSelectedMonth] = useState(() => new Date().getMonth());
  const [overviewMode, setOverviewMode] = useState<OverviewMode>("yearly");
  const [weekStart, setWeekStart] = useState(getCurrentWeekStart);
  const [selectedDay, setSelectedDay] = useState<string | null>(null);
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [chartMode, setChartMode] = useState<ChartMode>("balance");

  useEffect(() => {
    let active = true;
    async function loadDashboard() {
      setLoading(true);
      setLoadError("");
      try {
        const [summaryData, transactionsData, goalsData, budgetsData] = await Promise.all([
          fetchJson<Summary>(`${API_URL}/api/v1/dashboard/summary`),
          fetchJson<Transaction[]>(`${API_URL}/api/v1/transactions`),
          fetchJson<SavingsGoal[]>(`${API_URL}/api/v1/goals`),
          fetchJson<CategoryBudget[]>(`${API_URL}/api/v1/budgets`),
        ]);

        if (!active) return;
        setSummary(summaryData);
        setTransactions(transactionsData);
        setGoals(goalsData);
        setBudgets(budgetsData);
      } catch (err) {
        if (active) setLoadError(err instanceof Error ? err.message : "Could not load the dashboard.");
      } finally {
        if (active) setLoading(false);
      }
    }

    void loadDashboard();
    return () => { active = false; };
  }, [reloadKey]);

  const today = toLocalDateKey(new Date());
  const years = Array.from(
    new Set(
      transactions
        .map((transaction) => Number(transaction.transaction_date.slice(0, 4)))
        .filter(Number.isFinite),
    ),
  ).sort((a, b) => b - a);

  const currentYear = new Date().getFullYear();
  const recentYears = Array.from({ length: 6 }, (_, index) => currentYear - index);
  const reportYears = Array.from(new Set([...years, ...recentYears])).sort(
    (a, b) => b - a,
  );
  const reportYear = selectedYear;
  const yearlyReport = getMonthlyReport(transactions, reportYear);
  const monthlyDailyReport = getDailyReport(transactions, reportYear, selectedMonth);
  const weeklyReport = getWeeklyReport(transactions, weekStart);
  const chartReport = overviewMode === "yearly"
    ? yearlyReport
    : overviewMode === "monthly"
      ? monthlyDailyReport
      : weeklyReport;
  const weeklyIncome = weeklyReport.reduce((total, day) => total + day.income, 0);
  const weeklyExpenses = weeklyReport.reduce((total, day) => total + day.expenses, 0);
  const selectedReport = overviewMode === "weekly" ? weeklyReport.find((day) => day.key === selectedDay) : undefined;
  const expenseCategories = getExpenseCategories(
    transactions,
    reportYear,
    overviewMode === "monthly" ? selectedMonth : undefined,
    overviewMode === "weekly"
      ? { start: selectedReport?.key ?? weekStart, end: selectedReport?.key ?? weeklyReport[6].key }
      : undefined,
  );

  const yearIncome = yearlyReport.reduce(
    (total, month) => total + month.income,
    0,
  );
  const yearExpenses = yearlyReport.reduce(
    (total, month) => total + month.expenses,
    0,
  );

  const overviewIncome = overviewMode === "yearly"
    ? yearIncome
    : overviewMode === "monthly"
      ? yearlyReport[selectedMonth]?.income ?? 0
      : selectedReport?.income ?? weeklyIncome;
  const overviewExpenses = overviewMode === "yearly"
    ? yearExpenses
    : overviewMode === "monthly"
      ? yearlyReport[selectedMonth]?.expenses ?? 0
      : selectedReport?.expenses ?? weeklyExpenses;
  const totalCategoryExpenses = expenseCategories.reduce(
    (total, category) => total + category.amount,
    0,
  );

  const weekRangeLabel = formatWeekRange(weekStart);
  const weekOptions = Array.from({ length: 15 }, (_, index) => shiftWeek(weekStart, index - 7));
  const periodLabel = overviewMode === "yearly"
    ? String(reportYear)
    : overviewMode === "monthly"
      ? `${fullMonthNames[selectedMonth]} ${reportYear}`
      : weekRangeLabel;
  const periodOrder = [
    ["yearly", "monthly", "weekly"].indexOf(overviewMode),
    overviewMode === "yearly" ? reportYear : overviewMode === "monthly" ? reportYear * 12 + selectedMonth : Date.parse(weekStart),
  ];
  const spendingLabel = selectedReport
    ? new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${selectedReport.key}T12:00:00`))
    : periodLabel;
  // Yearly has one point per day, so the tooltip shows the real balance for each date.
  const balanceDays = chartReport.flatMap((slot, index) => {
    if (slot.key.length > 7) return [{ key: slot.key, x: (index + 0.5) / chartReport.length }];
    const dayCount = new Date(Number(slot.key.slice(0, 4)), Number(slot.key.slice(5)), 0).getDate();
    return Array.from({ length: dayCount }, (_, day) => ({
      key: `${slot.key}-${String(day + 1).padStart(2, "0")}`,
      x: (index + (day + 0.5) / dayCount) / chartReport.length,
    }));
  });
  const balanceSeries = getBalanceSeries(transactions, balanceDays.map((day) => day.key), today);
  const lastBalance = balanceSeries.at(-1);
  const isPastPeriod = lastBalance !== undefined && lastBalance.key !== today;
  const shownBalance = lastBalance?.balance ?? Number(summary?.balance ?? 0);
  const flowPoints = chartReport
    .map((slot, index) => ({ ...slot, x: (index + 0.5) / chartReport.length }))
    .filter((slot) => slot.key <= today.slice(0, slot.key.length) || slot.income > 0 || slot.expenses > 0);
  const selectedDayExpenses = transactions
    .filter((transaction) => transaction.type === "expense" && transaction.transaction_date === selectedReport?.key)
    .sort((a, b) => Number(b.amount) - Number(a.amount));
  const toggleDay = (index: number) => setSelectedDay((day) => day === weeklyReport[index].key ? null : weeklyReport[index].key);
  const chartLabels = chartReport
    .map((slot, index) => ({ x: (index + 0.5) / chartReport.length, text: slot.label }))
    .filter((_, index) => overviewMode !== "monthly" || index === 0 || (index + 1) % 5 === 0);

  const categoryShares = expenseCategories.map((category, index) => ({
    ...category,
    share: totalCategoryExpenses > 0 ? category.amount / totalCategoryExpenses : 0,
    color: `color-mix(in srgb, var(--color-category-end) ${index / Math.max(1, expenseCategories.length - 1) * 100}%, var(--color-accent))`,
  }));

  return (
    <PageLayout
      title="Dashboard"
      actions={<Link to="/transactions?new=1" className="flex-1 whitespace-nowrap rounded-xl bg-accent px-3 py-[11px] text-center text-sm font-semibold text-white transition hover:opacity-85 sm:flex-none sm:px-4">Add transaction</Link>}
    >
      {loading && <PageState kind="loading" title="Loading your dashboard" message="Gathering your latest totals and activity…" />}

      {!loading && loadError && (
        <PageState
          kind="error"
          title="Your dashboard could not be loaded"
          message={loadError}
          actionLabel="Try again"
          onAction={() => setReloadKey((current) => current + 1)}
        />
      )}

      {!loading && !loadError && summary && (
        <>
          <section className={`relative mb-5 ${periodMenuOpen ? "z-[90]" : "z-10"}`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="tab-group inline-flex flex-wrap rounded-xl bg-surface p-1">
                <TabIndicator className="rounded-lg bg-background" />
                {(["yearly", "monthly", "weekly"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={overviewMode === mode}
                    onClick={() => { setOverviewMode(mode); setSelectedDay(null); setPeriodMenuOpen(false); }}
                    className={`cursor-pointer rounded-lg px-3 py-2 text-sm font-semibold capitalize text-text transition sm:px-4 ${overviewMode === mode ? "bg-background" : "hover:bg-background/60"}`}
                  >
                    {mode}
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {overviewMode === "weekly" && <button type="button" aria-label="Previous week" onClick={() => { setWeekStart((value) => shiftWeek(value, -1)); setSelectedDay(null); setPeriodMenuOpen(false); }} className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface text-muted transition hover:border-accent/60 hover:text-accent">‹</button>}
                {(overviewMode === "yearly" || overviewMode === "monthly") && (
                  <div className={`group relative ${periodMenuOpen ? "z-[100]" : "z-10"}`} onMouseEnter={() => setPeriodMenuOpen(true)} onMouseLeave={() => setPeriodMenuOpen(false)}>
                    <button type="button" aria-expanded={periodMenuOpen} aria-haspopup="listbox" onClick={() => setPeriodMenuOpen((open) => !open)} className="flex min-w-32 max-w-[calc(100vw-2rem)] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text shadow-sm transition hover:border-accent/60">
                      {overviewMode === "yearly" ? reportYear : fullMonthNames[selectedMonth]}
                      <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`size-4 shrink-0 text-muted transition-transform ${periodMenuOpen ? "rotate-180" : ""}`}><path d="m5 7.5 5 5 5-5" /></svg>
                    </button>
                    {periodMenuOpen && <div role="listbox" aria-label={overviewMode === "yearly" ? "Choose year" : "Choose month"} className="themed-scrollbar absolute right-0 top-full z-[110] grid max-h-72 min-w-40 max-w-[calc(100vw-2rem)] grid-cols-1 gap-1 overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-2xl shadow-black/30">
                      {overviewMode === "yearly"
                        ? reportYears.map((year) => <button key={year} type="button" role="option" aria-selected={reportYear === year} onClick={() => { setSelectedYear(year); setPeriodMenuOpen(false); }} className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm transition ${reportYear === year ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}>{year}</button>)
                        : fullMonthNames.map((month, index) => <button key={month} type="button" role="option" aria-selected={selectedMonth === index} onClick={() => { setSelectedMonth(index); setPeriodMenuOpen(false); }} className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm transition ${selectedMonth === index ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}>{month}</button>)}
                    </div>}
                  </div>
                )}
                {overviewMode === "weekly" && <div className={`group relative ${periodMenuOpen ? "z-[100]" : "z-10"}`} onMouseLeave={() => setPeriodMenuOpen(false)}>
                  <button type="button" aria-expanded={periodMenuOpen} aria-haspopup="listbox" onClick={() => setPeriodMenuOpen((open) => !open)} className="flex min-w-40 max-w-[calc(100vw-2rem)] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text shadow-sm transition hover:border-accent/60">
                    {weekRangeLabel}
                    <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={`size-4 shrink-0 text-muted transition-transform ${periodMenuOpen ? "rotate-180" : ""}`}><path d="m5 7.5 5 5 5-5" /></svg>
                  </button>
                  {periodMenuOpen && (
                    <div role="listbox" aria-label="Choose a week" className="themed-scrollbar absolute right-0 top-full z-[110] grid max-h-72 min-w-56 max-w-[calc(100vw-2rem)] grid-cols-1 gap-1 overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-2xl shadow-black/30">
                      {weekOptions.map((start) => <button key={start} type="button" role="option" aria-selected={weekStart === start} onClick={() => { setWeekStart(start); setSelectedDay(null); setPeriodMenuOpen(false); }} className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm transition ${weekStart === start ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}>Week of {formatWeekRange(start)}</button>)}
                    </div>
                  )}
                </div>}
                {overviewMode === "weekly" && <button type="button" aria-label="Next week" onClick={() => { setWeekStart((value) => shiftWeek(value, 1)); setSelectedDay(null); setPeriodMenuOpen(false); }} className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface text-muted transition hover:border-accent/60 hover:text-accent">›</button>}
              </div>
            </div>

          </section>

          <section className="grid gap-5 lg:grid-cols-[minmax(0,7fr)_minmax(18rem,4fr)]">
            <article className={`min-w-0 rounded-3xl p-5 sm:p-7 ${chartMode === "balance" ? "dashboard-balance-card" : "dashboard-flow-card"}`}>
              <div className="tab-group flex flex-wrap gap-2" role="group" aria-label="Chart type">
                <TabIndicator className="dashboard-chart-indicator rounded-xl" />
                {([["balance", "Balance"], ["flow", "Income and expenses"]] as const).map(([mode, label]) => (
                  <button key={mode} type="button" aria-pressed={chartMode === mode} onClick={() => setChartMode(mode)} className="dashboard-chart-tab cursor-pointer rounded-xl px-4 py-2.5 text-sm font-semibold">{label}</button>
                ))}
              </div>
              <div className="mt-5 flex flex-wrap items-start justify-between gap-x-6 gap-y-3">
                <div>
                  <p className="dashboard-card-label text-base">{isPastPeriod ? `Balance at the end of ${periodLabel}` : "Total balance"}</p>
                  <p className="text-4xl font-semibold tracking-tight tabular-nums sm:text-5xl"><CountUp value={shownBalance} format={formatAmount} /></p>
                  {!isPastPeriod && transactions.some((transaction) => transaction.transaction_date > today) && <p className="dashboard-card-label mt-1.5 text-sm">Includes transactions dated after today</p>}
                </div>
                <dl className="flex gap-6 sm:text-right">
                  <div><dt className="dashboard-card-label text-base">Income</dt><dd className={`text-base font-semibold tabular-nums ${chartMode === "flow" ? "text-cashflow-income" : ""}`}><CountUp value={overviewIncome} format={formatAmount} /></dd></div>
                  <div><dt className="dashboard-card-label text-base">Expenses</dt><dd className={`text-base font-semibold tabular-nums ${chartMode === "flow" ? "text-cashflow-expense" : ""}`}><CountUp value={overviewExpenses} format={formatAmount} /></dd></div>
                </dl>
              </div>
              <SlideIn order={[chartMode === "balance" ? 0 : 1, ...periodOrder]}>
                {chartMode === "balance" ? (
                  <TrendChart
                    key={`balance-${periodLabel}`}
                    xs={balanceDays.slice(0, balanceSeries.length).map((day) => day.x)}
                    lines={[{ color: "currentColor", values: balanceSeries.map((point) => point.balance) }]}
                    labels={chartLabels}
                    ariaLabel={`Balance for ${periodLabel}`}
                    emptyMessage={`No balance history for ${periodLabel} yet`}
                    slots={chartReport.length}
                    axisFormat={overviewMode === "weekly" ? formatAmount : undefined}
                    highlight={selectedReport ? weeklyReport.indexOf(selectedReport) : undefined}
                    onSelect={overviewMode === "weekly" ? toggleDay : undefined}
                    describe={(index) => ({ title: formatDay(balanceSeries[index].key), value: formatAmount(balanceSeries[index].balance), note: overviewMode === "weekly" ? `spent ${formatAmount(chartReport[index].expenses)}` : undefined })}
                  />
                ) : (
                  <TrendChart
                    key={`flow-${periodLabel}`}
                    xs={flowPoints.map((point) => point.x)}
                    slots={chartReport.length}
                    lines={[
                      { color: "var(--color-income)", values: flowPoints.map((point) => point.income) },
                      { color: "var(--color-expense)", dashed: true, values: flowPoints.map((point) => point.expenses) },
                    ]}
                    labels={chartLabels}
                    ariaLabel={`Income and expenses for ${periodLabel}`}
                    emptyMessage={`No transaction data for ${periodLabel}`}
                    highlight={selectedReport ? weeklyReport.indexOf(selectedReport) : undefined}
                    onSelect={overviewMode === "weekly" ? toggleDay : undefined}
                    describe={(index) => ({ title: overviewMode === "yearly" ? flowPoints[index].label : formatDay(flowPoints[index].key), value: `+${formatAmount(flowPoints[index].income)} / −${formatAmount(flowPoints[index].expenses)}` })}
                  />
                )}
                {overviewMode === "weekly" && (
                  <div className="mt-5 border-t border-current/20 pt-4">
                    <p className="flex flex-wrap items-baseline justify-between gap-x-4 text-base"><span>{selectedReport ? "Spent on" : "Spent"} {spendingLabel}</span><strong className="text-xl font-semibold tabular-nums"><CountUp value={overviewExpenses} format={formatAmount} /></strong></p>
                    <p className="dashboard-card-label mt-1 text-sm">{!selectedReport ? "Select a day to see what you spent" : selectedDayExpenses.length === 0 ? "No expenses on this day" : selectedDayExpenses.slice(0, 3).map((transaction) => `${transaction.description || formatCategory(transaction.category)} ${formatAmount(Number(transaction.amount))}`).join(" · ")}{selectedDayExpenses.length > 3 && ` · +${selectedDayExpenses.length - 3} more`}</p>
                  </div>
                )}
              </SlideIn>
            </article>

            <article className="min-w-0 rounded-3xl bg-surface p-5 sm:p-7">
              <h2 className="text-xl font-semibold text-text">Spending by category</h2>
              <SlideIn order={periodOrder}>
                {expenseCategories.length === 0 ? <PageState kind="empty" title="No category spending yet" message={`No expenses were recorded for ${spendingLabel}.`} compact className="mt-4" /> : <>
                  <p className="mt-3 text-4xl font-semibold tracking-tight tabular-nums text-text"><CountUp value={totalCategoryExpenses} format={formatAmount} /></p>
                  <div aria-hidden="true" className="mt-5 flex h-4 gap-0.5 overflow-hidden rounded-full">
                    {categoryShares.map((category) => <span key={category.name} className="min-w-1" style={{ flex: `${category.share} 1 0%`, backgroundColor: category.color }} />)}
                  </div>
                  <ul className="mt-6 space-y-3.5">
                    {categoryShares.map((category) => <li key={category.name} className="flex items-center gap-3 text-base text-text"><i aria-hidden="true" className="size-3 shrink-0 rounded-full" style={{ backgroundColor: category.color }} /><span className="min-w-0 flex-1 truncate">{category.name}</span><span className="shrink-0 tabular-nums text-muted">{category.share < 0.01 ? "<1" : Math.round(category.share * 100)}%</span><span className="min-w-20 shrink-0 text-right font-semibold tabular-nums">{formatAmount(category.amount)}</span></li>)}
                  </ul>
                </>}
              </SlideIn>
            </article>

            <article className="min-w-0 self-start rounded-3xl bg-surface p-5 sm:p-7">
              <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold text-text">Recent transactions</h2><Link to="/transactions" className="text-base text-accent hover:underline">View all</Link></div>
              {transactions.length === 0 ? <PageState kind="empty" title="No recent transactions" message="Add a transaction and it will appear in your activity feed." compact className="mt-4" /> : <ul className="mt-2 divide-y divide-border">
                {[...transactions].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.id - a.id).slice(0, 5).map((transaction) => (
                  <li key={transaction.id} className="flex items-center gap-4 py-3.5">
                    <CategoryIcon transaction={transaction} />
                    <div className="min-w-0 flex-1"><p className="truncate text-base font-medium text-text">{transaction.description || formatCategory(transaction.category)}</p><p className="truncate text-sm text-muted">{formatCategory(transaction.category)} · {formatDay(transaction.transaction_date)}</p></div>
                    <span className={`shrink-0 text-base font-semibold tabular-nums ${transaction.type === "income" ? "text-cashflow-income" : "text-cashflow-expense"}`}>{transaction.type === "income" ? "+" : "−"}{formatAmount(Number(transaction.amount))}</span>
                  </li>
                ))}
              </ul>}
            </article>

            <article className="min-w-0 self-start rounded-3xl bg-surface p-5 sm:p-7">
              <div className="flex items-center justify-between gap-3"><h2 className="text-xl font-semibold text-text">Monthly budget</h2>{budgets.length > 0 && <Link to="/goals" aria-label="View all budgets" className="text-base text-accent hover:underline">View all</Link>}</div>
              {budgets.length === 0 ? <PageState kind="empty" title="No budgets yet" message="Set a monthly category limit to track spending here." actionLabel="Set a budget" onAction={() => navigate("/goals")} compact className="mt-4" /> : <div className="mt-3 space-y-5">
                {budgets.slice(0, 3).map((budget) => <AmountBar key={budget.id} label={`${formatCategory(budget.category)}${budget.is_shared ? ` · ${budget.group_name}` : ""}`} amount={Number(budget.spent_amount) || 0} target={Number(budget.monthly_limit) || 0} isLimit />)}
              </div>}
              <div className="mt-9 flex items-center justify-between gap-3"><h2 className="text-xl font-semibold text-text">{goals.length > 1 ? "Savings goals" : "Savings goal"}</h2>{goals.length > 0 && <Link to="/goals" aria-label="View all savings goals" className="text-base text-accent hover:underline">View all</Link>}</div>
              {goals.length === 0 ? <PageState kind="empty" title="No savings goals yet" message="Create a goal and track your progress here." actionLabel="Add a goal" onAction={() => navigate("/goals")} compact className="mt-4" /> : <div className="mt-3 space-y-5">
                {goals.slice(0, 3).map((goal) => <AmountBar key={goal.id} label={goal.title} amount={Number(goal.current_amount) || 0} target={Number(goal.target_amount) || 0} />)}
              </div>}
            </article>
          </section>
        </>
      )}
    </PageLayout>
  );
}

