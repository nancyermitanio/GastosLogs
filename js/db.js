/**
 * Database Module
 * Cashflow ledger + monthly summary snapshots.
 *
 * Every entry lives in `households/{householdId}/expenses/{entryId}` and has a
 * `type` of "expense" or "income". The collection name is kept from v1 so
 * existing expense history is preserved (documents without `type` are treated
 * as expenses).
 *
 * Writes update `summaries/{monthKey}` atomically so charts can read 6 small
 * documents instead of the whole ledger.
 */

import { db, auth } from "./firebase-config.js";
import {
  doc,
  setDoc,
  getDoc,
  getDocs,
  deleteDoc,
  query,
  where,
  orderBy,
  runTransaction,
  serverTimestamp,
  collection
} from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { COLLECTIONS, STORAGE_KEYS, TRANSACTION_TYPES } from "./constants.js";

function getHouseholdId() {
  return localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);
}

function getCurrentUid() {
  const user = auth.currentUser;
  return user ? user.uid : null;
}

function getCurrentUserName() {
  const user = auth.currentUser;
  return user ? (user.displayName || localStorage.getItem(STORAGE_KEYS.USER_NAME) || "You") : "Unknown";
}

/** Format date as YYYY-MM-DD (local time, not UTC) */
export function formatDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/** Format month as YYYY-MM (local time, not UTC) */
export function formatMonthKey(date = new Date()) {
  return formatDateKey(date).slice(0, 7);
}

/** Parse month key to Date (first day of month) */
export function parseMonthKey(monthKey) {
  return new Date(monthKey + "-01T00:00:00");
}

/** Normalize a stored ledger entry type (legacy entries are expenses) */
export function transactionType(entry) {
  return entry && entry.type === TRANSACTION_TYPES.INCOME
    ? TRANSACTION_TYPES.INCOME
    : TRANSACTION_TYPES.EXPENSE;
}

function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function positiveCurrency(value) {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  return Math.max(0, roundCurrency(numeric));
}

function isDateKey(value) {
  return typeof value === "string" && /^\d{4}-\d{2}-\d{2}$/.test(value);
}

function assertEntryInput({ amount, category, wallet, date }) {
  if (!(Number(amount) > 0)) throw new Error("Enter an amount greater than zero.");
  if (!category) throw new Error("Choose a category.");
  if (!wallet) throw new Error("Choose a wallet.");
  if (!isDateKey(date)) throw new Error("Choose a valid date.");
}

/**
 * Normalize a summary document (v2) and tolerate legacy v1 documents
 * (`totalSpent`, `byCategory`, `byWallet`, `txCount`).
 */
export function normalizeSummary(data) {
  if (!data) return null;

  const totalExpense = positiveCurrency(data.totalExpense !== undefined ? data.totalExpense : data.totalSpent);
  const totalIncome = positiveCurrency(data.totalIncome);
  const txCount = positiveCurrency(data.txCount);

  return {
    monthKey: data.monthKey || "",
    totalIncome,
    totalExpense,
    totalSpent: totalExpense,
    netCashflow: data.netCashflow !== undefined
      ? roundCurrency(Number(data.netCashflow) || 0)
      : roundCurrency(totalIncome - totalExpense),
    byCategory: { ...(data.byCategory || {}) },
    byIncomeCategory: { ...(data.byIncomeCategory || {}) },
    byWallet: { ...(data.byWallet || {}) },
    byWalletIncome: { ...(data.byWalletIncome || {}) },
    txCount,
    expenseCount: positiveCurrency(data.expenseCount !== undefined ? data.expenseCount : txCount),
    incomeCount: positiveCurrency(data.incomeCount)
  };
}

function emptySummary() {
  return {
    totalIncome: 0,
    totalExpense: 0,
    totalSpent: 0,
    netCashflow: 0,
    byCategory: {},
    byIncomeCategory: {},
    byWallet: {},
    byWalletIncome: {},
    txCount: 0,
    expenseCount: 0,
    incomeCount: 0
  };
}

/**
 * Apply a ledger entry (direction 1 = add, -1 = remove) to a summary snapshot.
 * Pure: returns a new summary object. Values clamp at 0 so stale or missing
 * summaries can never produce negative totals.
 */
