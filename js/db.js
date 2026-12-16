/**
 * Database Module
 * Firestore CRUD operations with atomic summary updates
 * Optimized for low-read architecture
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
import { COLLECTIONS, STORAGE_KEYS } from "./constants.js";

/**
 * Get current household ID
 */
function getHouseholdId() {
  return localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);
}

/**
 * Get current user ID
 */
function getCurrentUid() {
  const user = auth.currentUser;
  return user ? user.uid : null;
}

/**
 * Get current user name
 */
function getCurrentUserName() {
  const user = auth.currentUser;
  return user ? (user.displayName || localStorage.getItem(STORAGE_KEYS.USER_NAME) || "You") : "Unknown";
}

/**
 * Format date as YYYY-MM-DD (local time, not UTC)
 */
export function formatDateKey(date = new Date()) {
  const y = date.getFullYear();
  const m = String(date.getMonth() + 1).padStart(2, "0");
  const d = String(date.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

/**
 * Format month as YYYY-MM (local time, not UTC)
 */
export function formatMonthKey(date = new Date()) {
  return formatDateKey(date).slice(0, 7);
}

/**
 * Parse month key to Date (first day of month)
 */
export function parseMonthKey(monthKey) {
  return new Date(monthKey + "-01T00:00:00");
}

/**
 * Round to 2 decimals to avoid floating-point drift in summary totals
 */
function roundCurrency(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

/**
 * Apply an expense (direction 1 = add, -1 = remove) to a summary snapshot.
 * Pure function: returns a NEW summary object, never mutates the input.
 * Values are clamped at 0 so stale/missing summary data can't produce negatives.
 * @param {Object|null} summary - Existing summary data or null
 * @param {Object} expense - { amount, category, wallet }
 * @param {1|-1} direction
 */
function applyExpenseToSummary(summary, expense, direction) {
  const amount = Number(expense.amount) || 0;
  const next = {
    totalSpent: roundCurrency((Number(summary?.totalSpent) || 0) + direction * amount),
    byCategory: { ...(summary?.byCategory || {}) },
    byWallet: { ...(summary?.byWallet || {}) },
    txCount: Math.max(0, (Number(summary?.txCount) || 0) + direction)
  };

  next.totalSpent = Math.max(0, next.totalSpent);

  const adjust = (map, key) => {
    if (!key) return;
    const updated = roundCurrency((Number(map[key]) || 0) + direction * amount);
    if (updated <= 0) delete map[key];
    else map[key] = updated;
  };

  adjust(next.byCategory, expense.category);
  adjust(next.byWallet, expense.wallet);

  return next;
}

/**
 * Add a new expense with atomic summary update
 * @param {Object} expense - Expense data
 * @returns {string} expenseId
 */
export async function addExpense(expense) {
  const householdId = getHouseholdId();
  const uid = getCurrentUid();
  const userName = getCurrentUserName();
  
  if (!householdId || !uid) throw new Error("Not authenticated or no household selected");
  
  const monthKey = expense.monthKey
    || (expense.date ? String(expense.date).slice(0, 7) : formatMonthKey());
  const expenseRef = doc(collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.EXPENSES));
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  
  const expenseData = {
    amount: roundCurrency(Number(expense.amount)),
    category: expense.category,
    wallet: expense.wallet,
    note: expense.note || "",
    date: expense.date,
    monthKey,
    addedByUid: uid,
    addedByName: userName,
    createdAt: serverTimestamp()
  };
  
  await runTransaction(db, async (transaction) => {
    // Firestore transactions require ALL reads before ANY writes
    const summarySnap = await transaction.get(summaryRef);
    const nextSummary = applyExpenseToSummary(
      summarySnap.exists() ? summarySnap.data() : null,
      expenseData,
      1
    );

    transaction.set(expenseRef, expenseData);
    transaction.set(summaryRef, nextSummary);
  });
  
  return expenseRef.id;
}

/**
 * Update an existing expense with atomic summary adjustment
 * @param {string} expenseId - Expense document ID
 * @param {Object} updates - Fields to update
 */
export async function updateExpense(expenseId, updates) {
  const householdId = getHouseholdId();
  const uid = getCurrentUid();

  if (!householdId || !uid) throw new Error("Not authenticated or no household selected");

  const expenseRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.EXPENSES, expenseId);
  const expenseSnap = await getDoc(expenseRef);

  if (!expenseSnap.exists()) throw new Error("Expense not found");

  const oldData = expenseSnap.data();
  const newAmount = updates.amount !== undefined ? roundCurrency(Number(updates.amount)) : oldData.amount;
  const newCategory = updates.category || oldData.category;
  const newWallet = updates.wallet || oldData.wallet;
  const newDate = updates.date || oldData.date;
  const oldMonthKey = oldData.monthKey || String(oldData.date).slice(0, 7);
  const newMonthKey = updates.monthKey || String(newDate).slice(0, 7);
  const monthChanged = oldMonthKey !== newMonthKey;

  const oldSummaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, oldMonthKey);
  const newSummaryRef = monthChanged
    ? doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, newMonthKey)
    : oldSummaryRef;

  const newExpense = { amount: newAmount, category: newCategory, wallet: newWallet };

  await runTransaction(db, async (transaction) => {
    // Firestore transactions require ALL reads before ANY writes
    const oldSummarySnap = await transaction.get(oldSummaryRef);
    const newSummarySnap = monthChanged ? await transaction.get(newSummaryRef) : oldSummarySnap;

    // Update expense (monthKey follows the edited date)
    transaction.update(expenseRef, {
      ...updates,
      amount: newAmount,
      category: newCategory,
      wallet: newWallet,
      monthKey: newMonthKey
    });

    if (!monthChanged) {
      const base = oldSummarySnap.exists() ? oldSummarySnap.data() : null;
      const nextSummary = base
        ? applyExpenseToSummary(applyExpenseToSummary(base, oldData, -1), newExpense, 1)
        : applyExpenseToSummary(null, newExpense, 1);
      transaction.set(oldSummaryRef, nextSummary);
      return;
    }

    // Date moved to another month: remove from the old summary, add to the new one
    if (oldSummarySnap.exists()) {
      transaction.set(oldSummaryRef, applyExpenseToSummary(oldSummarySnap.data(), oldData, -1));
    }
    const nextNewSummary = applyExpenseToSummary(
      newSummarySnap.exists() ? newSummarySnap.data() : null,
      newExpense,
      1
    );
    transaction.set(newSummaryRef, nextNewSummary);
  });
}

