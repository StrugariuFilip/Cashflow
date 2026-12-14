import { useCallback, useEffect, useState, type ChangeEvent, type FormEvent } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import PageLayout from "../components/PageLayout";
import DatePicker from "../components/DatePicker";
import PageState from "../components/PageState";
import ThemedSelect from "../components/ThemedSelect";
import { CSV_IMPORT_LIMIT, previewTransactionsCsv, type CsvPreview, type CsvPreviewRow, type CsvTransaction } from "../lib/csvImport";
import type { CategoryBudget } from "../types/financial";
import { addBudgetOverrunNotification } from "../lib/notifications";
import { awardRewardOnce, DAILY_TRANSACTION_QUEST_POINTS, getDailyTransactionQuestActionId } from "../lib/rewards";
import { API_URL } from "../lib/api";
import { getToken } from "../lib/auth";
import {
  CATEGORY_GROUPS,
  formatCategory,
  getCategoryGroup,
  getCategorySelection,
  makeCategoryValue,
  type TransactionType,
} from "../lib/categories";
import type { Summary, Transaction, TransactionPage } from "../types/transaction";

type FieldErrors = {
  amount?: string;
  category?: string;
  description?: string;
  transactionDate?: string;
};

type UpdateMethod = "PUT" | "PATCH";
type TransactionFilter = "all" | "income" | "expense";
type TransactionSort = "date-desc" | "date-asc" | "amount-desc" | "amount-asc";
const PAGE_SIZE = 10;

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [totalTransactions, setTotalTransactions] = useState(0);
  const [totalPages, setTotalPages] = useState(0);
  const [page, setPage] = useState(1);
  const [loadingList, setLoadingList] = useState(true);
  const [listError, setListError] = useState("");
  const [summaryError, setSummaryError] = useState("");
  const [saving, setSaving] = useState(false);
  const [deleting, setDeleting] = useState(false);
  const [monthlyBudgets, setMonthlyBudgets] = useState<CategoryBudget[]>([]);
  const [budgetCheckLoading, setBudgetCheckLoading] = useState(true);
  const [showBudgetConfirm, setShowBudgetConfirm] = useState(false);

  const [showForm, setShowForm] = useState(false);
  const [showImport, setShowImport] = useState(false);
  const [csvFileName, setCsvFileName] = useState("");
  const [csvPreview, setCsvPreview] = useState<CsvPreview | null>(null);
  const [csvReading, setCsvReading] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editingTransaction, setEditingTransaction] =
    useState<Transaction | null>(null);
  const [updateMethod, setUpdateMethod] = useState<UpdateMethod>("PATCH");
  const [transactionToDelete, setTransactionToDelete] =
    useState<Transaction | null>(null);
  const [filter, setFilter] = useState<TransactionFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [sort, setSort] = useState<TransactionSort>("date-desc");
  const [searchParams, setSearchParams] = useSearchParams();
  const searchQuery = searchParams.get("search")?.trim() ?? "";

  const [type, setType] = useState<"income" | "expense">("expense");
  const [amount, setAmount] = useState("");
  const [category, setCategory] = useState("");
  const [categoryGroup, setCategoryGroup] = useState("");
  const [categoryDetail, setCategoryDetail] = useState("");
  const [customCategory, setCustomCategory] = useState("");
  const [description, setDescription] = useState("");
  const [transactionDate, setTransactionDate] = useState(
    new Date().toISOString().slice(0, 10),
  );
  const [fieldErrors, setFieldErrors] = useState<FieldErrors>({});

  const loadTransactions = useCallback(async (
    pageToLoad = page,
    filterToLoad = filter,
  ): Promise<TransactionPage> => {
    const params = new URLSearchParams({
      page: String(pageToLoad),
      page_size: String(PAGE_SIZE),
    });
    if (filterToLoad !== "all") params.set("type", filterToLoad);
    if (categoryFilter) params.set("category", categoryFilter);
    if (dateFrom) params.set("date_from", dateFrom);
    if (dateTo) params.set("date_to", dateTo);
    const [sortBy, sortOrder] = sort.split("-") as ["date" | "amount", "asc" | "desc"];
    params.set("sort_by", sortBy);
    params.set("sort_order", sortOrder);
    if (searchQuery) params.set("search", searchQuery);

    const response = await fetch(
      `${API_URL}/api/v1/transactions/history?${params.toString()}`,
      {
        headers: { Authorization: `Bearer ${getToken()}` },
      },
    );

    if (!response.ok) {
      throw new Error(await getErrorMessage(response));
    }

    const data: TransactionPage = await response.json();
    setTransactions(data.items);
    setAvailableCategories(data.categories ?? []);
    setTotalTransactions(data.total);
    setTotalPages(data.total_pages);
    return data;
  }, [page, filter, categoryFilter, dateFrom, dateTo, sort, searchQuery]);

  const loadBudgets = useCallback(async () => {
    const response = await fetch(`${API_URL}/api/v1/budgets`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!response.ok) throw new Error(await getErrorMessage(response));
    setMonthlyBudgets(await response.json() as CategoryBudget[]);
  }, []);

  const loadSummary = useCallback(async () => {
    setSummaryError("");
    const response = await fetch(`${API_URL}/api/v1/dashboard/summary`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!response.ok) throw new Error(await getErrorMessage(response));
    setSummary((await response.json()) as Summary);
  }, []);

  useEffect(() => {
    setLoadingList(true);
    setListError("");
    loadTransactions()
      .catch((err: unknown) => setListError(err instanceof Error ? err.message : "Could not load transactions."))
      .finally(() => setLoadingList(false));
  }, [loadTransactions]);

  useEffect(() => {
    setPage(1);
  }, [searchQuery]);

  useEffect(() => {
    loadSummary().catch((err: unknown) => setSummaryError(err instanceof Error ? err.message : "Could not load the account summary."));
  }, [loadSummary]);

  useEffect(() => {
    let active = true;
    setBudgetCheckLoading(true);
    loadBudgets().catch(() => {
      if (active) toast.error("Monthly limits could not be checked right now.");
    }).finally(() => { if (active) setBudgetCheckLoading(false); });
    return () => { active = false; };
  }, [loadBudgets]);

  useEffect(() => {
    if (!showForm && !showImport) return;
    const previousOverflow = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => {
      document.body.style.overflow = previousOverflow;
    };
  }, [showForm, showImport]);

  const unchangedPutFields =
    editingTransaction === null
      ? []
      : [
          type !== editingTransaction.type ? null : "type",
          Number(amount) !== Number(editingTransaction.amount) ? null : "amount",
          category.trim() !== editingTransaction.category
            ? null
            : "category",
          (description.trim() || null) !==
          (editingTransaction.description || null)
            ? null
            : "description",
          transactionDate !== editingTransaction.transaction_date
            ? null
            : "date",
        ].filter((field): field is string => field !== null);

  const putNeedsChanges =
    editingTransaction !== null &&
    updateMethod === "PUT" &&
    unchangedPutFields.length > 0;

  const today = new Date();
  const currentMonth = monthlyBudgets[0]?.month ?? `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}`;
  const checkedBudgetList = !editingTransaction && type === "expense" && transactionDate.startsWith(currentMonth)
    ? monthlyBudgets.filter((budget) => budget.category === getCategoryGroup(category))
    : [];
  const budgetChecks = checkedBudgetList.map((budget) => {
    const projected = Number(budget.spent_amount) + (Number(amount) || 0);
    return { ...budget, projectedSpend: projected, overBy: Math.max(0, projected - Number(budget.monthly_limit)), exceeded: projected > Number(budget.monthly_limit) };
  });
  const exceededBudgetChecks = budgetChecks.filter((budget) => budget.exceeded);
  const checkedBudget = [...exceededBudgetChecks].sort((a, b) => b.overBy - a.overBy)[0] ?? budgetChecks[0];
  const projectedSpend = checkedBudget?.projectedSpend ?? 0;
  const budgetWouldBeExceeded = exceededBudgetChecks.length > 0;
  const budgetExceededBy = checkedBudget?.overBy ?? 0;
  const importableRows = (csvPreview?.rows ?? []).filter(
    (row): row is CsvPreviewRow & { transaction: CsvTransaction } => row.transaction !== null,
  );
  const invalidImportRows = (csvPreview?.rows ?? []).filter((row) => row.errors.length > 0);

  function resetForm() {
    setEditingTransaction(null);
    setUpdateMethod("PATCH");
    setType("expense");
    setAmount("");
    setCategory("");
    setCategoryGroup("");
    setCategoryDetail("");
    setCustomCategory("");
    setDescription("");
    setTransactionDate(new Date().toISOString().slice(0, 10));
    setFieldErrors({});
  }

  function closeForm() {
    setShowForm(false);
    setShowBudgetConfirm(false);
    resetForm();
  }

  function openCreateForm() {
    resetForm();
    setShowForm(true);
  }

  useEffect(() => {
    if (searchParams.get("new") !== "1") return;
    openCreateForm();
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("new");
    setSearchParams(nextParams, { replace: true });
  }, [searchParams, setSearchParams]);

  function chooseType(nextType: TransactionType) {
    if (nextType !== type) {
      setCategory("");
      setCategoryGroup("");
      setCategoryDetail("");
      setCustomCategory("");
    }
    setType(nextType);
    setFieldErrors((current) => ({ ...current, category: undefined }));
  }

  function openEditForm(
    transaction: Transaction,
    method: UpdateMethod = "PATCH",
  ) {
    const selection = getCategorySelection(transaction.type, transaction.category);
    setEditingTransaction(transaction);
    setUpdateMethod(method);
    setType(transaction.type);
    setAmount(String(transaction.amount));
    setCategory(transaction.category);
    setCategoryGroup(selection.group);
    setCategoryDetail(selection.detail);
    setCustomCategory(selection.custom);
    setDescription(transaction.description ?? "");
    setTransactionDate(transaction.transaction_date);
    setFieldErrors({});
    setShowForm(true);
  }

  function validateForm() {
    const errors: FieldErrors = {};
    const numericAmount = Number(amount);
    const amountIntegerDigits = amount.split(".")[0]?.replace(/^0+/, "") ?? "";

    if (!amount || !Number.isFinite(numericAmount) || numericAmount <= 0) {
      errors.amount = "Enter an amount greater than 0.";
    } else if (!/^\d+(\.\d{1,2})?$/.test(amount)) {
      errors.amount = "The amount can have no more than two decimal places.";
    } else if (amountIntegerDigits.length > 10) {
      errors.amount = "The amount cannot be greater than 9,999,999,999.99.";
    }

    if (!categoryGroup) {
      errors.category = "Choose a category group.";
    } else if (categoryGroup === "other" && !customCategory.trim()) {
      errors.category = "Enter a name for your custom category.";
    } else if (categoryGroup !== "other" && !categoryDetail) {
      errors.category = "Choose a subcategory.";
    } else if (category.trim().length > 50) {
      errors.category = "The category can be up to 50 characters long.";
    }

    if (!transactionDate) {
      errors.transactionDate = "Select the transaction date.";
    }

    if (description.trim().length > 500) {
      errors.description = "The description can be up to 500 characters long.";
    }

    setFieldErrors(errors);
    return Object.keys(errors).length === 0;
  }

  async function getErrorMessage(response: Response) {
    try {
      const data = await response.json();

      if (Array.isArray(data.detail)) {
        return data.detail
          .map((item: { msg?: string }) => item.msg)
          .filter(Boolean)
          .join(" ");
      }

      if (typeof data.detail === "string") {
        return data.detail;
      }
    } catch {
      // Some responses, such as DELETE 204, do not have a JSON body.
    }

    return "Check the information and try again.";
  }

  async function handleCsvFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;
    setCsvFileName(file.name);
    setCsvPreview(null);
    if (!file.name.toLowerCase().endsWith(".csv")) {
      setCsvPreview({ rows: [], error: "Choose a .csv file." });
      return;
    }
    if (file.size > 5 * 1024 * 1024) {
      setCsvPreview({ rows: [], error: "The CSV file must be smaller than 5 MB." });
      return;
    }

    setCsvReading(true);
    try {
      setCsvPreview(previewTransactionsCsv(await file.text()));
    } catch {
      setCsvPreview({ rows: [], error: "The selected file could not be read." });
    } finally {
      setCsvReading(false);
    }
  }

  async function submitCsvImport() {
    if (!importableRows.length) return;
    setCsvImporting(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/transactions/import`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ transactions: importableRows.map((row) => row.transaction) }),
      });
      if (!response.ok) throw new Error(await getErrorMessage(response));
      const imported = await response.json() as Transaction[];
      const dailyQuestEarned = imported.length > 0
        && awardRewardOnce(getDailyTransactionQuestActionId(), DAILY_TRANSACTION_QUEST_POINTS);
      setShowImport(false);
      setCsvFileName("");
      setCsvPreview(null);
      setPage(1);
      toast.success(`${imported.length} transactions imported.`, {
        description: [
          invalidImportRows.length ? `${invalidImportRows.length} invalid ${invalidImportRows.length === 1 ? "row was" : "rows were"} skipped.` : "Your transaction history has been updated.",
          dailyQuestEarned ? `Daily transaction quest complete · +${DAILY_TRANSACTION_QUEST_POINTS} points and XP.` : "",
        ].filter(Boolean).join(" "),
      });

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      if (imported.some((transaction) => transaction.transaction_date === todayKey)) {
        window.dispatchEvent(new CustomEvent("cashflow:transaction-created", { detail: todayKey }));
      }

      try {
        await loadTransactions(1, filter);
        setListError("");
      } catch (error) {
        setListError(error instanceof Error ? error.message : "Could not refresh transactions.");
      }
      try {
        await loadSummary();
        setSummaryError("");
      } catch (error) {
        setSummaryError(error instanceof Error ? error.message : "Could not refresh the account summary.");
      }
      await loadBudgets().catch(() => toast.error("Transactions imported, but monthly limits could not be refreshed."));
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not import the CSV file.");
    } finally {
      setCsvImporting(false);
    }
  }

  async function exportTransactionsCsv() {
    setExporting(true);
    try {
      const params = new URLSearchParams();
      if (filter !== "all") params.set("type", filter);
      if (categoryFilter) params.set("category", categoryFilter);
      if (dateFrom) params.set("date_from", dateFrom);
      if (dateTo) params.set("date_to", dateTo);
      const [sortBy, sortOrder] = sort.split("-") as ["date" | "amount", "asc" | "desc"];
      params.set("sort_by", sortBy);
      params.set("sort_order", sortOrder);
      if (searchQuery) params.set("search", searchQuery);

      const response = await fetch(`${API_URL}/api/v1/transactions/export?${params.toString()}`, {
        headers: { Authorization: `Bearer ${getToken()}` },
      });
      if (!response.ok) throw new Error(await getErrorMessage(response));

      const file = await response.blob();
      const url = URL.createObjectURL(file);
      const link = document.createElement("a");
      link.href = url;
      link.download = "cashflow-transactions.csv";
      document.body.appendChild(link);
      link.click();
      link.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
      toast.success("Transactions exported.", { description: `${totalTransactions} filtered ${totalTransactions === 1 ? "row" : "rows"} saved to CSV.` });
    } catch (error) {
      toast.error(error instanceof Error ? error.message : "Could not export transactions.");
    } finally {
      setExporting(false);
    }
  }

  async function saveTransaction(event?: FormEvent<HTMLFormElement>, confirmOverrun = false) {
    event?.preventDefault();

    if (!validateForm()) {
      toast.error("Please check the highlighted fields.");
      return;
    }

    if (putNeedsChanges) {
      toast.error(
        `For PUT, you need to change every field: ${unchangedPutFields.join(", ")}.`,
      );
      return;
    }

    if (budgetWouldBeExceeded && !confirmOverrun) {
      setShowBudgetConfirm(true);
      return;
    }

    setSaving(true);

    try {
      const body = {
        type,
        amount: Number(amount),
        category: category.trim(),
        description: description.trim() || null,
        transaction_date: transactionDate,
      };

      const isEditing = editingTransaction !== null;
      const url = isEditing
        ? `${API_URL}/api/v1/transactions/${editingTransaction.id}`
        : `${API_URL}/api/v1/transactions`;

      const response = await fetch(url, {
        method: isEditing ? updateMethod : "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify(body),
      });

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }
      const savedTransaction = await response.json() as Transaction;
      let dailyQuestEarned = false;

      if (!isEditing) {
        dailyQuestEarned = awardRewardOnce(getDailyTransactionQuestActionId(), DAILY_TRANSACTION_QUEST_POINTS);
      }

      if (budgetWouldBeExceeded && checkedBudget) {
        exceededBudgetChecks.forEach((budget) => {
          const label = budget.is_shared ? `${budget.category} · ${budget.group_name ?? "shared group"}` : budget.category;
          addBudgetOverrunNotification(savedTransaction.id, label, formatAmount(budget.overBy));
        });
        toast.warning("Expense recorded above your limit", {
          description: `${checkedBudget.is_shared ? `${checkedBudget.group_name} · ` : ""}${checkedBudget.category} is now ${formatAmount(budgetExceededBy)} over its monthly limit.${dailyQuestEarned ? ` Daily quest complete · +${DAILY_TRANSACTION_QUEST_POINTS} pts and XP.` : ""}`,
        });
      }

      if (!isEditing) {
        window.dispatchEvent(new CustomEvent("cashflow:transaction-created", {
          detail: transactionDate,
        }));
      }

      const updatedHistory = await loadTransactions(page, filter);
      if (!isEditing && updatedHistory.total_pages > page) {
        setPage(updatedHistory.total_pages);
      }
      await loadSummary();
      await loadBudgets().catch(() => {
        toast.error("Transaction saved, but monthly limits could not be refreshed.");
      });
      closeForm();

      if (!budgetWouldBeExceeded) {
        toast.success(
          !isEditing
            ? "Transaction added."
            : updateMethod === "PUT"
              ? "Transaction replaced."
              : "Transaction updated.",
          !isEditing && dailyQuestEarned
            ? { description: `Daily transaction quest complete · +${DAILY_TRANSACTION_QUEST_POINTS} points and XP.` }
            : undefined,
        );
      }
    } catch (err) {
      toast.error(err instanceof Error ? err.message : "An error occurred.");
    } finally {
      setSaving(false);
    }
  }

  async function confirmDelete() {
    if (!transactionToDelete) return;

    setDeleting(true);

    try {
      const response = await fetch(
        `${API_URL}/api/v1/transactions/${transactionToDelete.id}`,
        {
          method: "DELETE",
          headers: { Authorization: `Bearer ${getToken()}` },
        },
      );

      if (!response.ok) {
        throw new Error(await getErrorMessage(response));
      }

      const updatedHistory = await loadTransactions(page, filter);
      if (page > Math.max(1, updatedHistory.total_pages)) {
        setPage(Math.max(1, updatedHistory.total_pages));
      }
      await loadSummary();
      await loadBudgets().catch(() => {
        toast.error("Transaction deleted, but monthly limits could not be refreshed.");
      });

      if (editingTransaction?.id === transactionToDelete.id) {
        closeForm();
      }

      setTransactionToDelete(null);
      toast.success("Transaction deleted.");
    } catch (err) {
      toast.error(
        err instanceof Error ? err.message : "Could not delete the transaction.",
      );
    } finally {
      setDeleting(false);
    }
  }

  const inputClass =
    "w-full rounded-xl border border-border bg-surface px-4 py-3 text-text shadow-sm outline-none transition duration-200 placeholder:text-muted/70 hover:border-accent/60 focus:border-accent focus:ring-4 focus:ring-accent/10";

  return (
    <PageLayout>
        <div className="transaction-heading flex min-w-0 flex-wrap items-end justify-between gap-4 rounded-2xl border border-border bg-surface p-4 shadow-sm sm:gap-5 sm:p-8">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[0.22em] text-accent">
            Account activity
          </p>
          <h1 className="mt-2 text-3xl font-bold tracking-tight text-text sm:text-4xl">
            Transactions
          </h1>
          <p className="mt-2 text-sm leading-6 text-muted">
            Manage your income and expenses.
          </p>
        </div>

        {!showForm && (
          <div className="flex w-full flex-col gap-2 sm:w-auto sm:flex-row">
            <button type="button" onClick={() => { void exportTransactionsCsv(); }} disabled={exporting || totalTransactions === 0} className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border px-4 py-3 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-45">
              {exporting ? <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : <DownloadIcon />}
              {exporting ? "Exporting…" : "Export CSV"}
            </button>
            <button type="button" onClick={() => { setCsvFileName(""); setCsvPreview(null); setShowImport(true); }} className="inline-flex cursor-pointer items-center justify-center gap-2 rounded-xl border border-border px-4 py-3 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent">
              <UploadIcon /> Import CSV
            </button>
            <button
              type="button"
              onClick={openCreateForm}
              className="transaction-add-button group/add flex cursor-pointer items-center justify-center gap-2.5 rounded-xl bg-accent px-5 py-3 font-semibold text-background shadow-lg shadow-accent/15 transition duration-200 hover:-translate-y-0.5 hover:brightness-110 hover:shadow-accent/25 active:scale-[0.98]"
            >
              <span className="flex size-6 items-center justify-center rounded-lg bg-background/15 transition-transform duration-200 group-hover/add:rotate-90" aria-hidden="true"><svg viewBox="0 0 20 20" fill="none" className="size-4"><path d="M10 3.5v13M3.5 10h13" stroke="currentColor" strokeWidth="2" strokeLinecap="round" /></svg></span>
              Add transaction
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="ml-1 size-4 transition-transform group-hover/add:translate-x-1"><path d="M4 10h11m-4-4 4 4-4 4" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" /></svg>
            </button>
          </div>
        )}
      </div>

      {summaryError && (
        <PageState
          kind="error"
          title="The account summary could not be loaded"
          message={summaryError}
          actionLabel="Retry summary"
          onAction={() => { void loadSummary().catch((err: unknown) => setSummaryError(err instanceof Error ? err.message : "Could not load the account summary.")); }}
          className="mt-4"
        />
      )}

        <section className="mt-5 grid gap-3 sm:grid-cols-3">
        <OverviewCard
          label="Transactions"
          value={String(totalTransactions)}
          accent="text-text"
        />
        <OverviewCard
          label="Income"
          value={summary ? formatAmount(Number(summary.total_income)) : "—"}
          accent="text-accent"
        />
        <OverviewCard
          label="Expenses"
          value={summary ? formatAmount(Number(summary.total_expenses)) : "—"}
          accent="text-primary"
        />
      </section>

      {showForm && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingTransaction ? "Edit transaction" : "Add transaction"}
          className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto p-3 sm:p-6"
        >
          <button type="button" aria-label="Close transaction form" onClick={closeForm} disabled={saving} className="absolute inset-0 cursor-default bg-black/70 backdrop-blur-sm disabled:cursor-wait" />
          <form
            noValidate
            onSubmit={saveTransaction}
            className="themed-scrollbar relative z-10 grid max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl gap-5 overflow-y-auto overscroll-contain rounded-2xl border border-border bg-surface p-5 shadow-2xl sm:grid-cols-2 sm:p-7"
          >
          <div className="flex items-start justify-between gap-3 sm:col-span-2">
            <div>
              <p className="text-xs font-semibold uppercase tracking-[0.18em] text-accent">
                {editingTransaction ? "Editing" : "Adding"}
              </p>
              <h2 id="transaction-form-title" className="mt-1 text-2xl font-bold tracking-tight text-text">
                {editingTransaction ? "Edit transaction" : "New transaction"}
              </h2>
              <p className="mt-1 text-sm text-muted">
                Add the details below and keep your history up to date.
              </p>
            </div>
            <button type="button" aria-label="Close transaction form" onClick={closeForm} disabled={saving} className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-muted transition hover:border-accent/60 hover:bg-accent/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-50">×</button>
          </div>

          {editingTransaction && (
            <div className="sm:col-span-2">
              <span className="mb-2 block text-sm text-text">
                Update method
              </span>
              <div className="flex flex-wrap gap-2">
                <button
                  type="button"
                  aria-pressed={updateMethod === "PATCH"}
                  onClick={() => setUpdateMethod("PATCH")}
                  className={`cursor-pointer rounded-lg border px-4 py-2 text-sm transition ${
                    updateMethod === "PATCH"
                      ? "border-accent bg-accent/15 text-accent"
                      : "border-border text-muted hover:border-accent/60 hover:text-text"
                  }`}
                >
                  PATCH · partial update
                </button>
                <button
                  type="button"
                  aria-pressed={updateMethod === "PUT"}
                  onClick={() => setUpdateMethod("PUT")}
                  className={`cursor-pointer rounded-lg border px-4 py-2 text-sm transition ${
                    updateMethod === "PUT"
                      ? "border-primary bg-primary/15 text-primary"
                      : "border-border text-muted hover:border-primary/60 hover:text-text"
                  }`}
                >
                  PUT · full replacement
                </button>
              </div>

              {updateMethod === "PUT" && putNeedsChanges && (
                <p className="mt-2 text-xs text-muted">
                  For PUT, all fields must be changed. Fields still to change:{" "}
                  <span className="font-medium text-primary">
                    {unchangedPutFields.join(", ")}
                  </span>
                  .
                </p>
              )}
            </div>
          )}

          <div>
            <span className="mb-2 block text-sm text-text">
              Transaction type{" "}
              <span className="text-danger" aria-hidden="true">
                *
              </span>
            </span>
            <div className="grid grid-cols-2 rounded-2xl border border-border/70 bg-background p-1.5">
              <button
                type="button"
                aria-pressed={type === "expense"}
                onClick={() => chooseType("expense")}
                  className={`cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold transition ${
                  type === "expense"
                    ? "bg-primary text-background shadow-md shadow-primary/20"
                    : "text-muted hover:bg-primary/10 hover:text-text"
                }`}
              >
                Expense
              </button>
              <button
                type="button"
                aria-pressed={type === "income"}
                onClick={() => chooseType("income")}
                  className={`cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold transition ${
                  type === "income"
                    ? "bg-accent text-background shadow-md shadow-accent/20"
                    : "text-muted hover:bg-accent/10 hover:text-text"
                }`}
              >
                Income
              </button>
            </div>
          </div>

          <div>
            <label className="mb-2 block text-sm text-text" htmlFor="amount">
              Amount{" "}
              <span className="text-danger" aria-hidden="true">
                *
              </span>
            </label>
            <input
              id="amount"
              name="amount"
              className={inputClass}
              type="number"
              required
              min="0.01"
              max="9999999999.99"
              step="0.01"
              placeholder="e.g., 125.50"
              value={amount}
              aria-invalid={Boolean(fieldErrors.amount)}
              aria-describedby={fieldErrors.amount ? "amount-error" : undefined}
              onChange={(event) => {
                setAmount(event.target.value);
                setFieldErrors((current) => ({
                  ...current,
                  amount: undefined,
                }));
              }}
            />
            {fieldErrors.amount && (
              <p id="amount-error" className="mt-1 text-sm text-danger">
                {fieldErrors.amount}
              </p>
            )}
          </div>

          {type === "expense" && !editingTransaction && transactionDate.startsWith(currentMonth) && budgetChecks.length > 0 && (
            <div aria-live="polite" className="sm:col-span-2 space-y-2">
              {budgetChecks.map((budget) => <div key={`${budget.is_shared ? `group-${budget.group_id}` : "personal"}-${budget.id}`} className={`rounded-2xl border px-4 py-3.5 ${budget.exceeded ? "border-danger/35 bg-danger/10" : "border-accent/25 bg-accent/8"}`}>
                <div className="flex items-start gap-3">
                  <span className={`mt-0.5 flex size-8 shrink-0 items-center justify-center rounded-xl ${budget.exceeded ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent"}`}><LimitIcon /></span>
                  <div className="min-w-0 flex-1">
                    <p className={`text-sm font-semibold ${budget.exceeded ? "text-danger" : "text-text"}`}>
                      {budget.exceeded ? "Limit would be exceeded" : "Live monthly limit check"}{budget.is_shared ? ` · ${budget.group_name}` : " · Personal"}
                    </p>
                    <p className="mt-1 text-xs leading-5 text-muted">
                      {formatAmount(Number(budget.spent_amount))} spent + {formatAmount(Number(amount) || 0)} this expense = {formatAmount(budget.projectedSpend)} of {formatAmount(Number(budget.monthly_limit))}.
                      {budget.exceeded ? ` This is ${formatAmount(budget.overBy)} over the limit.` : ` ${formatAmount(Math.max(0, Number(budget.monthly_limit) - budget.projectedSpend))} will remain.`}
                    </p>
                  </div>
                  <span className={`ml-auto shrink-0 rounded-full px-2.5 py-1 text-[10px] font-bold ${budget.exceeded ? "bg-danger/15 text-danger" : "bg-accent/15 text-accent"}`}>{Math.round(budget.projectedSpend / Number(budget.monthly_limit) * 100)}%</span>
                </div>
              </div>)}
            </div>
          )}

          {type === "expense" && !editingTransaction && transactionDate.startsWith(currentMonth) && budgetChecks.length === 0 && budgetCheckLoading && categoryGroup && (
            <p className="sm:col-span-2 rounded-xl border border-border bg-background/60 px-4 py-3 text-xs text-muted" aria-live="polite">Checking this category’s monthly limit…</p>
          )}

          <div className="sm:col-span-2">
            <div className="mb-3">
              <label className="block text-sm font-medium text-text" htmlFor="category-group">
                Category <span className="text-danger" aria-hidden="true">*</span>
              </label>
              <p className="mt-1 text-xs text-muted">
                Choose a group, then narrow it down with a subcategory.
              </p>
            </div>
            <div className="grid gap-4 sm:grid-cols-2">
              <div className="relative">
                <StyledSelect
                  id="category-group"
                  value={categoryGroup}
                  placeholder="Select a category"
                  ariaLabel="Category group"
                  invalid={Boolean(fieldErrors.category && !categoryGroup)}
                  options={CATEGORY_GROUPS[type].map((group) => ({
                    value: group.value,
                    label: group.label,
                  }))}
                  onChange={(nextGroup) => {
                    setCategoryGroup(nextGroup);
                    setCategoryDetail("");
                    setCustomCategory("");
                    setCategory("");
                    setFieldErrors((current) => ({ ...current, category: undefined }));
                  }}
                />
              </div>

              {categoryGroup === "other" ? (
                <input
                  id="category"
                  name="custom_category"
                  className={inputClass}
                  placeholder="Name your category"
                  required
                  maxLength={50}
                  value={customCategory}
                  aria-label="Custom category name"
                  aria-invalid={Boolean(fieldErrors.category)}
                  aria-describedby={fieldErrors.category ? "category-error" : undefined}
                  onChange={(event) => {
                    setCustomCategory(event.target.value);
                    setCategory(event.target.value);
                    setFieldErrors((current) => ({ ...current, category: undefined }));
                  }}
                />
              ) : (
                <div className="relative">
                  <StyledSelect
                    id="category"
                    disabled={!categoryGroup}
                    value={categoryDetail}
                    placeholder={categoryGroup ? "Choose a subcategory" : "Choose a category first"}
                    ariaLabel="Transaction subcategory"
                    invalid={Boolean(fieldErrors.category && categoryGroup)}
                    options={CATEGORY_GROUPS[type]
                      .find((group) => group.value === categoryGroup)
                      ?.children.map((detail) => ({
                        value: detail.value,
                        label: detail.label,
                      })) ?? []}
                    onChange={(nextDetail) => {
                      setCategoryDetail(nextDetail);
                      setCategory(
                        makeCategoryValue(type, categoryGroup, nextDetail, ""),
                      );
                      setFieldErrors((current) => ({ ...current, category: undefined }));
                    }}
                  />
                </div>
              )}
            </div>
            {fieldErrors.category && (
              <p id="category-error" className="mt-2 text-sm text-danger">
                {fieldErrors.category}
              </p>
            )}
          </div>

          <div>
            <label
              className="mb-2 block text-sm text-text"
              htmlFor="transaction-date"
            >
              Transaction date{" "}
              <span className="text-danger" aria-hidden="true">
                *
              </span>
            </label>
            <DatePicker
              id="transaction-date"
              value={transactionDate}
              invalid={Boolean(fieldErrors.transactionDate)}
              describedBy={
                fieldErrors.transactionDate ? "transaction-date-error" : undefined
              }
              onChange={(nextDate) => {
                setTransactionDate(nextDate);
                setFieldErrors((current) => ({
                  ...current,
                  transactionDate: undefined,
                }));
              }}
            />
            {fieldErrors.transactionDate && (
              <p id="transaction-date-error" className="mt-1 text-sm text-danger">
                {fieldErrors.transactionDate}
              </p>
            )}
          </div>

          <div className="sm:col-span-2">
            <label
              className="mb-2 block text-sm text-text"
              htmlFor="description"
            >
              Description{" "}
              <span className="text-xs font-normal text-muted">(optional)</span>
            </label>
            <input
              id="description"
              name="description"
              autoComplete="off"
              className={inputClass}
              placeholder="e.g., Weekly groceries"
              maxLength={500}
              value={description}
              aria-invalid={Boolean(fieldErrors.description)}
              aria-describedby={
                fieldErrors.description ? "description-error" : "description-help"
              }
              onChange={(event) => {
                setDescription(event.target.value);
                setFieldErrors((current) => ({
                  ...current,
                  description: undefined,
                }));
              }}
            />
            <p
              id={fieldErrors.description ? "description-error" : "description-help"}
              className={`mt-1 text-sm ${fieldErrors.description ? "text-danger" : "text-muted"}`}
            >
              {fieldErrors.description ?? `${description.length}/500 characters`}
            </p>
          </div>

          <div className="flex flex-col-reverse gap-3 sm:col-span-2 sm:flex-row sm:justify-end">
            <button
              type="button"
              onClick={closeForm}
              disabled={saving}
              className="cursor-pointer rounded-xl border border-border px-5 py-3 font-medium text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60"
            >
              Cancel
            </button>

            <div
              title={
                putNeedsChanges
                  ? `Fields still to change: ${unchangedPutFields.join(", ")}`
                  : undefined
              }
            >
              <button
                type="submit"
                disabled={saving || putNeedsChanges || (type === "expense" && !editingTransaction && transactionDate.startsWith(currentMonth) && budgetCheckLoading)}
                className="cursor-pointer rounded-xl bg-primary px-5 py-3 font-semibold text-background transition duration-200 hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-lg hover:shadow-primary/20 active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
              >
                {saving
                  ? "Saving..."
                  : editingTransaction
                    ? `Save with ${updateMethod}`
                    : "Add transaction"}
              </button>
            </div>
          </div>
          </form>
        </div>
      )}

      <section className="mt-9 rounded-2xl border border-border bg-surface p-5 shadow-sm sm:p-7">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div>
            <h2 className="text-xl font-bold tracking-tight text-text">History</h2>
            <p className="mt-1 text-sm text-muted">
              {totalTransactions === 0
                ? "0 transactions"
                : `Showing ${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, totalTransactions)} of ${totalTransactions} transactions`}
            </p>
          </div>

          <div className="flex rounded-xl border border-border bg-surface p-1">
            {(
              [
                ["all", "All"],
                ["income", "Income"],
                ["expense", "Expenses"],
              ] as const
            ).map(([value, label]) => (
              <button
                key={value}
                type="button"
                aria-pressed={filter === value}
                onClick={() => {
                  setPage(1);
                  setFilter(value);
                }}
                className={`cursor-pointer rounded-lg px-3 py-2 text-sm transition ${
                  filter === value
                    ? "bg-accent text-background"
                    : "text-muted hover:text-text"
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-5 rounded-2xl border border-border/70 bg-background/55 p-3 sm:p-4">
          <div className="grid min-w-0 gap-3 sm:grid-cols-2 xl:grid-cols-[minmax(0,1fr)_minmax(0,1fr)_auto]">
            <label className="block min-w-0 text-xs font-semibold text-muted">Category
              <div className="mt-1.5"><ThemedSelect id="transaction-category-filter" ariaLabel="Filter by category" value={categoryFilter} placeholder="All categories" options={[{ value: "", label: "All categories" }, ...availableCategories.map((item) => ({ value: item, label: formatCategory(item) }))]} onChange={(value) => { setCategoryFilter(value); setPage(1); }} /></div>
            </label>
            <label className="block min-w-0 text-xs font-semibold text-muted">Sort by
              <div className="mt-1.5"><ThemedSelect id="transaction-sort" ariaLabel="Sort transactions" value={sort} placeholder="Newest first" options={[{ value: "date-desc", label: "Newest first" }, { value: "date-asc", label: "Oldest first" }, { value: "amount-desc", label: "Highest amount" }, { value: "amount-asc", label: "Lowest amount" }]} onChange={(value) => { setSort(value as TransactionSort); setPage(1); }} /></div>
            </label>
            <button
              type="button"
              disabled={filter === "all" && !categoryFilter && !dateFrom && !dateTo && sort === "date-desc" && !searchQuery}
              onClick={() => {
                setFilter("all");
                setCategoryFilter("");
                setDateFrom("");
                setDateTo("");
                setSort("date-desc");
                setPage(1);
                if (searchQuery) {
                  const nextParams = new URLSearchParams(searchParams);
                  nextParams.delete("search");
                  setSearchParams(nextParams, { replace: true });
                }
              }}
              className="mt-auto inline-flex h-[46px] cursor-pointer items-center justify-center gap-2 rounded-xl border border-border px-4 text-sm font-semibold text-muted transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent disabled:cursor-default disabled:opacity-40 disabled:hover:border-border disabled:hover:bg-transparent disabled:hover:text-muted"
            >
              <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4"><path d="M3.5 7.5A6.5 6.5 0 0 1 15 4l1.5 1.5M16.5 3.5v2H14.5M16.5 12.5A6.5 6.5 0 0 1 5 16l-1.5-1.5M3.5 16.5v-2h2" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>
              Reset filters
            </button>
          </div>
          <div className="mt-3 grid min-w-0 grid-cols-2 gap-2.5 sm:gap-3">
            <div className="min-w-0 text-xs font-semibold text-muted">
              <span className="mb-1.5 block">From date</span>
              <div className="flex min-w-0 items-center gap-1"><div className="min-w-0 flex-1"><DatePicker id="history-date-from" value={dateFrom} onChange={(value) => { setDateFrom(value); setPage(1); }} /></div><button type="button" onClick={() => { setDateFrom(""); setPage(1); }} disabled={!dateFrom} aria-label="Clear start date" className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-muted transition hover:border-accent/50 hover:text-accent disabled:cursor-default disabled:opacity-35">×</button></div>
            </div>
            <div className="min-w-0 text-xs font-semibold text-muted">
              <span className="mb-1.5 block">To date</span>
              <div className="flex min-w-0 items-center gap-1"><div className="min-w-0 flex-1"><DatePicker id="history-date-to" value={dateTo} onChange={(value) => { setDateTo(value); setPage(1); }} /></div><button type="button" onClick={() => { setDateTo(""); setPage(1); }} disabled={!dateTo} aria-label="Clear end date" className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-muted transition hover:border-accent/50 hover:text-accent disabled:cursor-default disabled:opacity-35">×</button></div>
            </div>
          </div>
          {dateFrom && dateTo && dateFrom > dateTo && <p className="mt-2 text-xs font-medium text-danger">The start date must be on or before the end date.</p>}
        </div>

        <div className="mt-4 space-y-3">
          {loadingList && <PageState kind="loading" title="Loading transactions" message="Fetching this page of your activity…" />}

          {!loadingList && listError && (
            <PageState
              kind="error"
              title="Transactions could not be loaded"
              message={listError}
              actionLabel="Try again"
              onAction={() => {
                setLoadingList(true);
                setListError("");
                loadTransactions().catch((err: unknown) => setListError(err instanceof Error ? err.message : "Could not load transactions.")).finally(() => setLoadingList(false));
              }}
            />
          )}

          {!loadingList && !listError && transactions.length === 0 && (
            <PageState
              kind="empty"
              title={filter === "all" ? "No transactions yet" : "No matching transactions"}
              message={filter === "all" ? "Add your first transaction to start building your financial history." : "Try another type filter or adjust your search."}
            />
          )}

          {!loadingList && !listError && transactions.map((transaction) => (
            <article
              key={transaction.id}
              className="transaction-row group/row relative flex flex-col gap-4 rounded-xl border border-border bg-surface p-4 transition duration-200 hover:border-accent/40 hover:shadow-md sm:flex-row sm:items-center sm:justify-between sm:p-5"
            >
              <div className="flex min-w-0 items-start gap-4">
                <span
                  aria-hidden="true"
                  className={`mt-0.5 flex size-11 shrink-0 items-center justify-center rounded-2xl border ${
                    transaction.type === "income"
                      ? "border-accent/20 bg-accent/10 text-accent"
                      : "border-primary/20 bg-primary/10 text-primary"
                  }`}
                >
                  <svg viewBox="0 0 24 24" fill="none" className="size-5" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
                    {transaction.type === "income" ? (
                      <><path d="M12 4v12"/><path d="m7 11 5 5 5-5"/><path d="M5 20h14"/></>
                    ) : (
                      <><path d="M12 20V8"/><path d="m7 13 5-5 5 5"/><path d="M5 4h14"/></>
                    )}
                  </svg>
                </span>

                <div className="min-w-0">
                  <p className="truncate font-semibold text-text">
                    {transaction.description || transaction.category}
                  </p>
                  <div className="mt-2 flex flex-wrap items-center gap-2 text-xs">
                    <span
                      className="rounded-full border px-2.5 py-1 font-medium"
                      style={getCategoryChipStyle(transaction.category)}
                    >
                      {formatCategory(transaction.category)}
                    </span>
                    <span className="text-muted/80">
                      {formatDate(transaction.transaction_date)}
                    </span>
                  </div>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-2 sm:justify-end">
                <div
                  className={`mr-auto flex items-baseline gap-2 sm:mr-2 sm:block sm:text-right ${
                    transaction.type === "income"
                      ? "text-accent"
                      : "text-primary"
                  }`}
                >
                  <span className="text-[10px] font-bold uppercase tracking-[0.12em] sm:block">{transaction.type === "income" ? "Income" : "Expense"}</span>
                  <span className="text-base font-bold text-text">
                    {transaction.type === "income" ? "+" : "−"}{formatAmount(Number(transaction.amount))}
                  </span>
                </div>

                <button
                  type="button"
                  onClick={() => openEditForm(transaction, "PATCH")}
                  className="cursor-pointer rounded-lg border border-border px-3 py-2 text-sm text-muted transition hover:border-accent hover:text-accent"
                >
                  Edit
                </button>

                <button
                  type="button"
                  onClick={() => setTransactionToDelete(transaction)}
                  className="cursor-pointer rounded-lg border border-danger/40 px-3 py-2 text-sm text-danger transition hover:bg-danger/10"
                >
                  Delete
                </button>
              </div>
            </article>
          ))}
        </div>

        <div className={`${listError ? "hidden" : ""} mt-6 flex flex-wrap items-center justify-between gap-3`}>
          <p className="text-sm text-muted">
            Page {totalPages === 0 ? 0 : page} of {totalPages}
          </p>
          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => setPage((current) => Math.max(1, current - 1))}
              disabled={loadingList || page <= 1}
              className="cursor-pointer rounded-xl border border-border px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
            >
              Previous
            </button>
            <button
              type="button"
              onClick={() => setPage((current) => Math.min(totalPages, current + 1))}
              disabled={loadingList || page >= totalPages}
              className="cursor-pointer rounded-xl border border-border px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-50"
            >
              Next
            </button>
          </div>
        </div>
      </section>

      {showImport && (
        <div
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget && !csvImporting) setShowImport(false); }}
          className="fixed inset-0 z-[210] flex items-center justify-center overflow-y-auto bg-black/75 p-3 backdrop-blur-sm sm:p-6"
        >
          <section role="dialog" aria-modal="true" aria-labelledby="csv-import-title" className="my-auto flex max-h-[calc(100dvh-1.5rem)] w-full max-w-5xl flex-col overflow-hidden rounded-[26px] border border-border bg-surface shadow-2xl sm:max-h-[calc(100dvh-3rem)]">
            <div className="flex items-start justify-between gap-4 border-b border-border/70 p-5 sm:p-6">
              <div className="min-w-0">
                <p className="text-[10px] font-bold uppercase tracking-[0.18em] text-accent">Bring your history with you</p>
                <h2 id="csv-import-title" className="mt-1 text-xl font-bold text-text sm:text-2xl">Import transactions</h2>
                <p className="mt-1 text-sm leading-5 text-muted">Upload a CSV, review the rows, then import the valid transactions.</p>
              </div>
              <button type="button" disabled={csvImporting} onClick={() => setShowImport(false)} aria-label="Close CSV import" className="flex size-9 shrink-0 cursor-pointer items-center justify-center rounded-xl border border-border text-muted transition hover:border-accent/50 hover:text-accent disabled:opacity-50">×</button>
            </div>

            <div className="themed-scrollbar min-h-0 flex-1 space-y-4 overflow-y-auto p-5 sm:p-6">
              <div className="flex flex-col gap-3 rounded-2xl border border-border/70 bg-background/55 p-4 sm:flex-row sm:items-center sm:justify-between">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-text">Choose a CSV file</p>
                  <p className="mt-1 text-xs leading-5 text-muted">Required columns: type, amount, category, date. Description is optional. Comma and semicolon separators are supported.</p>
                </div>
                <label className="inline-flex shrink-0 cursor-pointer items-center justify-center gap-2 rounded-xl border border-border bg-surface px-4 py-2.5 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent focus-within:ring-2 focus-within:ring-accent/30">
                  <UploadIcon /> Browse files
                  <input type="file" accept=".csv,text/csv" onChange={handleCsvFileChange} disabled={csvReading || csvImporting} className="sr-only" />
                </label>
              </div>

              {csvFileName && <p className="truncate text-xs text-muted">Selected file: <span className="font-semibold text-text">{csvFileName}</span></p>}
              {csvReading && <p role="status" className="rounded-xl border border-border bg-background/60 px-4 py-3 text-sm text-muted">Reading and checking your file…</p>}
              {csvPreview?.error && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-sm text-danger">{csvPreview.error}</p>}

              {csvPreview && !csvPreview.error && (
                <>
                  <div className="grid gap-3 sm:grid-cols-3">
                    <ImportCountCard label="Rows found" value={String(csvPreview.rows.length)} tone="neutral" />
                    <ImportCountCard label="Ready to import" value={String(importableRows.length)} tone="good" />
                    <ImportCountCard label="Needs attention" value={String(invalidImportRows.length)} tone={invalidImportRows.length ? "warning" : "neutral"} />
                  </div>
                  {invalidImportRows.length > 0 && <p className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-xs leading-5 text-text">Rows with errors will be skipped. Valid rows are saved together; fix the listed rows in your CSV and upload it again to import them.</p>}
                  <div className="overflow-hidden rounded-2xl border border-border/70">
                    <div className="themed-scrollbar max-h-[min(42vh,26rem)] overflow-auto">
                      <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-background text-[10px] uppercase tracking-wide text-muted">
                          <tr><th className="px-3 py-3 font-bold">Line</th><th className="px-3 py-3 font-bold">Type</th><th className="px-3 py-3 font-bold">Amount</th><th className="px-3 py-3 font-bold">Category</th><th className="px-3 py-3 font-bold">Date</th><th className="px-3 py-3 font-bold">Description</th><th className="px-3 py-3 font-bold">Validation</th></tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {csvPreview.rows.map((row) => <tr key={row.line} className={row.errors.length ? "bg-danger/5" : "hover:bg-background/45"}>
                            <td className="px-3 py-3 tabular-nums text-muted">{row.line}</td>
                            <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[10px] font-bold uppercase ${row.transaction?.type === "income" ? "bg-accent/10 text-accent" : row.transaction?.type === "expense" ? "bg-primary/10 text-primary" : "bg-danger/10 text-danger"}`}>{row.transaction?.type ?? (row.values.type || "—")}</span></td>
                            <td className="px-3 py-3 font-semibold tabular-nums text-text">{row.transaction ? formatAmount(Number(row.transaction.amount)) : row.values.amount || "—"}</td>
                            <td className="max-w-52 truncate px-3 py-3 text-text">{row.values.category || "—"}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-muted">{row.transaction?.transaction_date ?? (row.values.date || "—")}</td>
                            <td className="max-w-60 truncate px-3 py-3 text-muted">{row.values.description || "—"}</td>
                            <td className="max-w-72 px-3 py-3">{row.errors.length ? <ul className="space-y-1 text-danger">{row.errors.map((error) => <li key={error}>{error}</li>)}</ul> : <span className="font-semibold text-accent">Ready</span>}</td>
                          </tr>)}
                        </tbody>
                      </table>
                    </div>
                  </div>
                  <p className="text-[11px] leading-5 text-muted">Up to {CSV_IMPORT_LIMIT} rows per import. Imported transactions are assigned to your account; any user ID column in the file is ignored.</p>
                </>
              )}
            </div>

            <div className="flex flex-col-reverse gap-2 border-t border-border/70 p-4 sm:flex-row sm:justify-end sm:p-5">
              <button type="button" disabled={csvImporting} onClick={() => setShowImport(false)} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-50">Cancel</button>
              <button type="button" disabled={csvReading || csvImporting || !importableRows.length} onClick={() => { void submitCsvImport(); }} className="cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">{csvImporting ? "Importing…" : `Import ${importableRows.length} valid ${importableRows.length === 1 ? "transaction" : "transactions"}`}</button>
            </div>
          </section>
        </div>
      )}

      {transactionToDelete && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm"
          role="presentation"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !deleting) {
              setTransactionToDelete(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="delete-title"
            className="w-full max-w-md rounded-2xl border border-border bg-surface p-6 shadow-2xl"
          >
            <p className="text-sm font-semibold uppercase tracking-wider text-danger">
              Confirmation
            </p>
            <h2 id="delete-title" className="mt-2 text-xl font-bold text-text">
              Delete this transaction?
            </h2>
            <p className="mt-2 text-sm text-muted">
              “
              {transactionToDelete.description ||
                transactionToDelete.category}
              ” will be permanently deleted.
            </p>

            <div className="mt-6 flex justify-end gap-3">
              <button
                type="button"
                disabled={deleting}
                onClick={() => setTransactionToDelete(null)}
                className="cursor-pointer rounded-xl border border-border px-4 py-2 text-sm text-muted transition hover:border-accent hover:text-text disabled:cursor-not-allowed disabled:opacity-60"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={deleting}
                onClick={confirmDelete}
                className="cursor-pointer rounded-xl bg-danger px-4 py-2 text-sm font-semibold text-background transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-60"
              >
                {deleting ? "Deleting..." : "Yes, delete"}
              </button>
            </div>
          </section>
        </div>
      )}

      {showBudgetConfirm && checkedBudget && (
        <div role="presentation" className="fixed inset-0 z-[230] flex items-center justify-center bg-black/75 p-4 backdrop-blur-sm">
          <section role="alertdialog" aria-modal="true" aria-labelledby="budget-confirm-title" className="w-full max-w-md rounded-[26px] border border-danger/35 bg-surface p-6 shadow-2xl shadow-danger/10">
            <span className="flex size-12 items-center justify-center rounded-2xl border border-danger/25 bg-danger/10 text-danger"><LimitIcon /></span>
            <p className="mt-5 text-[10px] font-bold uppercase tracking-[0.18em] text-danger">Monthly limit warning</p>
            <h2 id="budget-confirm-title" className="mt-2 text-xl font-bold text-text">This exceeds your limit. Continue?</h2>
            <p className="mt-2 text-sm leading-6 text-muted">This expense would bring {checkedBudget.category} spending{checkedBudget.is_shared ? ` in ${checkedBudget.group_name ?? "your shared group"}` : ""} to <strong className="text-text">{formatAmount(projectedSpend)}</strong>, which is <strong className="text-danger">{formatAmount(budgetExceededBy)} over</strong> {checkedBudget.is_shared ? "the group’s" : "your"} {formatAmount(Number(checkedBudget.monthly_limit))} monthly limit.</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={saving} onClick={() => setShowBudgetConfirm(false)} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-60">Review expense</button>
              <button type="button" disabled={saving} onClick={() => { void saveTransaction(undefined, true); }} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:opacity-60">{saving ? "Saving…" : "Continue and add"}</button>
            </div>
          </section>
        </div>
      )}
    </PageLayout>
  );
}

