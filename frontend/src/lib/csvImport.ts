export type CsvTransaction = {
  type: "income" | "expense";
  amount: string;
  category: string;
  description: string | null;
  transaction_date: string;
};

export type CsvPreviewRow = {
  line: number;
  transaction: CsvTransaction | null;
  errors: string[];
  values: { type: string; amount: string; category: string; date: string; description: string };
};

export type CsvPreview = {
  rows: CsvPreviewRow[];
  error?: string;
};

export const CSV_IMPORT_LIMIT = 500;

function normalizeHeader(value: string) {
  return value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/[\s_-]+/g, " ");
}

function chooseDelimiter(header: string) {
  const candidates = [",", ";", "\t"];
  let best = ",";
  let bestCount = -1;
  for (const candidate of candidates) {
    let count = 0;
    let quoted = false;
    for (let index = 0; index < header.length; index += 1) {
      if (header[index] === '"') {
        if (quoted && header[index + 1] === '"') index += 1;
        else quoted = !quoted;
      } else if (header[index] === candidate && !quoted) count += 1;
    }
    if (count > bestCount) {
      best = candidate;
      bestCount = count;
    }
  }
  return best;
}

function parseCsvRows(source: string, delimiter: string) {
  const rows: { cells: string[]; line: number }[] = [];
  let cells: string[] = [];
  let cell = "";
  let quoted = false;
  let line = 1;
  let rowStart = 1;

  for (let index = 0; index < source.length; index += 1) {
    const character = source[index];
    if (quoted) {
      if (character === '"' && source[index + 1] === '"') {
        cell += '"';
        index += 1;
      } else if (character === '"') {
        quoted = false;
      } else {
        cell += character;
        if (character === "\n") line += 1;
      }
      continue;
    }

    if (character === '"' && cell.length === 0) {
      quoted = true;
    } else if (character === delimiter) {
      cells.push(cell);
      cell = "";
    } else if (character === "\n" || character === "\r") {
      if (character === "\r" && source[index + 1] === "\n") index += 1;
      cells.push(cell);
      if (cells.some((value) => value.trim())) rows.push({ cells, line: rowStart });
      cells = [];
      cell = "";
      line += 1;
      rowStart = line;
    } else {
      cell += character;
    }
  }

  if (quoted) return { rows, error: "The CSV contains a quoted field that was not closed." };
  cells.push(cell);
  if (cells.some((value) => value.trim())) rows.push({ cells, line: rowStart });
  return { rows };
}

function parseType(value: string): "income" | "expense" | null {
  const normalized = value.trim().normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
  if (["income", "incomes", "venit", "venituri", "incasare", "incasari"].includes(normalized)) return "income";
  if (["expense", "expenses", "cheltuiala", "cheltuieli", "plata", "plati"].includes(normalized)) return "expense";
  return null;
}

function parseAmount(value: string) {
  let amount = value.trim().replace(/[\s\u00a0]/g, "").replace(/(ron|lei|eur|usd|€|\$)/gi, "");
  if (!amount) return null;

  const comma = amount.lastIndexOf(",");
  const dot = amount.lastIndexOf(".");
  const decimalIndex = Math.max(comma, dot);
  if (comma >= 0 && dot >= 0) {
    const integerPart = amount.slice(0, decimalIndex).replace(/[.,]/g, "");
    const fraction = amount.slice(decimalIndex + 1);
    amount = `${integerPart}.${fraction}`;
  } else if (decimalIndex >= 0) {
    const separator = amount[decimalIndex];
    const parts = amount.split(separator);
    const fraction = parts.at(-1) ?? "";
    const integerParts = parts.slice(0, -1);
    const groupedInteger = integerParts.length > 1
      && integerParts[0].length >= 1
      && integerParts[0].length <= 3
      && integerParts.slice(1).every((part) => part.length === 3);
    if (fraction.length >= 1 && fraction.length <= 2 && (parts.length === 2 || groupedInteger)) {
      amount = `${integerParts.join("")}.${fraction}`;
    } else if (fraction.length === 3 && (parts.length === 2 ? parts[0].length <= 3 : groupedInteger)) {
      amount = parts.join("");
    } else if (parts.length === 2) {
      amount = `${parts[0]}.${fraction}`;
    } else return null;
  }

  if (!/^\d+(\.\d{1,2})?$/.test(amount)) return null;
  const numeric = Number(amount);
  if (!Number.isFinite(numeric) || numeric <= 0 || numeric > 9_999_999_999.99) return null;
  return amount;
}