function applyEntryToSummary(summary, entry, direction) {
  const base = normalizeSummary(summary) || emptySummary();
  const amount = positiveCurrency(entry.amount);
  const type = transactionType(entry);

  const next = {
    totalIncome: base.totalIncome,
    totalExpense: base.totalExpense,
    byCategory: { ...base.byCategory },
    byIncomeCategory: { ...base.byIncomeCategory },
    byWallet: { ...base.byWallet },
    byWalletIncome: { ...base.byWalletIncome },
    txCount: base.txCount,
    expenseCount: base.expenseCount,
    incomeCount: base.incomeCount
  };

  const adjust = (map, key) => {
    if (!key) return;
    const updated = roundCurrency((Number(map[key]) || 0) + direction * amount);
    if (updated <= 0) delete map[key];
    else map[key] = updated;
  };

  if (type === TRANSACTION_TYPES.INCOME) {
    next.totalIncome = positiveCurrency(base.totalIncome + direction * amount);
    next.incomeCount = positiveCurrency(base.incomeCount + direction);
    adjust(next.byIncomeCategory, entry.category);
    adjust(next.byWalletIncome, entry.wallet);
  } else {
    next.totalExpense = positiveCurrency(base.totalExpense + direction * amount);
    next.expenseCount = positiveCurrency(base.expenseCount + direction);
    adjust(next.byCategory, entry.category);
    adjust(next.byWallet, entry.wallet);
  }

  next.txCount = positiveCurrency(base.txCount + direction);
  next.totalSpent = next.totalExpense;
  next.netCashflow = roundCurrency(next.totalIncome - next.totalExpense);

  return next;
}

/** Add a cashflow entry with atomic summary update */
export async function addTransaction(entry) {
  const householdId = getHouseholdId();
  const uid = getCurrentUid();
  const userName = getCurrentUserName();

  if (!householdId || !uid) throw new Error("Not authenticated or no household selected");

  assertEntryInput(entry);

  const type = transactionType(entry);
  const amount = roundCurrency(Number(entry.amount));
  const date = entry.date;
  const monthKey = isDateKey(entry.monthKey) ? entry.monthKey : date.slice(0, 7);

  const entryRef = doc(collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.CASHFLOW));
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);

  const entryData = {
    type,
    amount,
    category: entry.category,
    wallet: entry.wallet,
    note: String(entry.note || "").slice(0, 140),
    date,
    monthKey,
    addedByUid: uid,
    addedByName: userName,
    createdAt: serverTimestamp(),
    updatedAt: serverTimestamp()
  };

  await runTransaction(db, async transaction => {
    // Reads before writes
    const summarySnap = await transaction.get(summaryRef);
    const nextSummary = applyEntryToSummary(
      summarySnap.exists() ? summarySnap.data() : null,
      entryData,
      1
    );

    transaction.set(entryRef, entryData);
    transaction.set(summaryRef, nextSummary);
  });

  return entryRef.id;
}

/**
 * Update a cashflow entry with atomic summary adjustment.
 * Handles amount/category/wallet/type changes and moving between months.
 */
export async function updateTransaction(entryId, updates) {
  const householdId = getHouseholdId();
  const uid = getCurrentUid();

  if (!householdId || !uid) throw new Error("Not authenticated or no household selected");

  const entryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.CASHFLOW, entryId);
  const entrySnap = await getDoc(entryRef);
  if (!entrySnap.exists()) throw new Error("Transaction not found");

  const oldData = entrySnap.data();
  const merged = {
    type: updates.type !== undefined ? transactionType(updates) : transactionType(oldData),
    amount: updates.amount !== undefined ? roundCurrency(Number(updates.amount)) : Number(oldData.amount),
    category: updates.category || oldData.category,
    wallet: updates.wallet || oldData.wallet,
    note: updates.note !== undefined ? String(updates.note).slice(0, 140) : String(oldData.note || ""),
    date: updates.date || oldData.date
  };

  assertEntryInput(merged);

  const oldMonthKey = oldData.monthKey || String(oldData.date).slice(0, 7);
  const newMonthKey = String(merged.date).slice(0, 7);

  const oldSummaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, oldMonthKey);
  const newSummaryRef = oldMonthKey === newMonthKey
    ? oldSummaryRef
    : doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, newMonthKey);

  const oldEntry = {
    type: transactionType(oldData),
    amount: Number(oldData.amount) || 0,
    category: oldData.category,
    wallet: oldData.wallet
  };

  await runTransaction(db, async transaction => {
    // Reads before writes
    const oldSummarySnap = await transaction.get(oldSummaryRef);
    const newSummarySnap = oldMonthKey === newMonthKey
      ? oldSummarySnap
      : await transaction.get(newSummaryRef);

    transaction.update(entryRef, {
      type: merged.type,
      amount: merged.amount,
      category: merged.category,
      wallet: merged.wallet,
      note: merged.note,
      date: merged.date,
      monthKey: newMonthKey,
      updatedAt: serverTimestamp()
    });

    if (oldMonthKey === newMonthKey) {
      const base = oldSummarySnap.exists() ? oldSummarySnap.data() : null;
      const next = applyEntryToSummary(applyEntryToSummary(base, oldEntry, -1), merged, 1);
      transaction.set(oldSummaryRef, next);
      return;
    }

    if (oldSummarySnap.exists()) {
      transaction.set(oldSummaryRef, applyEntryToSummary(oldSummarySnap.data(), oldEntry, -1));
    }
    const nextNew = applyEntryToSummary(
      newSummarySnap.exists() ? newSummarySnap.data() : null,
      merged,
      1
    );
    transaction.set(newSummaryRef, nextNew);
  });
}