/**
 * Delete an expense with atomic summary update
 * @param {string} expenseId - Expense document ID
 */
export async function deleteExpense(expenseId) {
  const householdId = getHouseholdId();

  if (!householdId) throw new Error("No household selected");

  const expenseRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.EXPENSES, expenseId);
  const expenseSnap = await getDoc(expenseRef);

  if (!expenseSnap.exists()) throw new Error("Expense not found");

  const data = expenseSnap.data();
  const monthKey = data.monthKey || String(data.date).slice(0, 7);
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);

  await runTransaction(db, async (transaction) => {
    // Firestore transactions require ALL reads before ANY writes
    const summarySnap = await transaction.get(summaryRef);

    transaction.delete(expenseRef);

    if (summarySnap.exists()) {
      transaction.set(summaryRef, applyExpenseToSummary(summarySnap.data(), data, -1));
    }
  });
}

/**
 * Get expenses for a specific month
 * @param {string} monthKey - YYYY-MM format
 * @returns {Array} expenses
 */
export async function getExpensesForMonth(monthKey) {
  const householdId = getHouseholdId();
  
  if (!householdId) return [];
  
  const q = query(
    collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.EXPENSES),
    where("monthKey", "==", monthKey),
    orderBy("date", "desc"),
    orderBy("createdAt", "desc")
  );
  
  const snapshot = await getDocs(q);
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

/**
 * Get summary for a specific month
 * @param {string} monthKey - YYYY-MM format
 * @returns {Object|null} summary data
 */
export async function getMonthlySummary(monthKey) {
  const householdId = getHouseholdId();
  
  if (!householdId) return null;
  
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  const snap = await getDoc(summaryRef);
  
  return snap.exists() ? snap.data() : null;
}

/**
 * Get summaries for last 6 months (for trend chart)
 * @returns {Array} array of { monthKey, totalSpent }
 */
export async function getLastSixMonthsSummaries() {
  const householdId = getHouseholdId();
  
  if (!householdId) return [];
  
  const now = new Date();
  const monthKeys = [];
  for (let i = 5; i >= 0; i--) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1);
    monthKeys.push(formatMonthKey(d));
  }
  
  const summaries = await Promise.all(
    monthKeys.map(async (monthKey) => {
      const summary = await getMonthlySummary(monthKey);
      return {
        monthKey,
        totalSpent: summary?.totalSpent || 0,
        byCategory: summary?.byCategory || {},
        byWallet: summary?.byWallet || {},
        txCount: summary?.txCount || 0
      };
    })
  );
  
  return summaries;
}

/**
 * Save a recurring bill template
 * @param {Object} template - Recurring bill data
 */
export async function saveRecurringTemplate(template) {
  const householdId = getHouseholdId();
  const uid = getCurrentUid();
  
  if (!householdId || !uid) throw new Error("Not authenticated");
  
  const templateRef = doc(collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.RECURRING));
  await setDoc(templateRef, {
    ...template,
    createdBy: uid,
    createdAt: serverTimestamp()
  });
  
  return templateRef.id;
}

/**
 * Get all recurring templates
 * @returns {Array} templates
 */
export async function getRecurringTemplates() {
  const householdId = getHouseholdId();
  
  if (!householdId) return [];
  
  const q = query(
    collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.RECURRING),
    orderBy("createdAt", "desc")
  );
  
  const snapshot = await getDocs(q);
  return snapshot.docs.map(doc => ({ id: doc.id, ...doc.data() }));
}

/**
 * Delete a recurring template
 * @param {string} templateId 
 */
export async function deleteRecurringTemplate(templateId) {
  const householdId = getHouseholdId();
  
  if (!householdId) throw new Error("No household selected");
  
  await deleteDoc(doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.RECURRING, templateId));
}

/**
 * Log a recurring bill as an expense
 * @param {Object} template - Template data
 */
export async function logRecurringBill(template) {
  return addExpense({
    amount: template.amount,
    category: template.category,
    wallet: template.wallet,
    note: template.note || `${template.name} (auto-logged)`,
    date: formatDateKey(),
    monthKey: formatMonthKey()
  });
}