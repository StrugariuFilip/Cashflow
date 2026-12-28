import { useEffect, useState } from "react";
import { Link } from "react-router";

import PageLayout from "../components/PageLayout";
import PageState from "../components/PageState";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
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
  color: string;
};
type OverviewMode = "yearly" | "monthly" | "weekly" | "daily";

const categoryColors = [
  "var(--color-category-1)",
  "var(--color-category-2)",
  "var(--color-category-3)",
  "var(--color-category-4)",
  "var(--color-category-5)",
  "var(--color-category-6)",
];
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

function getCategoryChipStyle(category: string) {
  const group = getCategoryGroup(category);
  const colorByGroup: Record<string, string> = {
    Home: "var(--color-category-1)",
    Food: "var(--color-category-2)",
    Transport: "var(--color-category-3)",
    Personal: "var(--color-category-4)",
    Leisure: "var(--color-category-5)",
    Work: "var(--color-category-6)",
    Investments: "var(--color-category-1)",
    "Rental income": "var(--color-category-3)",
    "Gifts & rewards": "var(--color-category-5)",
    Other: "var(--color-category-6)",
  };
  const color = colorByGroup[group] ?? "var(--color-muted)";
  return {
    color,
    borderColor: `color-mix(in srgb, ${color} 40%, transparent)`,
    backgroundColor: `color-mix(in srgb, ${color} 12%, var(--color-background))`,
  };
}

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