function OverviewCard({
  label,
  value,
  accent,
}: {
  label: string;
  value: string;
  accent: string;
}) {
  return (
    <article className="rounded-2xl border border-border bg-surface p-5 shadow-sm transition duration-200 hover:-translate-y-0.5 hover:shadow-md">
      <p className="text-sm text-muted">{label}</p>
      <p className={`mt-2 text-xl font-bold ${accent}`}>{value}</p>
    </article>
  );
}

function ImportCountCard({ label, value, tone }: { label: string; value: string; tone: "neutral" | "good" | "warning" }) {
  const toneClass = tone === "good" ? "text-accent" : tone === "warning" ? "text-primary" : "text-text";
  return <div className="rounded-xl border border-border/70 bg-background/55 px-4 py-3"><p className="text-[10px] font-bold uppercase tracking-wide text-muted">{label}</p><p className={`mt-1 text-xl font-bold tabular-nums ${toneClass}`}>{value}</p></div>;
}

function UploadIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4"><path d="M10 13V3.5m0 0L6.5 7M10 3.5 13.5 7M4 11.5v4A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5v-4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function DownloadIcon() {
  return <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4"><path d="M10 3.5v9m0 0 3.5-3.5M10 12.5 6.5 9M4 14v1.5A1.5 1.5 0 0 0 5.5 17h9a1.5 1.5 0 0 0 1.5-1.5V14" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" /></svg>;
}

