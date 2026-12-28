import { useCallback, useEffect, useRef, useState, type ChangeEvent, type FormEvent, type ReactNode } from "react";
import { useSearchParams } from "react-router";
import { toast } from "sonner";

import CategoryIcon from "../components/CategoryIcon";
import { CountUp, SlideIn, TabIndicator } from "../components/Motion";
import PageLayout from "../components/PageLayout";
import DatePicker from "../components/DatePicker";
import PageState from "../components/PageState";
import ThemedSelect from "../components/ThemedSelect";
import { CSV_IMPORT_LIMIT, findDuplicateLines, previewTransactionsCsv, type CsvPreview, type CsvPreviewRow, type CsvTransaction } from "../lib/csvImport";
import { useExit, useRowSlide } from "../lib/motion";
import type { CategoryBudget } from "../types/financial";
import { addBudgetOverrunNotification, getDaysUntilDate } from "../lib/notifications";
import { awardRewardOnce, DAILY_TRANSACTION_QUEST_POINTS, formatReward, getDailyTransactionQuestActionId } from "../lib/rewards";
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
const filterOrder: TransactionFilter[] = ["all", "income", "expense"];

export default function TransactionsPage() {
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [availableCategories, setAvailableCategories] = useState<string[]>([]);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [totalTransactions, setTotalTransactions] = useState(0);
  const [unfilteredTotal, setUnfilteredTotal] = useState<number | null>(null);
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
  const [duplicateLines, setDuplicateLines] = useState(new Set<number>());
  const [duplicateCheckFailed, setDuplicateCheckFailed] = useState(false);
  const [selectedLines, setSelectedLines] = useState(new Set<number>());
  const [csvReading, setCsvReading] = useState(false);
  const [csvImporting, setCsvImporting] = useState(false);
  const [exporting, setExporting] = useState(false);
  const [editingTransaction, setEditingTransaction] =
    useState<Transaction | null>(null);
  const [updateMethod, setUpdateMethod] = useState<UpdateMethod>("PATCH");
  const [openMenuId, setOpenMenuId] = useState<number | null>(null);
  const [transactionToDelete, setTransactionToDelete] =
    useState<Transaction | null>(null);
  const [filter, setFilter] = useState<TransactionFilter>("all");
  const [categoryFilter, setCategoryFilter] = useState("");
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [showFilters, setShowFilters] = useState(false);
  const [sort, setSort] = useState<TransactionSort>("date-desc");
  // The filter and sort of the rows on screen; the old rows stay until the new ones arrive.
  const [shown, setShown] = useState({ filter, sort });
  const latestRequest = useRef(0);
  const { listRef, capture } = useRowSlide<HTMLDivElement>(shown.sort);
  const filtersMounted = useExit(showFilters);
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
    const request = ++latestRequest.current;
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
    if (request !== latestRequest.current) return data;
    capture();
    setShown({ filter: filterToLoad, sort });
    setTransactions(data.items);
    setAvailableCategories(data.categories ?? []);
    setTotalTransactions(data.total);
    setTotalPages(data.total_pages);
    return data;
  }, [page, filter, categoryFilter, dateFrom, dateTo, sort, searchQuery, capture]);

  const loadBudgets = useCallback(async () => {
    const response = await fetch(`${API_URL}/api/v1/budgets`, {
      headers: { Authorization: `Bearer ${getToken()}` },
    });
    if (!response.ok) throw new Error(await getErrorMessage(response));
    setMonthlyBudgets(await response.json() as CategoryBudget[]);
  }, []);

  const loadSummary = useCallback(async () => {
    setSummaryError("");
    const headers = { Authorization: `Bearer ${getToken()}` };
    const [response, countResponse] = await Promise.all([
      fetch(`${API_URL}/api/v1/dashboard/summary`, { headers }),
      // The summary has no count, and the list returns only the filtered one.
      fetch(`${API_URL}/api/v1/transactions/history?page_size=1`, { headers }).catch(() => null),
    ]);
    if (!response.ok) throw new Error(await getErrorMessage(response));
    setSummary((await response.json()) as Summary);
    setUnfilteredTotal(countResponse?.ok ? (await countResponse.json() as TransactionPage).total : null);
  }, []);

  useEffect(() => {
    let active = true;
    setLoadingList(true);
    setListError("");
    loadTransactions()
      .catch((err: unknown) => {
        if (!active) return;
        setTransactions([]);
        setListError(err instanceof Error ? err.message : "Could not load transactions.");
      })
      .finally(() => { if (active) setLoadingList(false); });
    return () => { active = false; };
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
  const selectedRows = importableRows.filter((row) => selectedLines.has(row.line));
  const readyRows = importableRows.filter((row) => !duplicateLines.has(row.line));
  const allReadySelected = readyRows.length > 0 && readyRows.every((row) => selectedLines.has(row.line));

  const clearSearch = () => {
    const nextParams = new URLSearchParams(searchParams);
    nextParams.delete("search");
    setSearchParams(nextParams, { replace: true });
  };
  const activeFilters = [
    { active: categoryFilter, label: formatCategory(categoryFilter), clear: () => setCategoryFilter("") },
    { active: dateFrom, label: dateFrom && `From ${formatDate(dateFrom)}`, clear: () => setDateFrom("") },
    { active: dateTo, label: dateTo && `To ${formatDate(dateTo)}`, clear: () => setDateTo("") },
    { active: searchQuery, label: `Search: ${searchQuery}`, clear: clearSearch },
  ].filter((item) => item.active);

  // Only the date order keeps the transactions of one day together.
  const groupedByDay = shown.sort.startsWith("date");
  const transactionGroups = groupedByDay
    ? [...new Set(transactions.map((transaction) => transaction.transaction_date))].map((date) => ({
        label: getDayLabel(date),
        items: transactions.filter((transaction) => transaction.transaction_date === date),
      }))
    : [{ label: "", items: transactions }];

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
      // Ignored: some responses, such as 204, have no JSON body.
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
      const preview = previewTransactionsCsv(await file.text());
      let existing: Transaction[] | null = null;
      if (preview.rows.length) {
        try {
          const response = await fetch(`${API_URL}/api/v1/transactions`, { headers: { Authorization: `Bearer ${getToken()}` } });
          if (response.ok) existing = await response.json() as Transaction[];
        } catch {
          // Ignored: the dialog says that duplicates were not checked.
        }
      }
      const duplicates = findDuplicateLines(preview.rows, existing ?? []);
      setDuplicateCheckFailed(preview.rows.length > 0 && !existing);
      setDuplicateLines(duplicates);
      setSelectedLines(new Set(preview.rows.filter((row) => row.transaction && !duplicates.has(row.line)).map((row) => row.line)));
      setCsvPreview(preview);
    } catch {
      setCsvPreview({ rows: [], error: "The selected file could not be read." });
    } finally {
      setCsvReading(false);
    }
  }

  function toggleImportRow(line: number) {
    setSelectedLines((current) => {
      const next = new Set(current);
      if (!next.delete(line)) next.add(line);
      return next;
    });
  }

  /** Shown apart, so a saved change never looks like a failed one. */
  async function refreshAfterChange(pageToLoad: number, budgetsError: string) {
    try {
      const history = await loadTransactions(pageToLoad, filter);
      const lastPage = Math.max(1, history.total_pages);
      if (pageToLoad > lastPage) setPage(lastPage);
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
    await loadBudgets().catch(() => toast.error(budgetsError));
  }

  async function submitCsvImport() {
    if (!selectedRows.length) return;
    setCsvImporting(true);
    try {
      const response = await fetch(`${API_URL}/api/v1/transactions/import`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${getToken()}`,
        },
        body: JSON.stringify({ transactions: selectedRows.map((row) => row.transaction) }),
      });
      if (!response.ok) throw new Error(await getErrorMessage(response));
      const imported = await response.json() as Transaction[];
      const skippedCount = (csvPreview?.rows.length ?? 0) - imported.length;
      const dailyQuestEarned = imported.length > 0
        && awardRewardOnce(getDailyTransactionQuestActionId(), DAILY_TRANSACTION_QUEST_POINTS);
      setShowImport(false);
      setCsvFileName("");
      setCsvPreview(null);
      setPage(1);
      toast.success(`${imported.length} ${imported.length === 1 ? "transaction" : "transactions"} imported.`, {
        description: [
          skippedCount ? `${skippedCount} ${skippedCount === 1 ? "row was" : "rows were"} skipped.` : "Your transaction history has been updated.",
          dailyQuestEarned ? `Daily transaction quest complete · ${formatReward(DAILY_TRANSACTION_QUEST_POINTS)}.` : "",
        ].filter(Boolean).join(" "),
      });

      const today = new Date();
      const todayKey = `${today.getFullYear()}-${String(today.getMonth() + 1).padStart(2, "0")}-${String(today.getDate()).padStart(2, "0")}`;
      if (imported.some((transaction) => transaction.transaction_date === todayKey)) {
        window.dispatchEvent(new CustomEvent("cashflow:transaction-created", { detail: todayKey }));
      }

      await refreshAfterChange(1, "Transactions imported, but monthly limits could not be refreshed.");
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
      closeForm();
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
          description: `${checkedBudget.is_shared ? `${checkedBudget.group_name} · ` : ""}${checkedBudget.category} is now ${formatAmount(budgetExceededBy)} over its monthly limit.${dailyQuestEarned ? ` Daily quest complete · ${formatReward(DAILY_TRANSACTION_QUEST_POINTS)}.` : ""}`,
        });
      }

      if (!isEditing) {
        window.dispatchEvent(new CustomEvent("cashflow:transaction-created", {
          detail: transactionDate,
        }));
      }

      if (!budgetWouldBeExceeded) {
        toast.success(
          !isEditing
            ? "Transaction added."
            : updateMethod === "PUT"
              ? "Transaction replaced."
              : "Transaction updated.",
          !isEditing && dailyQuestEarned
            ? { description: `Daily transaction quest complete · ${formatReward(DAILY_TRANSACTION_QUEST_POINTS)}.` }
            : undefined,
        );
      }

      if (!isEditing) setPage(1);
      await refreshAfterChange(isEditing ? page : 1, "Transaction saved, but monthly limits could not be refreshed.");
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

      if (editingTransaction?.id === transactionToDelete.id) {
        closeForm();
      }

      setTransactionToDelete(null);
      toast.success("Transaction deleted.");
      await refreshAfterChange(page, "Transaction deleted, but monthly limits could not be refreshed.");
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
    <PageLayout
      title="Transactions"
      actions={<>
        <button type="button" onClick={() => { void exportTransactionsCsv(); }} disabled={exporting || totalTransactions === 0} className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent disabled:cursor-not-allowed disabled:opacity-45 sm:flex-none sm:px-4">
          {exporting ? <span className="size-4 animate-spin rounded-full border-2 border-current border-r-transparent" aria-hidden="true" /> : <span className="hidden sm:block"><DownloadIcon /></span>}
          {exporting ? "Exporting…" : "Export CSV"}
        </button>
        <button type="button" onClick={() => { setCsvFileName(""); setCsvPreview(null); setShowImport(true); }} className="inline-flex flex-1 cursor-pointer items-center justify-center gap-2 whitespace-nowrap rounded-xl border border-border px-3 py-2.5 text-sm font-semibold text-text transition hover:border-accent/50 hover:bg-accent/10 hover:text-accent sm:flex-none sm:px-4">
          <span className="hidden sm:block"><UploadIcon /></span> Import CSV
        </button>
        <button type="button" onClick={openCreateForm} className="flex-1 cursor-pointer whitespace-nowrap rounded-xl bg-accent px-3 py-[11px] text-sm font-semibold text-white transition hover:opacity-85 sm:flex-none sm:px-4">Add transaction</button>
      </>}
    >
      {summaryError && (
        <PageState
          kind="error"
          title="The account summary could not be loaded"
          message={summaryError}
          actionLabel="Retry summary"
          onAction={() => { void loadSummary().catch((err: unknown) => setSummaryError(err instanceof Error ? err.message : "Could not load the account summary.")); }}
          className="mb-4"
        />
      )}

        <section aria-label="Totals" className="grid divide-y divide-border rounded-2xl border border-border bg-surface shadow-sm sm:grid-cols-3 sm:divide-x sm:divide-y-0">
        <OverviewCard
          label="Transactions"
          value={unfilteredTotal !== null && (filter !== "all" || activeFilters.length > 0) ? <><CountUp value={totalTransactions} /> of {unfilteredTotal}</> : <CountUp value={totalTransactions} />}
          accent="text-text"
        />
        <OverviewCard
          label="Income"
          value={summary ? <CountUp value={Number(summary.total_income)} format={formatAmount} /> : "—"}
          accent="text-cashflow-income"
          dimmed={filter === "expense"}
        />
        <OverviewCard
          label="Expenses"
          value={summary ? <CountUp value={Number(summary.total_expenses)} format={formatAmount} /> : "—"}
          accent="text-cashflow-expense"
          dimmed={filter === "income"}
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
              <h2 id="transaction-form-title" className="text-2xl font-bold tracking-tight text-text">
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
              <div className="tab-group flex flex-wrap gap-2">
                <TabIndicator className={`accent-mark rounded-lg ${updateMethod === "PATCH" ? "bg-accent/15" : "bg-primary/15"}`} />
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
            <div className="tab-group grid grid-cols-2 rounded-2xl border border-border/70 bg-background p-1.5">
              <TabIndicator className={`rounded-xl ${type === "expense" ? "bg-cashflow-expense" : "bg-cashflow-income"}`} />
              <button
                type="button"
                aria-pressed={type === "expense"}
                onClick={() => chooseType("expense")}
                  className={`cursor-pointer rounded-xl px-4 py-3 text-sm font-semibold transition ${
                  type === "expense"
                    ? "bg-cashflow-expense text-background"
                    : "text-muted hover:bg-background hover:text-text"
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
                    ? "bg-cashflow-income text-background"
                    : "text-muted hover:bg-background hover:text-text"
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
                className="cursor-pointer rounded-xl bg-primary px-5 py-3 font-semibold text-background transition duration-200 hover:-translate-y-0.5 hover:bg-primary-hover hover:shadow-lg hover:shadow-primary/20 disabled:cursor-not-allowed disabled:opacity-50 disabled:hover:translate-y-0 disabled:hover:shadow-none"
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

      <section aria-label="Transaction history" className="mt-6 rounded-2xl border border-border bg-surface p-4 shadow-sm sm:p-7">
        <div className={`relative flex flex-wrap items-center justify-between gap-3 ${filtersMounted ? "z-50" : ""}`}>
          <div className="tab-group flex rounded-xl border border-border bg-surface p-1">
            <TabIndicator className={`accent-mark rounded-lg ${filter === "all" ? "bg-accent" : filter === "income" ? "bg-cashflow-income" : "bg-cashflow-expense"}`} />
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
                    ? value === "all" ? "bg-accent text-white" : `${value === "income" ? "bg-cashflow-income" : "bg-cashflow-expense"} text-background`
                    : "text-muted hover:text-text"
                }`}
              >
                {label}
              </button>
            ))}
          </div>

          <div className="flex w-full items-center gap-2 sm:w-auto">
            <div onKeyDown={(event) => { if (event.key === "Escape" && showFilters) { setShowFilters(false); event.currentTarget.querySelector("button")?.focus(); } }}>
              <button type="button" aria-label={activeFilters.length ? `Filters, ${activeFilters.length} active` : "Filters"} aria-expanded={showFilters} aria-controls="transaction-filters" onClick={() => setShowFilters((current) => !current)} className="inline-flex cursor-pointer items-center gap-2 rounded-xl border border-border bg-surface px-4 py-3 text-sm font-semibold text-text shadow-sm transition hover:border-accent/60">
                <svg aria-hidden="true" viewBox="0 0 20 20" fill="none" className="size-4 text-muted"><path d="M3 5.5h14M5.5 10h9M8 14.5h4" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" /></svg>
                Filters
                {activeFilters.length > 0 && <span className="accent-mark"><span className="flex size-5 items-center justify-center rounded-full bg-accent text-xs font-bold tabular-nums text-white">{activeFilters.length}</span></span>}
              </button>
              {showFilters && <button type="button" tabIndex={-1} aria-label="Close filters" onClick={() => setShowFilters(false)} className="fixed inset-0 cursor-default" />}
              {filtersMounted && (
                <div id="transaction-filters" role="group" aria-label="Filters" inert={!showFilters} className="growing-panel absolute right-0 top-full mt-2 w-full space-y-4 rounded-2xl border border-border bg-surface p-4 shadow-2xl sm:w-80">
                  <div className="text-sm font-semibold text-muted"><span className="mb-1.5 block">Category</span><ThemedSelect id="transaction-category-filter" ariaLabel="Filter by category" value={categoryFilter} placeholder="All categories" options={[{ value: "", label: "All categories" }, ...availableCategories.map((item) => ({ value: item, label: formatCategory(item) }))]} onChange={(value) => { setCategoryFilter(value); setPage(1); }} /></div>
                  <div className="text-sm font-semibold text-muted"><label htmlFor="history-date-from" className="mb-1.5 block">From date</label><DatePicker id="history-date-from" value={dateFrom} onChange={(value) => { setDateFrom(value); setPage(1); }} /></div>
                  <div className="text-sm font-semibold text-muted"><label htmlFor="history-date-to" className="mb-1.5 block">To date</label><DatePicker id="history-date-to" value={dateTo} onChange={(value) => { setDateTo(value); setPage(1); }} /></div>
                  {dateFrom && dateTo && dateFrom > dateTo && <p className="text-xs font-medium text-danger">The start date must be on or before the end date.</p>}
                  <button type="button" disabled={activeFilters.length === 0} onClick={() => { setCategoryFilter(""); setDateFrom(""); setDateTo(""); if (searchQuery) clearSearch(); setPage(1); }} className="w-full cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-text transition hover:border-accent/60 disabled:cursor-default disabled:opacity-40 disabled:hover:border-border">Reset</button>
                </div>
              )}
            </div>
            <div className="min-w-0 flex-1 sm:w-44 sm:flex-none"><ThemedSelect id="transaction-sort" ariaLabel="Sort transactions" value={sort} placeholder="Newest first" options={[{ value: "date-desc", label: "Newest first" }, { value: "date-asc", label: "Oldest first" }, { value: "amount-desc", label: "Highest amount" }, { value: "amount-asc", label: "Lowest amount" }]} onChange={(value) => { setSort(value as TransactionSort); setPage(1); }} /></div>
          </div>
        </div>

        {activeFilters.length > 0 && <ul aria-label="Active filters" className="mt-3 flex flex-wrap gap-2">
          {activeFilters.map((item) => <li key={item.label} className="flex max-w-full items-center rounded-full border border-border bg-background pl-3 text-sm text-text">
            <span className="truncate">{item.label}</span>
            <button type="button" aria-label={`Remove filter ${item.label}`} onClick={() => { item.clear(); setPage(1); }} className="flex size-8 shrink-0 cursor-pointer items-center justify-center rounded-full text-muted transition hover:text-text">×</button>
          </li>)}
        </ul>}

        <SlideIn order={[filterOrder.indexOf(shown.filter)]}>
        <div ref={listRef} aria-busy={loadingList} className={`mt-4 space-y-3 transition-opacity duration-200 ${loadingList && transactions.length > 0 ? "opacity-60 delay-200" : ""}`}>
          {loadingList && transactions.length > 0 && <p role="status" className="sr-only">Loading transactions</p>}
          {loadingList && transactions.length === 0 && <PageState kind="loading" title="Loading transactions" message="Fetching this page of your activity…" />}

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
              title={filter === "all" && !activeFilters.length ? "No transactions yet" : "No matching transactions"}
              message={filter === "all" && !activeFilters.length ? "Add your first transaction to start building your financial history." : "Try another type or remove a filter."}
            />
          )}

          {!listError && transactionGroups.map((group) => <div key={group.label}>
            {group.label && <h2 data-row={`day-${group.label}`} className="mt-4 text-sm font-semibold text-muted">{group.label}</h2>}
            <ul className="divide-y divide-border/50">
            {group.items.map((transaction) => (
              <li key={transaction.id} data-row={transaction.id} className="group flex items-center gap-3 py-3.5 sm:gap-4">
                <CategoryIcon transaction={transaction} />
                <div className="min-w-0 flex-1">
                  <p className="truncate text-base font-medium text-text">{transaction.description || formatCategory(transaction.category)}</p>
                  <p className="mt-0.5 truncate text-sm text-muted">{[transaction.description && formatCategory(transaction.category), !groupedByDay && formatDate(transaction.transaction_date)].filter(Boolean).join(" · ")}</p>
                </div>
                <span className={`shrink-0 text-base font-semibold tabular-nums ${transaction.type === "income" ? "text-cashflow-income" : "text-cashflow-expense"}`}>{transaction.type === "income" ? "+" : "−"}{formatAmount(Number(transaction.amount))}</span>
                <div className={`relative ${openMenuId === transaction.id ? "z-40" : ""}`} onKeyDown={(event) => { if (event.key === "Escape") setOpenMenuId(null); }}>
                  <button type="button" aria-label={`Actions for ${transaction.description || formatCategory(transaction.category)}`} aria-expanded={openMenuId === transaction.id} onClick={() => setOpenMenuId((current) => current === transaction.id ? null : transaction.id)} className="flex size-10 cursor-pointer items-center justify-center rounded-lg text-xl text-muted transition group-hover:bg-background group-hover:text-text focus-visible:text-text">⋯</button>
                  {openMenuId === transaction.id && <>
                    <button type="button" tabIndex={-1} aria-label="Close actions" onClick={() => setOpenMenuId(null)} className="fixed inset-0 cursor-default" />
                    <div className="absolute right-0 top-full mt-1 w-36 rounded-xl border border-border bg-surface p-1 shadow-xl">
                      <button type="button" onClick={() => { setOpenMenuId(null); openEditForm(transaction, "PATCH"); }} className="w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm text-text transition hover:bg-background">Edit</button>
                      <button type="button" onClick={() => { setOpenMenuId(null); setTransactionToDelete(transaction); }} className="w-full cursor-pointer rounded-lg px-3 py-2 text-left text-sm text-danger transition hover:bg-danger/10">Delete</button>
                    </div>
                  </>}
                </div>
              </li>
            ))}
            </ul>
          </div>)}
        </div>
        </SlideIn>

        <div className={`${listError ? "hidden" : ""} mt-6 flex flex-wrap items-center justify-between gap-3`}>
          <p className="text-sm text-muted">
            {totalTransactions === 0
              ? "0 transactions"
              : `${(page - 1) * PAGE_SIZE + 1}–${Math.min(page * PAGE_SIZE, totalTransactions)} of ${totalTransactions} · Page ${page} of ${totalPages}`}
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
                <h2 id="csv-import-title" className="text-xl font-bold text-text sm:text-2xl">Import transactions</h2>
                <p className="mt-1 text-sm leading-5 text-muted">Upload a CSV, review the rows, then import the ones you select.</p>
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
                    <ImportCountCard label="Ready to import" value={String(readyRows.length)} tone="good" />
                    <ImportCountCard label="Needs attention" value={String(invalidImportRows.length)} tone={invalidImportRows.length ? "warning" : "neutral"} />
                  </div>
                  {invalidImportRows.length > 0 && <p className="rounded-xl border border-primary/25 bg-primary/10 px-4 py-3 text-xs leading-5 text-text">Rows with errors cannot be selected. Fix them in your CSV and upload it again to import them.</p>}
                  {duplicateLines.size > 0 && <p className="rounded-xl border border-border bg-background/60 px-4 py-3 text-xs leading-5 text-text">{duplicateLines.size} {duplicateLines.size === 1 ? "row matches a transaction" : "rows match transactions"} you already have, so {duplicateLines.size === 1 ? "it is" : "they are"} not selected. Tick {duplicateLines.size === 1 ? "it" : "them"} to import anyway.</p>}
                  {duplicateCheckFailed && <p role="alert" className="rounded-xl border border-danger/30 bg-danger/10 px-4 py-3 text-xs leading-5 text-text">Your existing transactions could not be loaded, so duplicates are not marked. Check the rows before importing.</p>}
                  <div className="overflow-hidden rounded-2xl border border-border/70">
                    <div className="themed-scrollbar max-h-[min(42vh,26rem)] overflow-auto">
                      <table className="w-full min-w-[900px] border-collapse text-left text-xs">
                        <thead className="sticky top-0 z-10 bg-background text-xs text-muted">
                          <tr><th className="accent-mark w-10 p-0"><label className="flex cursor-pointer justify-center p-3"><input type="checkbox" aria-label="Select all ready rows" checked={allReadySelected} disabled={csvImporting || readyRows.length === 0} ref={(input) => { if (input) input.indeterminate = selectedRows.length > 0 && !allReadySelected; }} onChange={() => setSelectedLines((current) => new Set(allReadySelected ? [] : [...current, ...readyRows.map((row) => row.line)]))} className="size-4 cursor-pointer accent-accent disabled:cursor-not-allowed" /></label></th><th className="px-3 py-3 font-bold">Line</th><th className="px-3 py-3 font-bold">Type</th><th className="px-3 py-3 font-bold">Amount</th><th className="px-3 py-3 font-bold">Category</th><th className="px-3 py-3 font-bold">Date</th><th className="px-3 py-3 font-bold">Description</th><th className="px-3 py-3 font-bold">Validation</th></tr>
                        </thead>
                        <tbody className="divide-y divide-border/60">
                          {csvPreview.rows.map((row) => <tr key={row.line} className={row.errors.length ? "bg-danger/5" : "hover:bg-background/45"}>
                            <td className="accent-mark p-0"><label className="flex cursor-pointer justify-center p-3"><input type="checkbox" aria-label={`Select line ${row.line}`} checked={selectedLines.has(row.line)} disabled={csvImporting || !row.transaction} onChange={() => toggleImportRow(row.line)} className="size-4 cursor-pointer accent-accent disabled:cursor-not-allowed disabled:opacity-50" /></label></td>
                            <td className="px-3 py-3 tabular-nums text-muted">{row.line}</td>
                            <td className="px-3 py-3"><span className={`rounded-full px-2 py-1 text-[11px] font-semibold capitalize ${row.transaction?.type === "income" ? "bg-current/5 text-cashflow-income" : row.transaction?.type === "expense" ? "bg-current/5 text-cashflow-expense" : "bg-danger/10 text-danger"}`}>{row.transaction?.type ?? (row.values.type || "—")}</span></td>
                            <td className="px-3 py-3 font-semibold tabular-nums text-text">{row.transaction ? formatAmount(Number(row.transaction.amount)) : row.values.amount || "—"}</td>
                            <td className="max-w-52 truncate px-3 py-3 text-text">{row.values.category || "—"}</td>
                            <td className="whitespace-nowrap px-3 py-3 text-muted">{row.transaction?.transaction_date ?? (row.values.date || "—")}</td>
                            <td className="max-w-60 truncate px-3 py-3 text-muted">{row.values.description || "—"}</td>
                            <td className="max-w-72 px-3 py-3">{row.errors.length ? <ul className="space-y-1 text-danger">{row.errors.map((error) => <li key={error}>{error}</li>)}</ul> : duplicateLines.has(row.line) ? <span className="font-semibold text-cashflow-warning">Possible duplicate</span> : <span className="font-semibold text-cashflow-income">Ready</span>}</td>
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
              <button type="button" disabled={csvReading || csvImporting || !selectedRows.length} onClick={() => { void submitCsvImport(); }} className="cursor-pointer rounded-xl bg-accent px-4 py-2.5 text-sm font-semibold text-white transition hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-50">{csvImporting ? "Importing…" : `Import ${selectedRows.length} selected`}</button>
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
            <h2 id="delete-title" className="text-xl font-bold text-text">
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
            <h2 id="budget-confirm-title" className="mt-5 text-xl font-bold text-text">This exceeds your limit. Continue?</h2>
            <p className="mt-2 text-sm leading-6 text-muted">This expense would bring {checkedBudget.category} spending{checkedBudget.is_shared ? ` in ${checkedBudget.group_name ?? "your shared group"}` : ""} to <strong className="text-text">{formatAmount(projectedSpend)}</strong>, which is <strong className="text-danger">{formatAmount(budgetExceededBy)} over</strong> {checkedBudget.is_shared ? "the group’s" : "your"} {formatAmount(Number(checkedBudget.monthly_limit))} monthly limit.</p>
            <div className="mt-6 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
              <button type="button" disabled={saving} onClick={() => setShowBudgetConfirm(false)} className="cursor-pointer rounded-xl border border-border px-4 py-2.5 text-sm font-semibold text-muted transition hover:text-text disabled:opacity-60">Review expense</button>
              <button type="button" disabled={saving} onClick={() => { void saveTransaction(undefined, true); }} className="cursor-pointer rounded-xl bg-danger px-4 py-2.5 text-sm font-semibold text-background transition hover:brightness-110 disabled:opacity-60">{saving ? "Saving…" : "Continue and add"}</button>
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
  dimmed = false,
}: {
  label: string;
  value: ReactNode;
  accent: string;
  dimmed?: boolean;
}) {
  return (
    <div className={`flex min-w-0 items-center justify-between gap-3 px-5 py-3 transition-opacity ${dimmed ? "opacity-40" : ""}`}>
      <p className="text-sm text-muted">{label}</p>
      <p className={`truncate text-base font-semibold tabular-nums ${accent}`}>{value}</p>
    </div>
  );
}

function ImportCountCard({ label, value, tone }: { label: string; value: string; tone: "neutral" | "good" | "warning" }) {
  const toneClass = tone === "good" ? "text-accent" : tone === "warning" ? "text-primary" : "text-text";
  return <div className="rounded-xl border border-border/70 bg-background/55 px-4 py-3"><p className="text-xs text-muted">{label}</p><p className={`mt-1 text-xl font-bold tabular-nums ${toneClass}`}>{value}</p></div>;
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

function getDayLabel(date: string) {
  const days = getDaysUntilDate(date);
  return days === 0 ? "Today" : days === -1 ? "Yesterday" : formatDate(date);
}
