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
  updateDoc,
  deleteDoc,
  query,
  where,
  orderBy,
  limit,
  writeBatch,
  runTransaction,
  serverTimestamp,
  increment,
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
 * Format date as YYYY-MM-DD
 */
export function formatDateKey(date = new Date()) {
  return date.toISOString().split("T")[0];
}

/**
 * Format month as YYYY-MM
 */
export function formatMonthKey(date = new Date()) {
  return date.toISOString().substring(0, 7);
}

/**
 * Parse month key to Date (first day of month)
 */
export function parseMonthKey(monthKey) {
  return new Date(monthKey + "-01");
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
  
  const monthKey = expense.monthKey || formatMonthKey(new Date(expense.date));
  const expenseRef = doc(collection(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.EXPENSES));
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  
  const expenseData = {
    amount: Number(expense.amount),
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
    // Add expense
    transaction.set(expenseRef, expenseData);
    
    // Update summary atomically
    const summarySnap = await transaction.get(summaryRef);
    if (summarySnap.exists()) {
      const data = summarySnap.data();
      transaction.update(summaryRef, {
        totalSpent: increment(expenseData.amount),
        [`byCategory.${expenseData.category}`]: increment(expenseData.amount),
        [`byWallet.${expenseData.wallet}`]: increment(expenseData.amount),
        txCount: increment(1)
      });
    } else {
      transaction.set(summaryRef, {
        totalSpent: expenseData.amount,
        byCategory: { [expenseData.category]: expenseData.amount },
        byWallet: { [expenseData.wallet]: expenseData.amount },
        txCount: 1
      });
    }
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
  const newAmount = updates.amount !== undefined ? Number(updates.amount) : oldData.amount;
  const newCategory = updates.category || oldData.category;
  const newWallet = updates.wallet || oldData.wallet;
  const monthKey = oldData.monthKey;
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  
  const amountDiff = newAmount - oldData.amount;
  const categoryChanged = newCategory !== oldData.category;
  const walletChanged = newWallet !== oldData.wallet;
  
  await runTransaction(db, async (transaction) => {
    // Update expense
    transaction.update(expenseRef, {
      ...updates,
      amount: newAmount,
      category: newCategory,
      wallet: newWallet
    });
    
    // Adjust summary
    const summaryUpdates = {};
    // Total spent always adjusts by amountDiff
    if (amountDiff !== 0) {
      summaryUpdates.totalSpent = increment(amountDiff);
    }
    
    // Category adjustments
    if (categoryChanged) {
      // Decrement old category by old amount
      summaryUpdates[`byCategory.${oldData.category}`] = increment(-oldData.amount);
      // Increment new category by new amount
      summaryUpdates[`byCategory.${newCategory}`] = increment(newAmount);
    } else if (amountDiff !== 0) {
      // Category unchanged, adjust by amountDiff
      summaryUpdates[`byCategory.${newCategory}`] = increment(amountDiff);
    }
    
    // Wallet adjustments
    if (walletChanged) {
      // Decrement old wallet by old amount
      summaryUpdates[`byWallet.${oldData.wallet}`] = increment(-oldData.amount);
      // Increment new wallet by new amount
      summaryUpdates[`byWallet.${newWallet}`] = increment(newAmount);
    } else if (amountDiff !== 0) {
      // Wallet unchanged, adjust by amountDiff
      summaryUpdates[`byWallet.${newWallet}`] = increment(amountDiff);
    }
    
    if (Object.keys(summaryUpdates).length > 0) {
      transaction.update(summaryRef, summaryUpdates);
    }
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
  const monthKey = data.monthKey;
  const summaryRef = doc(db, COLLECTIONS.HOUSEHOLDS, householdId, COLLECTIONS.SUMMARIES, monthKey);
  
  await runTransaction(db, async (transaction) => {
    // Delete expense
    transaction.delete(expenseRef);
    
    // Update summary
    transaction.update(summaryRef, {
      totalSpent: increment(-data.amount),
      [`byCategory.${data.category}`]: increment(-data.amount),
      [`byWallet.${data.wallet}`]: increment(-data.amount),
      txCount: increment(-1)
    });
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