function validDate(year: number, month: number, day: number) {
  const date = new Date(Date.UTC(year, month - 1, day));
  if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day) return null;
  return `${year}-${String(month).padStart(2, "0")}-${String(day).padStart(2, "0")}`;
}

function parseDate(value: string) {
  const input = value.trim();
  let match = /^(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})$/.exec(input);
  if (match) return validDate(Number(match[1]), Number(match[2]), Number(match[3]));

  match = /^(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})$/.exec(input);
  if (!match) return null;
  let first = Number(match[1]);
  let second = Number(match[2]);
  const year = Number(match[3]);
  if (first <= 12 && second > 12) [first, second] = [second, first];
  return validDate(year, second, first);
}

const HEADER_ALIASES: Record<string, string[]> = {
  type: ["type", "transaction type", "tip"],
  amount: ["amount", "sum", "suma", "value", "valoare"],
  category: ["category", "categorie", "category name"],
  transaction_date: ["transaction date", "date", "data", "data tranzactiei"],
  description: ["description", "descriere", "details", "note", "detalii"],
};

export function previewTransactionsCsv(source: string): CsvPreview {
  const content = source.replace(/^\uFEFF/, "");
  const firstLine = content.split(/\r?\n/).find((line) => line.trim()) ?? "";
  const delimiter = chooseDelimiter(firstLine);
  const parsed = parseCsvRows(content, delimiter);
  if ("error" in parsed) return { rows: [], error: parsed.error };
  if (parsed.rows.length < 2) return { rows: [], error: "The CSV needs a header row and at least one transaction." };

  const [headerRow, ...dataRows] = parsed.rows;
  const headers = headerRow.cells.map(normalizeHeader);
  const columns: Record<string, number> = {};
  for (const [field, aliases] of Object.entries(HEADER_ALIASES)) {
    const index = headers.findIndex((header) => aliases.includes(header));
    if (index >= 0) columns[field] = index;
  }

  const required = ["type", "amount", "category", "transaction_date"];
  const missing = required.filter((field) => columns[field] === undefined);
  if (missing.length) return { rows: [], error: `Missing required columns: ${missing.map((field) => field.replace("_", " ")).join(", ")}.` };
  if (dataRows.length > CSV_IMPORT_LIMIT) return { rows: [], error: `A single import can contain up to ${CSV_IMPORT_LIMIT} rows. This file has ${dataRows.length}.` };

  const rows = dataRows.map(({ cells, line }): CsvPreviewRow => {
    const get = (field: string) => cells[columns[field] ?? -1] ?? "";
    const errors: string[] = [];
    const type = parseType(get("type"));
    const amount = parseAmount(get("amount"));
    const category = get("category").trim();
    const transactionDate = parseDate(get("transaction_date"));
    const description = get("description").trim();

    if (!type) errors.push("Type must be income or expense.");
    if (!amount) errors.push("Enter a positive amount with up to two decimal places.");
    if (!category || category.length > 50) errors.push("Category is required and must be 50 characters or fewer.");
    if (!transactionDate) errors.push("Date must be a valid YYYY-MM-DD or day-first date.");
    if (description.length > 500) errors.push("Description must be 500 characters or fewer.");

    return {
      line,
      errors,
      values: { type: get("type"), amount: get("amount"), category: get("category"), date: get("transaction_date"), description: get("description") },
      transaction: errors.length ? null : {
        type: type as "income" | "expense",
        amount: amount as string,
        category,
        description: description || null,
        transaction_date: transactionDate as string,
      },
    };
  });

  return { rows };
}

function getTransactionKey({ type, amount, category, description, transaction_date }: CsvTransaction) {
  // The app's own CSV export puts an apostrophe before text that a spreadsheet would run as a formula.
  const text = (value: string | null) => (value ?? "").trim().replace(/^'(?=\s*[=+\-@])/, "").toLowerCase();
  return JSON.stringify([type, Number(amount).toFixed(2), text(category), text(description), transaction_date]);
}

/** Line numbers of the valid rows that match a transaction already in the account. */
export function findDuplicateLines(rows: CsvPreviewRow[], existing: CsvTransaction[]) {
  const existingKeys = new Set(existing.map(getTransactionKey));
  return new Set(rows.filter((row) => row.transaction && existingKeys.has(getTransactionKey(row.transaction))).map((row) => row.line));
}