function StyledSelect({
  id,
  value,
  placeholder,
  options,
  disabled = false,
  invalid = false,
  ariaLabel,
  onChange,
}: {
  id: string;
  value: string;
  placeholder: string;
  options: { value: string; label: string }[];
  disabled?: boolean;
  invalid?: boolean;
  ariaLabel: string;
  onChange: (value: string) => void;
}) {
  const [open, setOpen] = useState(false);
  const selected = options.find((option) => option.value === value);

  return (
    <div className="relative">
      <button
        id={id}
        type="button"
        disabled={disabled}
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-invalid={invalid}
        onClick={() => setOpen((current) => !current)}
        className={`flex w-full cursor-pointer items-center justify-between rounded-xl border bg-surface px-4 py-3 text-left text-sm shadow-sm transition duration-200 hover:border-accent/60 focus:border-accent focus:outline-none focus:ring-4 focus:ring-accent/10 disabled:cursor-not-allowed disabled:bg-background disabled:text-muted/60 ${invalid ? "border-danger" : "border-border"}`}
      >
        <span className={selected ? "font-medium text-text" : "text-muted"}>
          {selected?.label ?? placeholder}
        </span>
        <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className={`size-4 text-muted transition-transform ${open ? "rotate-180" : ""}`}>
          <path d="m5 7.5 5 5 5-5" stroke="currentColor" strokeWidth="1.7" strokeLinecap="round" strokeLinejoin="round" />
        </svg>
      </button>
      {open && !disabled && (
        <>
          <button aria-label="Close category options" tabIndex={-1} className="fixed inset-0 z-20 cursor-default" onClick={() => setOpen(false)} />
        <div role="listbox" aria-label={ariaLabel} className="themed-scrollbar absolute left-0 top-[calc(100%+8px)] z-30 max-h-64 w-full overflow-y-auto rounded-2xl border border-border bg-surface p-1.5 shadow-xl shadow-black/15">
            {options.map((option, index) => (
              <button
                key={option.value}
                type="button"
                role="option"
                aria-selected={value === option.value}
                onClick={() => {
                  onChange(option.value);
                  setOpen(false);
                }}
                className={`flex w-full cursor-pointer items-center gap-3 rounded-xl px-3 py-2.5 text-left text-sm transition hover:bg-accent/10 ${value === option.value ? "bg-accent/10 font-semibold text-accent" : "text-text"}`}
              >
                <span className={`flex size-7 items-center justify-center rounded-lg text-xs font-bold ${value === option.value ? "bg-accent text-white" : "bg-background text-muted"}`}>
                  {String(index + 1).padStart(2, "0")}
                </span>
                {option.label}
                {value === option.value && <span className="ml-auto text-accent">✓</span>}
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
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

function LimitIcon() {
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className="size-4"><path d="M4 19V5M4 19h16"/><path d="m7 15 4-4 3 2 5-6"/><path d="M16 7h3v3"/></svg>;
}

function formatAmount(amount: number) {
  return new Intl.NumberFormat("en-US", {
    minimumFractionDigits: 2,
    maximumFractionDigits: 2,
  }).format(amount);
}

function formatDate(value: string) {
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("en-US", {
    month: "short",
    day: "numeric",
    year: "numeric",
  }).format(date);
}