/** Delete a cashflow entry with atomic summary update */
export async function deleteTransaction(entryId) {
  const householdId = getHouseholdId();
  if (!householdId) throw new Error("No household selected");

  const entryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.CASHFLOW, entryId);
  const entrySnap = await getDoc(entryRef);
  if (!entrySnap.exists()) throw new Error("Transaction not found");

  const data = entrySnap.data();
  const monthKey = data.monthKey || String(data.date).slice(0, 7);
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  const oldEntry = {
    type: transactionType(data),
    amount: Number(data.amount) || 0,
    category: data.category,
    wallet: data.wallet
  };

  await runTransaction(db, async transaction => {
    const summarySnap = await transaction.get(summaryRef);

    transaction.delete(entryRef);

    if (summarySnap.exists()) {
      transaction.set(summaryRef, applyEntryToSummary(summarySnap.data(), oldEntry, -1));
    }
  });
}

/** Get every ledger entry for a month (one query, one month at a time) */
export async function getTransactionsForMonth(monthKey) {
  const householdId = getHouseholdId();
  if (!householdId) return [];

  const q = query(
    collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.CASHFLOW),
    where("monthKey", "==", monthKey),
    orderBy("date", "desc"),
    orderBy("createdAt", "desc")
  );

  const snapshot = await getDocs(q);
  return snapshot.docs.map(d => {
    const data = d.data();
    return { id: d.id, ...data, type: transactionType(data) };
  });
}

/** Get the summary snapshot for a month (normalized, null when missing) */
export async function getMonthlySummary(monthKey) {
  const householdId = getHouseholdId();
  if (!householdId) return null;

  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  const snap = await getDoc(summaryRef);
  return snap.exists() ? normalizeSummary(snap.data()) : null;
}

/** Get the last 6 monthly summaries (6 reads, used by the trend chart) */
export async function getLastSixMonthsSummaries() {
  const householdId = getHouseholdId();
  if (!householdId) return [];

  const now = new Date();
  const monthKeys = [];
  for (let i = 5; i >= 0; i--) {
    monthKeys.push(formatMonthKey(new Date(now.getFullYear(), now.getMonth() - i, 1)));
  }

  return Promise.all(monthKeys.map(async monthKey => {
    const summary = await getMonthlySummary(monthKey);
    return {
      monthKey,
      totalIncome: summary?.totalIncome || 0,
      totalExpense: summary?.totalExpense || 0,
      netCashflow: summary?.netCashflow || 0,
      txCount: summary?.txCount || 0
    };
  }));
}

/** Save a recurring template (income or expense) */
export async function saveRecurringTemplate(template) {
  const householdId = getHouseholdId();
  const uid = getCurrentUid();

  if (!householdId || !uid) throw new Error("Not authenticated");

  const name = String(template.name || "").trim();
  if (name.length < 2) throw new Error("Give the recurring template a name.");
  assertEntryInput({
    amount: template.amount,
    category: template.category,
    wallet: template.wallet,
    date: formatDateKey()
  });

  const templateRef = doc(collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.RECURRING));
  await setDoc(templateRef, {
    name,
    type: transactionType(template),
    amount: roundCurrency(Number(template.amount)),
    category: template.category,
    wallet: template.wallet,
    note: String(template.note || "").slice(0, 140),
    createdBy: uid,
    createdAt: serverTimestamp()
  });

  return templateRef.id;
}

/** Get all recurring templates */
export async function getRecurringTemplates() {
  const householdId = getHouseholdId();
  if (!householdId) return [];

  const q = query(
    collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.RECURRING),
    orderBy("createdAt", "desc")
  );

  const snapshot = await getDocs(q);
  return snapshot.docs.map(d => {
    const data = d.data();
    return { id: d.id, ...data, type: transactionType(data) };
  });
}

/** Delete a recurring template */
export async function deleteRecurringTemplate(templateId) {
  const householdId = getHouseholdId();
  if (!householdId) throw new Error("No household selected");

  await deleteDoc(doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.RECURRING, templateId));
}

/** Log a recurring template as a dated ledger entry */
export async function logRecurringTemplate(template) {
  return addTransaction({
    type: transactionType(template),
    amount: template.amount,
    category: template.category,
    wallet: template.wallet,
    note: template.note || `${template.name} (recurring)`,
    date: formatDateKey()
  });
}