function getSingleDayReport(transactions: Transaction[], dateKey: string): MonthlyReport[] {
  const report: MonthlyReport = {
    key: dateKey,
    label: new Intl.DateTimeFormat("en-US", { weekday: "short" }).format(new Date(`${dateKey}T12:00:00`)),
    income: 0,
    expenses: 0,
  };

  for (const transaction of transactions) {
    if (transaction.transaction_date !== dateKey) continue;
    const amount = Number(transaction.amount);
    if (!Number.isFinite(amount)) continue;
    if (transaction.type === "income") report.income += amount;
    else report.expenses += amount;
  }

  return [report];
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

function getCalendarDates(viewDate: Date) {
  const firstOfMonth = new Date(viewDate.getFullYear(), viewDate.getMonth(), 1);
  const mondayOffset = (firstOfMonth.getDay() + 6) % 7;
  return Array.from({ length: 42 }, (_, index) =>
    toLocalDateKey(new Date(viewDate.getFullYear(), viewDate.getMonth(), 1 - mondayOffset + index)),
  );
}

function Legend({ color, label }: { color: string; label: string }) {
  return (
    <span className="flex items-center gap-2 text-muted">
      <span className="size-2.5 rounded-full" style={{ backgroundColor: color }} />
      {label}
    </span>
  );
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
    .map(([name, amount], index) => ({
      name,
      amount,
      color: categoryColors[index % categoryColors.length],
    }));

  const otherAmount = sortedCategories
    .slice(5)
    .reduce((total, [, amount]) => total + amount, 0);

  if (otherAmount > 0) {
    categories.push({
      name: "Other",
      amount: otherAmount,
      color: categoryColors[5],
    });
  }

  return categories;
}

function donutSlicePath(startPercent: number, percentage: number) {
  const outerRadius = 82;
  const startAngle = (startPercent * 3.6 - 90) * (Math.PI / 180);
  const endAngle = ((startPercent + percentage) * 3.6 - 90) * (Math.PI / 180);
  const point = (radius: number, angle: number) => ({
    x: 100 + radius * Math.cos(angle),
    y: 100 + radius * Math.sin(angle),
  });
  const startOuter = point(outerRadius, startAngle);
  const endOuter = point(outerRadius, endAngle);

  if (percentage >= 99.99) {
    const opposite = startAngle + Math.PI;
    const outerMiddle = point(outerRadius, opposite);
    return [
      `M ${startOuter.x} ${startOuter.y}`,
      `A ${outerRadius} ${outerRadius} 0 1 1 ${outerMiddle.x} ${outerMiddle.y}`,
      `A ${outerRadius} ${outerRadius} 0 1 1 ${startOuter.x} ${startOuter.y}`,
      "L 100 100 Z",
    ].join(" ");
  }

  const largeArc = percentage > 50 ? 1 : 0;
  return [
    `M ${startOuter.x} ${startOuter.y}`,
    `A ${outerRadius} ${outerRadius} 0 ${largeArc} 1 ${endOuter.x} ${endOuter.y}`,
    "L 100 100 Z",
  ].join(" ");
}

export default function DashboardPage() {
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
  const [selectedDate, setSelectedDate] = useState(() => toLocalDateKey(new Date()));
  const [calendarMonth, setCalendarMonth] = useState(() => {
    const today = new Date();
    return new Date(today.getFullYear(), today.getMonth(), 1);
  });
  const [periodMenuOpen, setPeriodMenuOpen] = useState(false);
  const [chartZoom, setChartZoom] = useState(1);
  const [hoveredPointKey, setHoveredPointKey] = useState<string | null>(null);
  const [hoveredCategoryName, setHoveredCategoryName] = useState<string | null>(null);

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
  const selectedDayReport = getSingleDayReport(transactions, selectedDate);
  const chartReport = overviewMode === "yearly"
    ? yearlyReport
    : overviewMode === "monthly"
      ? monthlyDailyReport
      : overviewMode === "weekly"
        ? weeklyReport
        : selectedDayReport;
  const hoveredPoint = chartReport.find((point) => point.key === hoveredPointKey);
  const weeklyIncome = weeklyReport.reduce((total, day) => total + day.income, 0);
  const weeklyExpenses = weeklyReport.reduce((total, day) => total + day.expenses, 0);
  const selectedDay = selectedDayReport[0];
  const expenseCategories = getExpenseCategories(
    transactions,
    reportYear,
    overviewMode === "monthly" ? selectedMonth : undefined,
    overviewMode === "weekly"
      ? { start: weekStart, end: weeklyReport[6]?.key ?? shiftWeek(weekStart, 1) }
      : overviewMode === "daily"
        ? { start: selectedDate, end: selectedDate }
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
      : overviewMode === "weekly"
        ? weeklyIncome
        : selectedDay?.income ?? 0;
  const overviewExpenses = overviewMode === "yearly"
    ? yearExpenses
    : overviewMode === "monthly"
      ? yearlyReport[selectedMonth]?.expenses ?? 0
      : overviewMode === "weekly"
        ? weeklyExpenses
        : selectedDay?.expenses ?? 0;
  const maxMonthlyValue = Math.max(
    0,
    ...chartReport.flatMap((point) => [point.income, point.expenses]),
  );
  const chartGap = chartReport.length > 1 ? 550 / (chartReport.length - 1) : 0;
  const chartScaleMax = Math.max(maxMonthlyValue / chartZoom, 1);
  const chartX = (index: number) => 46 + index * chartGap;
  const chartY = (amount: number) => 220 - (amount / chartScaleMax) * 178;
  const chartPath = (key: "income" | "expenses") =>
    chartReport
      .map((point, index) => {
        const x = chartX(index);
        const y = chartY(point[key]);
        return `${index === 0 ? "M" : "L"} ${x.toFixed(1)} ${y.toFixed(1)}`;
      })
      .join(" ");
  const chartAreaPath = (key: "income" | "expenses") => {
    if (chartReport.length === 0) return "";
    const lastX = chartX(chartReport.length - 1);
    const firstX = chartX(0);
    return `${chartPath(key)} L ${lastX.toFixed(1)} 220 L ${firstX.toFixed(1)} 220 Z`;
  };

  const totalCategoryExpenses = expenseCategories.reduce(
    (total, category) => total + category.amount,
    0,
  );

  const weekRangeLabel = formatWeekRange(weekStart);
  const weekOptions = Array.from({ length: 15 }, (_, index) => shiftWeek(weekStart, index - 7));
  const calendarDates = getCalendarDates(calendarMonth);
  const calendarMonthPrefix = `${calendarMonth.getFullYear()}-${String(calendarMonth.getMonth() + 1).padStart(2, "0")}`;
  const selectedDateLabel = new Intl.DateTimeFormat("en-US", { weekday: "short", month: "short", day: "numeric", year: "numeric" }).format(new Date(`${selectedDate}T12:00:00`));
  const periodLabel = overviewMode === "yearly"
    ? String(reportYear)
    : overviewMode === "monthly"
      ? `${fullMonthNames[selectedMonth]} ${reportYear}`
      : overviewMode === "weekly"
        ? weekRangeLabel
        : new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${selectedDate}T12:00:00`));
  const hasOverviewData = overviewIncome > 0 || overviewExpenses > 0;

  let currentPercentage = 0;
  const donutSegments = expenseCategories.map((category) => {
    const percentage = totalCategoryExpenses > 0
      ? (category.amount / totalCategoryExpenses) * 100
      : 0;
    const segment = { ...category, percentage, offset: currentPercentage };
    currentPercentage += percentage;
    return segment;
  });


  return (
    <PageLayout>
      {loading && <PageState kind="loading" title="Loading your dashboard" message="Gathering your latest totals and activity…" className="mt-8" />}

      {!loading && loadError && (
        <PageState
          kind="error"
          title="Your dashboard could not be loaded"
          message={loadError}
          actionLabel="Try again"
          onAction={() => setReloadKey((current) => current + 1)}
          className="mt-8"
        />
      )}

      {!loading && !loadError && summary && (
        <>
          <section className={`relative mb-5 mt-4 ${periodMenuOpen ? "z-[90]" : "z-10"}`}>
            <div className="mb-4 flex flex-wrap items-center justify-between gap-4">
              <div className="inline-flex flex-wrap rounded-xl border border-border bg-surface p-1">
                {(["yearly", "monthly", "weekly", "daily"] as const).map((mode) => (
                  <button
                    key={mode}
                    type="button"
                    aria-pressed={overviewMode === mode}
                    onClick={() => { setOverviewMode(mode); setPeriodMenuOpen(false); setHoveredPointKey(null); setHoveredCategoryName(null); setChartZoom(1); }}
                    className={`cursor-pointer rounded-lg px-4 py-2 text-sm font-semibold capitalize transition ${overviewMode === mode ? "bg-accent text-white shadow-md shadow-accent/20" : "text-muted hover:bg-background hover:text-text"}`}
                  >
                    {mode} overview
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1.5">
                {(overviewMode === "weekly" || overviewMode === "daily") && <button type="button" aria-label={overviewMode === "weekly" ? "Previous week" : "Previous day"} onClick={() => { if (overviewMode === "weekly") setWeekStart((value) => shiftWeek(value, -1)); else setSelectedDate((value) => shiftDate(value, -1)); setPeriodMenuOpen(false); setHoveredPointKey(null); setChartZoom(1); }} className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface text-muted transition hover:border-accent/60 hover:text-accent">‹</button>}
                {(overviewMode === "yearly" || overviewMode === "monthly") && (
                  <div className={`group relative ${periodMenuOpen ? "z-[100]" : "z-10"}`} onMouseEnter={() => setPeriodMenuOpen(true)} onMouseLeave={() => setPeriodMenuOpen(false)}>
                    <button type="button" aria-expanded={periodMenuOpen} aria-haspopup="listbox" onClick={() => setPeriodMenuOpen((open) => !open)} className="flex min-w-32 max-w-[calc(100vw-2rem)] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text shadow-sm transition hover:border-accent/60">
                      {overviewMode === "yearly" ? reportYear : fullMonthNames[selectedMonth]}
                      <span className={`text-muted transition-transform ${periodMenuOpen ? "rotate-180" : ""}`}>⌄</span>
                    </button>
                    {periodMenuOpen && <div role="listbox" aria-label={overviewMode === "yearly" ? "Choose year" : "Choose month"} className="themed-scrollbar absolute right-0 top-full z-[110] grid max-h-72 min-w-40 max-w-[calc(100vw-2rem)] grid-cols-1 gap-1 overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-2xl shadow-black/30">
                      {overviewMode === "yearly"
                        ? reportYears.map((year) => <button key={year} type="button" role="option" aria-selected={reportYear === year} onClick={() => { setSelectedYear(year); setPeriodMenuOpen(false); setHoveredPointKey(null); setChartZoom(1); }} className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm transition ${reportYear === year ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}>{year}</button>)
                        : fullMonthNames.map((month, index) => <button key={month} type="button" role="option" aria-selected={selectedMonth === index} onClick={() => { setSelectedMonth(index); setPeriodMenuOpen(false); setHoveredPointKey(null); setChartZoom(1); }} className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm transition ${selectedMonth === index ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}>{month}</button>)}
                    </div>}
                  </div>
                )}
                {(overviewMode === "weekly" || overviewMode === "daily") && <div className={`group relative ${periodMenuOpen ? "z-[100]" : "z-10"}`} onMouseLeave={() => setPeriodMenuOpen(false)}>
                  <button type="button" aria-expanded={periodMenuOpen} aria-haspopup="listbox" onClick={() => { if (overviewMode === "daily" && !periodMenuOpen) setCalendarMonth(new Date(`${selectedDate}T12:00:00`)); setPeriodMenuOpen((open) => !open); }} className="flex min-w-40 max-w-[calc(100vw-2rem)] cursor-pointer items-center justify-between gap-3 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text shadow-sm transition hover:border-accent/60">
                    {overviewMode === "weekly" ? weekRangeLabel : selectedDateLabel}
                    <span className={`shrink-0 text-muted transition-transform ${periodMenuOpen ? "rotate-180" : ""}`}>⌄</span>
                  </button>
                  {periodMenuOpen && (overviewMode === "weekly" ? (
                    <div role="listbox" aria-label="Choose a week" className="themed-scrollbar absolute right-0 top-full z-[110] grid max-h-72 min-w-56 max-w-[calc(100vw-2rem)] grid-cols-1 gap-1 overflow-y-auto rounded-2xl border border-border bg-surface p-2 shadow-2xl shadow-black/30">
                      {weekOptions.map((start) => <button key={start} type="button" role="option" aria-selected={weekStart === start} onClick={() => { setWeekStart(start); setPeriodMenuOpen(false); setHoveredPointKey(null); setChartZoom(1); }} className={`cursor-pointer rounded-lg px-3 py-2 text-left text-sm transition ${weekStart === start ? "bg-accent font-semibold text-white" : "text-muted hover:bg-background hover:text-text"}`}>Week of {formatWeekRange(start)}</button>)}
                    </div>
                  ) : (
                    <div className="absolute right-0 top-full z-[110] w-[min(19rem,calc(100vw-2rem))] rounded-2xl border border-border bg-surface p-4 shadow-2xl shadow-black/30">
                      <div className="mb-4 flex items-center justify-between">
                        <button type="button" aria-label="Previous calendar month" onClick={() => setCalendarMonth((date) => new Date(date.getFullYear(), date.getMonth() - 1, 1))} className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border text-muted transition hover:border-accent/60 hover:bg-accent/10 hover:text-accent">‹</button>
                        <p className="text-sm font-bold text-text">{new Intl.DateTimeFormat("en-US", { month: "long", year: "numeric" }).format(calendarMonth)}</p>
                        <button type="button" aria-label="Next calendar month" onClick={() => setCalendarMonth((date) => new Date(date.getFullYear(), date.getMonth() + 1, 1))} className="flex size-8 cursor-pointer items-center justify-center rounded-lg border border-border text-muted transition hover:border-accent/60 hover:bg-accent/10 hover:text-accent">›</button>
                      </div>
                      <div className="mb-2 grid grid-cols-7 text-center text-[10px] font-bold uppercase tracking-wide text-muted">
                        {["M", "T", "W", "T", "F", "S", "S"].map((day, index) => <span key={`${day}-${index}`} className="py-1">{day}</span>)}
                      </div>
                      <div className="grid grid-cols-7 gap-1">
                        {calendarDates.map((date) => {
                          const inMonth = date.startsWith(calendarMonthPrefix);
                          const isSelected = date === selectedDate;
                          const isToday = date === toLocalDateKey(new Date());
                          return <button key={date} type="button" aria-label={new Intl.DateTimeFormat("en-US", { weekday: "long", month: "long", day: "numeric", year: "numeric" }).format(new Date(`${date}T12:00:00`))} aria-pressed={isSelected} onClick={() => { setSelectedDate(date); setPeriodMenuOpen(false); setHoveredPointKey(null); }} className={`flex aspect-square cursor-pointer items-center justify-center rounded-lg text-xs font-medium transition ${isSelected ? "bg-accent text-white shadow-md shadow-accent/25" : inMonth ? "text-text hover:bg-accent/15 hover:text-accent" : "text-muted/45 hover:bg-background hover:text-text"} ${isToday && !isSelected ? "ring-1 ring-primary/70" : ""}`}>{Number(date.slice(-2))}</button>;
                        })}
                      </div>
                      <button type="button" onClick={() => { const today = toLocalDateKey(new Date()); setSelectedDate(today); setCalendarMonth(new Date(`${today}T12:00:00`)); setPeriodMenuOpen(false); setHoveredPointKey(null); }} className="mt-3 w-full cursor-pointer rounded-lg py-2 text-xs font-semibold text-accent transition hover:bg-accent/10">Jump to today</button>
                    </div>
                  ))}
                </div>}
                {(overviewMode === "weekly" || overviewMode === "daily") && <button type="button" aria-label={overviewMode === "weekly" ? "Next week" : "Next day"} onClick={() => { if (overviewMode === "weekly") setWeekStart((value) => shiftWeek(value, 1)); else setSelectedDate((value) => shiftDate(value, 1)); setPeriodMenuOpen(false); setHoveredPointKey(null); setChartZoom(1); }} className="flex size-10 cursor-pointer items-center justify-center rounded-xl border border-border bg-surface text-muted transition hover:border-accent/60 hover:text-accent">›</button>}
              </div>
            </div>

          </section>

          <section className="grid items-start gap-5 lg:grid-cols-[minmax(0,2fr)_minmax(18rem,1fr)]">
            <div className="min-w-0 space-y-5">
              <article className="dashboard-visual-card rounded-2xl border border-border bg-surface p-5 sm:p-6">
                <div className="flex flex-wrap items-start justify-between gap-4">
                  <div>
                    <p className="text-xs font-semibold uppercase tracking-[0.16em] text-muted">Your balance</p>
                    <p className={`mt-2 text-3xl font-semibold tracking-tight tabular-nums sm:text-4xl ${Number(summary.balance) < 0 ? "text-danger" : "text-text"}`}>{formatAmount(Number(summary.balance))}</p>
                    <p className="mt-1 text-sm text-muted">Income and expenses · {periodLabel}</p>
                  </div>
                  <Link to="/transactions" className="rounded-lg border border-border px-3 py-2 text-sm font-medium text-text transition hover:border-accent/60 hover:bg-background">View activity</Link>
                </div>
                <div className="mt-5 flex flex-wrap gap-x-5 gap-y-2 border-y border-border/70 py-3 text-xs">
                  <span className="text-muted">Period income <strong className="ml-1 text-cashflow-income">+{formatAmount(overviewIncome)}</strong></span>
                  <span className="text-muted">Period expenses <strong className="ml-1 text-cashflow-expense">−{formatAmount(overviewExpenses)}</strong></span>
                  <span className="text-muted">Net <strong className={`ml-1 ${overviewIncome - overviewExpenses < 0 ? "text-danger" : "text-text"}`}>{formatAmount(overviewIncome - overviewExpenses)}</strong></span>
                </div>
                <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
                  <div className="flex flex-wrap gap-4 text-xs text-muted"><Legend color="var(--color-income)" label="Income" /><Legend color="var(--color-expense)" label="Expenses" /></div>
                  <div className="inline-flex items-center gap-1 rounded-xl border border-border bg-background/60 p-1" aria-label="Chart zoom controls">
                    <button type="button" aria-label="Zoom out" title="Zoom out" disabled={chartZoom <= 1} onClick={() => setChartZoom((zoom) => Math.max(1, zoom / 1.5))} className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-35">−</button>
                    <span className="min-w-10 text-center text-[10px] font-semibold text-muted">{chartZoom === 1 ? "Fit" : `${chartZoom.toFixed(1)}×`}</span>
                    <button type="button" aria-label="Zoom in" title="Zoom in" disabled={chartZoom >= 12} onClick={() => setChartZoom((zoom) => Math.min(12, zoom * 1.5))} className="flex size-7 cursor-pointer items-center justify-center rounded-lg text-text transition hover:bg-surface disabled:cursor-not-allowed disabled:opacity-35">+</button>
                    <button type="button" aria-label="Reset chart zoom" title="Reset zoom" onClick={() => setChartZoom(1)} className="rounded-lg px-2 py-1 text-[10px] font-semibold text-accent transition hover:bg-accent/10">Reset</button>
                  </div>
                </div>
                <div className="mt-3 overflow-x-auto pb-1">
                  <svg viewBox="0 0 620 270" role="img" aria-label={`Income and expenses for ${periodLabel}`} className="h-[250px] min-w-[560px] w-full overflow-visible">
                    <defs>
                      <linearGradient id="income-area-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-income)" stopOpacity="0.16" /><stop offset="100%" stopColor="var(--color-income)" stopOpacity="0" /></linearGradient>
                      <linearGradient id="expense-area-gradient" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--color-expense)" stopOpacity="0.12" /><stop offset="100%" stopColor="var(--color-expense)" stopOpacity="0" /></linearGradient>
                    </defs>
                    {[42, 86, 130, 175, 220].map((y, index) => <g key={y}><line x1="42" x2="596" y1={y} y2={y} stroke="var(--color-border)" strokeOpacity=".62" strokeDasharray="3 5" /><text x="4" y={y + 4} fill="var(--color-muted)" fontSize="10">{formatAmount(chartScaleMax / 4 * (4 - index))}</text></g>)}
                    {!hasOverviewData && <text x="320" y="132" textAnchor="middle" fill="var(--color-muted)" fontSize="13">No transaction data for {periodLabel}</text>}
                    <path d={chartAreaPath("income")} fill="url(#income-area-gradient)" />
                    <path d={chartAreaPath("expenses")} fill="url(#expense-area-gradient)" />
                    <path className="dashboard-chart-line dashboard-chart-line-income" d={chartPath("income")} fill="none" stroke="var(--color-income)" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    <path className="dashboard-chart-line dashboard-chart-line-expense" d={chartPath("expenses")} fill="none" stroke="var(--color-expense)" strokeDasharray="7 5" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    {chartReport.map((point, index) => {
                      const x = chartX(index);
                      const active = hoveredPointKey === point.key;
                      const showAxisLabel = overviewMode !== "monthly" || index === 0 || (index + 1) % 5 === 0 || index === chartReport.length - 1;
                      return <g key={point.key}>
                        <rect x={x - Math.max(8, chartGap / 2)} y="35" width={Math.max(16, chartGap)} height="190" fill="transparent" onMouseEnter={() => setHoveredPointKey(point.key)} onMouseLeave={() => setHoveredPointKey(null)} onFocus={() => setHoveredPointKey(point.key)} onBlur={() => setHoveredPointKey(null)} tabIndex={0} role="img" aria-label={`${point.label}: income ${formatAmount(point.income)}, expenses ${formatAmount(point.expenses)}`} className="cursor-crosshair" />
                        {active && <line x1={x} x2={x} y1="38" y2="225" stroke="var(--color-muted)" strokeOpacity=".35" strokeDasharray="3 4" pointerEvents="none" />}
                        <circle cx={x} cy={chartY(point.income)} r={active ? 5 : 3.5} fill="var(--color-surface)" stroke="var(--color-income)" strokeWidth="2.5" pointerEvents="none" />
                        <circle cx={x} cy={chartY(point.expenses)} r={active ? 5 : 3.5} fill="var(--color-surface)" stroke="var(--color-expense)" strokeWidth="2.5" pointerEvents="none" />
                        {showAxisLabel && <text x={x} y="250" textAnchor="middle" fill={active ? "var(--color-text)" : "var(--color-muted)"} fontSize="10" pointerEvents="none">{point.label}</text>}
                      </g>;
                    })}
                    {hoveredPoint && (() => {
                      const index = chartReport.findIndex((point) => point.key === hoveredPoint.key);
                      const x = Math.max(44, Math.min(424, chartX(index) - 86));
                      return <g pointerEvents="none"><rect x={x} y="5" width="172" height="45" rx="8" fill="var(--color-surface)" stroke="var(--color-border)" /><text x={x + 10} y="15" fill="var(--color-muted)" fontSize="9">{overviewMode === "yearly" ? hoveredPoint.label : overviewMode === "monthly" ? `${fullMonthNames[selectedMonth]} ${hoveredPoint.label}` : `${hoveredPoint.label}, ${hoveredPoint.key.slice(5)}`}</text><circle cx={x + 12} cy="27" r="3" fill="var(--color-income)" /><text x={x + 21} y="30" fill="var(--color-text)" fontSize="10" fontWeight="600">Income {formatAmount(hoveredPoint.income)}</text><circle cx={x + 12} cy="40" r="3" fill="var(--color-expense)" /><text x={x + 21} y="43" fill="var(--color-text)" fontSize="10" fontWeight="600">Expenses {formatAmount(hoveredPoint.expenses)}</text></g>;
                    })()}
                  </svg>
                </div>
              </article>

              <section className="rounded-2xl border border-border bg-surface p-5 sm:p-6">
                <div className="flex items-center justify-between gap-3">
                  <div><h2 className="text-lg font-semibold text-text">Latest transactions</h2><p className="mt-1 text-sm text-muted">Your eight most recent entries</p></div>
                  <Link to="/transactions" className="rounded-lg px-3 py-2 text-sm font-medium text-accent transition-colors hover:bg-background hover:text-text">See all</Link>
                </div>
                {transactions.length === 0 ? <PageState kind="empty" title="No recent transactions" message="Add a transaction and it will appear in your activity feed." compact className="mt-4" /> : <div className="mt-4 grid gap-2">{[...transactions].sort((a, b) => b.transaction_date.localeCompare(a.transaction_date) || b.id - a.id).slice(0, 8).map((transaction) => {
                  const tone = transaction.type === "income" ? "var(--color-income)" : "var(--color-expense)";
                  return <article key={transaction.id} className="transaction-row flex min-w-0 items-center justify-between gap-3 rounded-xl border border-border/70 bg-background/30 px-3 py-3 transition-colors hover:bg-background/65 sm:px-4">
                    <div className="flex min-w-0 items-center gap-3"><span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-lg border text-sm font-semibold" style={{ color: tone, borderColor: `color-mix(in srgb, ${tone} 24%, transparent)`, backgroundColor: `color-mix(in srgb, ${tone} 10%, transparent)` }}>{transaction.type === "income" ? "+" : "−"}</span><div className="min-w-0"><p className="truncate text-sm font-semibold text-text">{transaction.description || transaction.category}</p><div className="mt-1 flex flex-wrap items-center gap-2 text-xs"><span className="rounded-full border px-2 py-0.5 font-medium" style={getCategoryChipStyle(transaction.category)}>{formatCategory(transaction.category)}</span><time className="text-muted" dateTime={transaction.transaction_date}>{new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(`${transaction.transaction_date}T12:00:00`))}</time></div></div></div>
                    <span className="shrink-0 text-right text-sm font-semibold tabular-nums" style={{ color: tone }}>{transaction.type === "income" ? "+" : "−"}{formatAmount(Number(transaction.amount))}</span>
                  </article>;
                })}</div>}
              </section>
            </div>

            <aside className="min-w-0 space-y-5">
              <article className="dashboard-visual-card rounded-2xl border border-border bg-surface p-5">
                <h2 className="text-base font-semibold text-text">Expenses by category</h2><p className="mt-1 text-xs text-muted">Breakdown for {periodLabel}</p>
                {expenseCategories.length === 0 ? <PageState kind="empty" title="No category spending yet" message={`No expenses were recorded for ${periodLabel}.`} compact className="mt-4" /> : <div className="mt-4 flex flex-col items-center gap-5 sm:flex-row lg:flex-col xl:flex-row">
                  <div className="relative size-36 shrink-0 transition-transform duration-300 hover:scale-[1.03]" role="img" aria-label={`Expense breakdown by category for ${periodLabel}`} onMouseLeave={() => setHoveredCategoryName(null)}>
                    <svg viewBox="0 0 200 200" className="size-full overflow-visible"><circle cx="100" cy="100" r="83" fill="var(--color-border)" />{donutSegments.map((segment) => { const active = hoveredCategoryName === segment.name; const angle = (segment.offset + segment.percentage / 2) * 3.6 - 90; const radians = angle * Math.PI / 180; const push = active ? 6 : 0; return <path key={segment.name} d={donutSlicePath(segment.offset, segment.percentage)} fill={segment.color} transform={`translate(${Math.cos(radians) * push} ${Math.sin(radians) * push})`} onMouseEnter={() => setHoveredCategoryName(segment.name)} onFocus={() => setHoveredCategoryName(segment.name)} onBlur={() => setHoveredCategoryName(null)} tabIndex={0} role="button" aria-label={`${segment.name}: ${formatAmount(segment.amount)}`} className="cursor-pointer transition-transform duration-150"><title>{`${segment.name}: ${formatAmount(segment.amount)}`}</title></path>; })}</svg>
                    <div className="pointer-events-none absolute inset-0 flex items-center justify-center"><div className="flex size-[76px] flex-col items-center justify-center rounded-full border border-border bg-background px-1 text-center"><span className="text-[9px] font-medium text-muted">{hoveredCategoryName ?? "Total spent"}</span><strong className="mt-1 text-[10px] text-text tabular-nums">{formatAmount(expenseCategories.find((category) => category.name === hoveredCategoryName)?.amount ?? totalCategoryExpenses)}</strong></div></div>
                  </div>
                  <div className="w-full space-y-2">{expenseCategories.map((category) => { const active = hoveredCategoryName === category.name; return <div key={category.name} onMouseEnter={() => setHoveredCategoryName(category.name)} onMouseLeave={() => setHoveredCategoryName(null)} className="rounded-lg px-2 py-1.5 transition-colors" style={{ backgroundColor: active ? `color-mix(in srgb, ${category.color} 9%, transparent)` : undefined }}><div className="flex items-center justify-between gap-2 text-xs"><span className="flex min-w-0 items-center gap-2"><i className="size-2 shrink-0 rounded-full" style={{ backgroundColor: category.color }} /><span className="truncate font-medium text-text">{category.name}</span></span><strong className="shrink-0 text-text tabular-nums">{formatAmount(category.amount)}</strong></div><div className="mt-1.5 h-1.5 overflow-hidden rounded-full bg-background"><div className="h-full rounded-full transition-[width]" style={{ width: `${totalCategoryExpenses ? category.amount / totalCategoryExpenses * 100 : 0}%`, backgroundColor: category.color }} /></div></div>; })}</div>
                </div>}
              </article>

              <article className="rounded-2xl border border-border bg-surface p-5">
                <div className="flex items-start justify-between gap-3"><div><h2 className="text-base font-semibold text-text">Monthly budget</h2><p className="mt-1 text-xs text-muted">Current spending limits</p></div><Link to="/goals" className="text-xs font-semibold text-accent hover:text-text">Manage</Link></div>
                {budgets.length === 0 ? <PageState kind="empty" title="No budgets yet" message="Set a monthly category limit to track spending here." compact className="mt-4" /> : <div className="mt-4 space-y-4">{budgets.slice(0, 3).map((budget) => {
                  const spent = Number(budget.spent_amount) || 0;
                  const limit = Number(budget.monthly_limit) || 0;
                  const over = limit > 0 && spent > limit;
                  const percent = limit > 0 ? spent / limit * 100 : 0;
                  return <div key={budget.id} className="min-w-0"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium text-text">{formatCategory(budget.category)}</p>{budget.is_shared && <p className="mt-0.5 truncate text-[10px] text-muted">Shared · {budget.group_name}</p>}</div><span className={`shrink-0 text-[10px] font-semibold ${over ? "text-danger" : "text-muted"}`}>{over ? "Over limit" : `${Math.round(percent)}%`}</span></div><div className="mt-2 flex items-baseline justify-between gap-2"><span className={`text-xs font-semibold tabular-nums ${over ? "text-danger" : "text-text"}`}>{formatAmount(spent)} <span className="font-normal text-muted">/ {formatAmount(limit)}</span></span><span className="text-[10px] text-muted">{over ? `${formatAmount(spent - limit)} over` : `${formatAmount(Math.max(0, limit - spent))} left`}</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-background"><div className={`h-full rounded-full ${over ? "bg-danger" : "bg-primary"}`} style={{ width: `${Math.min(100, percent)}%` }} /></div></div>;
                })}</div>}
              </article>

              <article className="rounded-2xl border border-border bg-surface p-5">
                <div className="flex items-start justify-between gap-3"><div><h2 className="text-base font-semibold text-text">Savings goals</h2><p className="mt-1 text-xs text-muted">Progress toward your targets</p></div><Link to="/goals" className="text-xs font-semibold text-accent hover:text-text">View all</Link></div>
                {goals.length === 0 ? <PageState kind="empty" title="No savings goals yet" message="Create a goal and track your progress here." compact className="mt-4" /> : <div className="mt-4 space-y-4">{goals.slice(0, 3).map((goal) => {
                  const saved = Number(goal.current_amount) || 0;
                  const target = Number(goal.target_amount) || 0;
                  const percent = target > 0 ? saved / target * 100 : 0;
                  const complete = percent >= 100;
                  return <div key={goal.id} className="min-w-0"><div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="truncate text-sm font-medium text-text">{goal.title}</p><p className="mt-0.5 text-[10px] text-muted">{goal.target_date ? `Target ${new Intl.DateTimeFormat("en-US", { month: "short", day: "numeric" }).format(new Date(`${goal.target_date}T12:00:00`))}` : "No target date"}</p></div><span className={`shrink-0 text-[10px] font-semibold ${complete ? "text-accent" : "text-muted"}`}>{complete ? "Complete" : `${Math.round(percent)}%`}</span></div><div className="mt-2 flex items-baseline justify-between gap-2"><span className="text-xs font-semibold text-text tabular-nums">{formatAmount(saved)} <span className="font-normal text-muted">/ {formatAmount(target)}</span></span><span className="text-[10px] text-muted">{formatAmount(Math.max(0, target - saved))} to go</span></div><div className="mt-2 h-1.5 overflow-hidden rounded-full bg-background"><div className="h-full rounded-full bg-accent" style={{ width: `${Math.min(100, percent)}%` }} /></div></div>;
                })}</div>}
              </article>
            </aside>
          </section>        </>
      )}
    </PageLayout>
  );
}

