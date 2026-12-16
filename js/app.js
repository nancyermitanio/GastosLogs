/**
 * Main Application Module
 * UI rendering (Tailwind CSS), event listeners, filters, CSV export
 */

import {
  onAuthChange,
  signInWithEmail,
  createAccountWithEmail,
  signInWithGoogle,
  signOutUser,
  getCurrentUser,
  createHousehold,
  joinHousehold
} from "./auth.js";
import {
  addExpense,
  updateExpense,
  deleteExpense,
  getExpensesForMonth,
  getMonthlySummary,
  getLastSixMonthsSummaries,
  saveRecurringTemplate,
  getRecurringTemplates,
  deleteRecurringTemplate,
  logRecurringBill,
  formatDateKey,
  formatMonthKey,
  parseMonthKey
} from "./db.js";
import { initCharts, updateCategoryChart, updateDailyChart, updateTrendChart, refreshChartTheme } from "./charts.js";
import { CATEGORIES, WALLETS, STORAGE_KEYS, CATEGORY_COLORS, COLLECTIONS } from "./constants.js";
import { db } from "./firebase-config.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";

// Theme management
const THEME_KEY = "gastoslog_theme";

function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = savedTheme || (prefersDark ? "dark" : "light");
  applyTheme(theme);
}

function applyTheme(theme) {
  const root = document.documentElement;
  root.classList.toggle("dark", theme === "dark");
  root.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);

  const meta = document.querySelector('meta[name="theme-color"]');
  if (meta) meta.setAttribute("content", theme === "dark" ? "#0f172a" : "#439CD1");

  const toggle = document.getElementById("themeToggle");
  if (toggle) toggle.setAttribute("aria-label", theme === "dark" ? "Switch to light mode" : "Switch to dark mode");

  refreshChartTheme();
}

function toggleTheme() {
  const isDark = document.documentElement.classList.contains("dark");
  applyTheme(isDark ? "light" : "dark");
}

let currentMonthKey = formatMonthKey();
let currentFilters = { category: "", wallet: "", addedBy: "" };
let allExpenses = [];

// ---------------------------------------------------------------------------
// Overlay (modal / drawer) and dropdown management
// ---------------------------------------------------------------------------
const layerStack = [];
const layerFocus = new Map();

function openLayer(id) {
  const el = document.getElementById(id);
  if (!el) return;

  layerFocus.set(id, document.activeElement);
  el.classList.remove("hidden");
  if (!layerStack.includes(id)) layerStack.push(id);
  syncBodyScrollLock();

  const focusTarget =
    el.querySelector("[data-autofocus]") ||
    el.querySelector('button, [href], input:not([type="hidden"]), select, textarea');
  if (focusTarget) {
    requestAnimationFrame(() => focusTarget.focus({ preventScroll: true }));
  }
}

function closeLayer(id) {
  const el = document.getElementById(id);
  if (!el) return;

  el.classList.add("hidden");
  const idx = layerStack.indexOf(id);
  if (idx !== -1) layerStack.splice(idx, 1);
  syncBodyScrollLock();

  const previous = layerFocus.get(id);
  layerFocus.delete(id);
  if (previous && typeof previous.focus === "function" && document.contains(previous)) {
    requestAnimationFrame(() => previous.focus({ preventScroll: true }));
  }
}

function closeTopLayer() {
  if (layerStack.length) closeLayer(layerStack[layerStack.length - 1]);
}

function closeAllLayers() {
  [...layerStack].forEach(closeLayer);
}

function syncBodyScrollLock() {
  document.body.classList.toggle("overflow-hidden", layerStack.length > 0);
}

function toggleAccountMenu(force) {
  const menu = document.getElementById("accountMenu");
  const btn = document.getElementById("accountMenuBtn");
  if (!menu || !btn) return;

  const willOpen = typeof force === "boolean" ? force : menu.classList.contains("hidden");
  menu.classList.toggle("hidden", !willOpen);
  btn.setAttribute("aria-expanded", String(willOpen));
}

// ---------------------------------------------------------------------------
// App bootstrap
// ---------------------------------------------------------------------------

/**
 * Initialize the application
 */
export async function initApp() {
  initTheme();
  setupEventListeners();
  restoreState();
  await checkAuthAndLoad();
}

/**
 * Check authentication state and load appropriate view
 */
async function checkAuthAndLoad() {
  onAuthChange(async (user) => {
    if (user) {
      let householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);

      // If no household in localStorage, try to restore from Firestore
      if (!householdId) {
        householdId = await restoreHouseholdFromFirestore(user.uid);
      }

      if (householdId) {
        showDashboard();
        await loadDashboardData();
      } else {
        showHouseholdSetup();
      }
    } else {
      showAuthScreen();
    }
  });
}

/**
 * Restore household membership from Firestore
 * @param {string} uid - User UID
 * @returns {string|null} householdId or null
 */
async function restoreHouseholdFromFirestore(uid) {
  try {
    const userRef = doc(db, COLLECTIONS.USERS, uid);
    const userSnap = await getDoc(userRef);

    if (userSnap.exists()) {
      const userData = userSnap.data();
      if (userData.householdId) {
        // Hydrate localStorage
        localStorage.setItem(STORAGE_KEYS.HOUSEHOLD_ID, userData.householdId);
        localStorage.setItem(STORAGE_KEYS.HOUSEHOLD_NAME, userData.householdName || "Household");
        localStorage.setItem(STORAGE_KEYS.USER_NAME, userData.displayName || "User");
        return userData.householdId;
      }
    }
  } catch (error) {
    console.warn("Failed to restore household from Firestore:", error);
  }
  return null;
}

/**
 * Restore UI state from localStorage
 */
function restoreState() {
  const storedMonth = localStorage.getItem(STORAGE_KEYS.SELECTED_MONTH);
  if (storedMonth) currentMonthKey = storedMonth;

  const storedFilters = localStorage.getItem(STORAGE_KEYS.FILTERS);
  if (storedFilters) {
    try {
      currentFilters = { category: "", wallet: "", addedBy: "", ...JSON.parse(storedFilters) };
    } catch (e) {
      currentFilters = { category: "", wallet: "", addedBy: "" };
    }
  }
}

/**
 * Save UI state to localStorage
 */
function saveState() {
  localStorage.setItem(STORAGE_KEYS.SELECTED_MONTH, currentMonthKey);
  localStorage.setItem(STORAGE_KEYS.FILTERS, JSON.stringify(currentFilters));
}

/**
 * Show authentication screen
 */
function showAuthScreen() {
  hideAllScreens();
  document.getElementById("authScreen").classList.remove("hidden");
  renderAuthForms();
}

/**
 * Show household setup modal (create/join)
 */
function showHouseholdSetup() {
  hideAllScreens();
  document.getElementById("householdSetupScreen").classList.remove("hidden");
  renderHouseholdSetup();
}

/**
 * Show main dashboard
 */
function showDashboard() {
  hideAllScreens();
  document.getElementById("dashboardScreen").classList.remove("hidden");
  updateDashboardHeader();
}

/**
 * Hide all main screens
 */
function hideAllScreens() {
  closeAllLayers();
  toggleAccountMenu(false);
  document.querySelectorAll(".main-screen").forEach(el => el.classList.add("hidden"));
}

// ---------------------------------------------------------------------------
// Auth & household setup screens
// ---------------------------------------------------------------------------

/**
 * Render auth forms (login/register)
 */
function renderAuthForms() {
  const container = document.getElementById("authForms");
  container.innerHTML = `
    <div class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist" aria-label="Authentication">
      <button type="button" class="nav-tab nav-tab-active" data-auth-tab="login" role="tab" aria-selected="true">Login</button>
      <button type="button" class="nav-tab" data-auth-tab="register" role="tab" aria-selected="false">Register</button>
    </div>
    <div class="mt-5">
      <form id="loginForm" class="space-y-4" novalidate>
        <div>
          <label for="loginEmail" class="field-label">Email</label>
          <input type="email" id="loginEmail" class="field-input" placeholder="you@example.com" required autocomplete="email">
        </div>
        <div>
          <label for="loginPassword" class="field-label">Password</label>
          <input type="password" id="loginPassword" class="field-input" placeholder="••••••••" required autocomplete="current-password">
        </div>
        <button type="submit" class="btn-primary w-full">Login</button>
        <div class="relative py-1">
          <div class="absolute inset-0 flex items-center">
            <div class="w-full border-t border-slate-200 dark:border-slate-700"></div>
          </div>
          <div class="relative flex justify-center">
            <span class="bg-white px-2 text-xs uppercase tracking-wide text-slate-400 dark:bg-slate-900">or</span>
          </div>
        </div>
        <button type="button" id="googleLoginBtn" class="btn-secondary w-full">
          <i class="bi bi-google text-base"></i>Continue with Google
        </button>
      </form>

      <form id="registerForm" class="hidden space-y-4" novalidate>
        <div>
          <label for="registerName" class="field-label">Name</label>
          <input type="text" id="registerName" class="field-input" placeholder="Your name" required autocomplete="name">
        </div>
        <div>
          <label for="registerEmail" class="field-label">Email</label>
          <input type="email" id="registerEmail" class="field-input" placeholder="you@example.com" required autocomplete="email">
        </div>
        <div>
          <label for="registerPassword" class="field-label">Password</label>
          <input type="password" id="registerPassword" class="field-input" placeholder="At least 6 characters" required minlength="6" autocomplete="new-password">
        </div>
        <button type="submit" class="btn-success w-full">Create Account</button>
      </form>
    </div>
  `;

  container.querySelectorAll("[data-auth-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.authTab;
      container.querySelectorAll("[data-auth-tab]").forEach(b => {
        const active = b === btn;
        b.classList.toggle("nav-tab-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      document.getElementById("loginForm").classList.toggle("hidden", tab !== "login");
      document.getElementById("registerForm").classList.toggle("hidden", tab !== "register");
    });
  });

  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  document.getElementById("registerForm").addEventListener("submit", handleRegister);
  document.getElementById("googleLoginBtn").addEventListener("click", handleGoogleLogin);
}

/**
 * Validate a form with native browser feedback
 */
function validateForm(form) {
  if (!form.checkValidity()) {
    form.reportValidity();
    return false;
  }
  return true;
}

/**
 * Handle email/password login
 */
async function handleLogin(e) {
  e.preventDefault();
  if (!validateForm(e.target)) return;

  const email = document.getElementById("loginEmail").value;
  const password = document.getElementById("loginPassword").value;

  try {
    showLoading("Signing in...");
    await signInWithEmail(email, password);
    hideLoading();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

/**
 * Handle email/password registration
 */
async function handleRegister(e) {
  e.preventDefault();
  if (!validateForm(e.target)) return;

  const name = document.getElementById("registerName").value.trim();
  const email = document.getElementById("registerEmail").value;
  const password = document.getElementById("registerPassword").value;

  try {
    showLoading("Creating account...");
    await createAccountWithEmail(email, password, name);
    hideLoading();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

/**
 * Handle Google sign-in
 */
async function handleGoogleLogin() {
  try {
    showLoading("Signing in with Google...");
    await signInWithGoogle();
    hideLoading();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

/**
 * Render household setup (create/join)
 */
function renderHouseholdSetup() {
  const container = document.getElementById("householdSetupContent");
  container.innerHTML = `
    <div class="mb-6 text-center">
      <div class="mx-auto mb-3 flex h-14 w-14 items-center justify-center rounded-2xl bg-brand-50 text-2xl text-brand-600 dark:bg-brand-500/15 dark:text-brand-300">
        <i class="bi bi-house-heart"></i>
      </div>
      <h2 class="text-xl font-bold tracking-tight">Set Up Your Household</h2>
      <p class="mt-1 text-sm text-slate-500 dark:text-slate-400">Create a new household or join an existing one</p>
    </div>

    <div class="grid grid-cols-2 gap-1 rounded-xl bg-slate-100 p-1 dark:bg-slate-800" role="tablist" aria-label="Household setup">
      <button type="button" class="nav-tab nav-tab-active" data-household-tab="create" role="tab" aria-selected="true">Create</button>
      <button type="button" class="nav-tab" data-household-tab="join" role="tab" aria-selected="false">Join</button>
    </div>

    <div class="mt-5">
      <form id="createHouseholdForm" class="space-y-4">
        <div>
          <label for="householdName" class="field-label">Household Name</label>
          <input type="text" id="householdName" class="field-input" placeholder="e.g., Smith Family" required>
        </div>
        <button type="submit" class="btn-primary w-full">Create Household</button>
      </form>

      <form id="joinHouseholdForm" class="hidden space-y-4">
        <div>
          <label for="householdIdInput" class="field-label">Household ID</label>
          <input type="text" id="householdIdInput" class="field-input text-center font-semibold uppercase tracking-[0.3em] placeholder:font-normal placeholder:tracking-normal" placeholder="e.g., A1B2C3D4" maxlength="8" required autocomplete="off">
        </div>
        <button type="submit" class="btn-outline w-full">Join Household</button>
      </form>
    </div>

    <div class="mt-5 text-center">
      <button type="button" id="signOutFromSetup" class="text-sm font-medium text-slate-500 transition hover:text-slate-800 dark:text-slate-400 dark:hover:text-slate-200">Sign out</button>
    </div>
  `;

  container.querySelectorAll("[data-household-tab]").forEach(btn => {
    btn.addEventListener("click", () => {
      const tab = btn.dataset.householdTab;
      container.querySelectorAll("[data-household-tab]").forEach(b => {
        const active = b === btn;
        b.classList.toggle("nav-tab-active", active);
        b.setAttribute("aria-selected", String(active));
      });
      document.getElementById("createHouseholdForm").classList.toggle("hidden", tab !== "create");
      document.getElementById("joinHouseholdForm").classList.toggle("hidden", tab !== "join");
    });
  });

  document.getElementById("createHouseholdForm").addEventListener("submit", handleCreateHousehold);
  document.getElementById("joinHouseholdForm").addEventListener("submit", handleJoinHousehold);
  document.getElementById("signOutFromSetup").addEventListener("click", () => signOutUser());
}

/**
 * Handle create household
 */
async function handleCreateHousehold(e) {
  e.preventDefault();
  if (!validateForm(e.target)) return;

  const name = document.getElementById("householdName").value.trim();
  if (!name) return;

  const user = getCurrentUser();
  if (!user) return;

  try {
    showLoading("Creating household...");
    await createHousehold(name, user.uid, user.displayName || name);
    hideLoading();
    showDashboard();
    await loadDashboardData();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

/**
 * Handle join household
 */
async function handleJoinHousehold(e) {
  e.preventDefault();
  if (!validateForm(e.target)) return;

  const householdId = document.getElementById("householdIdInput").value.trim().toUpperCase();
  if (!householdId) return;

  const user = getCurrentUser();
  if (!user) return;

  try {
    showLoading("Joining household...");
    await joinHousehold(householdId, user.uid, user.displayName || "Member");
    hideLoading();
    showDashboard();
    await loadDashboardData();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

// ---------------------------------------------------------------------------
// Dashboard
// ---------------------------------------------------------------------------

/**
 * Load dashboard data for current month
 */
async function loadDashboardData() {
  showLoading("Loading dashboard...");

  try {
    const [expenses, summary, trendData] = await Promise.all([
      getExpensesForMonth(currentMonthKey),
      getMonthlySummary(currentMonthKey),
      getLastSixMonthsSummaries()
    ]);

    allExpenses = expenses;
    initCharts(); // Initialize charts on first dashboard load
    renderDashboard(expenses, summary, trendData);
    hideLoading();
  } catch (error) {
    hideLoading();
    showToast("Failed to load data: " + error.message, "danger");
  }
}

/**
 * Render dashboard with data
 */
function renderDashboard(expenses, summary, trendData) {
  updateMonthDisplay();
  renderKPICards(summary, expenses);
  updateCategoryChart(summary?.byCategory || {});
  renderCategoryLegend(summary?.byCategory || {});
  updateDailyChart(expenses);
  updateTrendChart(trendData);
  renderTransactionList(expenses);
  renderFilters();
  renderRecurringBills();
}

/**
 * Update month display in header
 */
function updateMonthDisplay() {
  const date = parseMonthKey(currentMonthKey);
  const monthStr = date.toLocaleDateString("en-PH", { month: "long", year: "numeric" });
  document.getElementById("currentMonthDisplay").textContent = monthStr;
}

/**
 * Update dashboard header with household info
 */
function updateDashboardHeader() {
  const householdName = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_NAME) || "Household";
  const userName = localStorage.getItem(STORAGE_KEYS.USER_NAME) || "User";
  document.getElementById("householdNameDisplay").textContent = householdName;
  document.getElementById("userNameDisplay").textContent = userName;

  // Update dropdown household info
  const householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID) || "XXXXXXXX";
  document.getElementById("dropdownHouseholdName").textContent = householdName;
  document.getElementById("dropdownHouseholdId").textContent = `ID: ${householdId}`;
}

/**
 * Render KPI cards
 */
function renderKPICards(summary, expenses) {
  const total = summary?.totalSpent || 0;
  const count = summary?.txCount || expenses.length;
  const daysInMonth = new Date(
    parseMonthKey(currentMonthKey).getFullYear(),
    parseMonthKey(currentMonthKey).getMonth() + 1,
    0
  ).getDate();
  const dailyAvg = count > 0 ? total / daysInMonth : 0;

  // Top category
  let topCategory = "—";
  if (summary?.byCategory) {
    const top = Object.entries(summary.byCategory).sort((a, b) => b[1] - a[1])[0];
    if (top) topCategory = getCategoryLabel(top[0]);
  }

  document.getElementById("kpiTotal").textContent = formatCurrency(total);
  document.getElementById("kpiDailyAvg").textContent = formatCurrency(dailyAvg);
  document.getElementById("kpiTopCategory").textContent = topCategory;
  document.getElementById("kpiCount").textContent = count.toLocaleString();
}

/**
 * Render category legend chips under the donut chart
 */
function renderCategoryLegend(byCategory) {
  const container = document.getElementById("categoryLegend");
  if (!container) return;

  const entries = Object.entries(byCategory || {}).sort((a, b) => b[1] - a[1]);
  if (entries.length === 0) {
    container.innerHTML = "";
    return;
  }

  container.innerHTML = entries.map(([key]) => {
    const color = getCategoryColor(key);
    return `
      <span class="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
        <span class="h-2.5 w-2.5 rounded-sm" style="background: ${color};"></span>${escapeHtml(getCategoryLabel(key))}
      </span>
    `;
  }).join("");
}

/**
 * Render transaction list with filters
 */
function renderTransactionList(expenses) {
  const container = document.getElementById("transactionList");
  const filtered = applyFilters(expenses);
  const badge = document.getElementById("transactionCountBadge");
  if (badge) badge.textContent = filtered.length.toLocaleString();

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
        <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-xl text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <i class="bi bi-receipt-cutoff"></i>
        </div>
        <p class="text-sm font-medium text-slate-600 dark:text-slate-300">No expenses found</p>
        <p class="max-w-xs text-xs text-slate-400 dark:text-slate-500">Try adjusting the filters, or add a new expense for this month.</p>
        <button type="button" class="btn-primary mt-2 px-3.5 py-2 text-xs" data-action="open-add-expense">
          <i class="bi bi-plus-lg"></i>Add your first expense
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(exp => {
    const catColor = getCategoryColor(exp.category);
    return `
      <div class="flex items-start gap-3 border-b border-slate-100 px-4 py-3.5 transition last:border-0 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-800/40 sm:px-5" data-id="${exp.id}">
        <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base sm:h-11 sm:w-11 sm:text-lg" style="background: ${catColor}1f; color: ${catColor};">
          <i class="bi ${getCategoryIcon(exp.category)}"></i>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <p class="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">${escapeHtml(getCategoryLabel(exp.category))}</p>
              <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span class="inline-flex items-center gap-1"><i class="bi ${getWalletIcon(exp.wallet)}"></i>${escapeHtml(getWalletLabel(exp.wallet))}</span>
                <span class="inline-flex items-center gap-1"><i class="bi bi-calendar3"></i>${formatDisplayDate(exp.date)}</span>
                <span class="inline-flex items-center gap-1"><i class="bi bi-person"></i>${escapeHtml(exp.addedByName)}</span>
              </div>
              ${exp.note ? `<p class="mt-1.5 break-words text-xs text-slate-500 dark:text-slate-400">${escapeHtml(exp.note)}</p>` : ""}
            </div>
            <div class="flex shrink-0 flex-col items-end gap-1.5">
              <span class="whitespace-nowrap text-sm font-bold tabular-nums text-rose-600 dark:text-rose-400 sm:text-base">${formatCurrency(exp.amount)}</span>
              <div class="flex items-center gap-0.5">
                <button type="button" class="edit-expense inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-slate-700 dark:hover:text-brand-300 sm:h-8 sm:w-8" data-id="${exp.id}" aria-label="Edit expense" title="Edit">
                  <i class="bi bi-pencil"></i>
                </button>
                <button type="button" class="delete-expense inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 sm:h-8 sm:w-8" data-id="${exp.id}" aria-label="Delete expense" title="Delete">
                  <i class="bi bi-trash"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join("");

  // Attach event listeners
  container.querySelectorAll(".edit-expense").forEach(btn => {
    btn.addEventListener("click", () => openEditModal(btn.dataset.id));
  });
  container.querySelectorAll(".delete-expense").forEach(btn => {
    btn.addEventListener("click", () => confirmDelete(btn.dataset.id));
  });
}

/**
 * Apply filters to expenses
 */
function applyFilters(expenses) {
  return expenses.filter(exp => {
    if (currentFilters.category && exp.category !== currentFilters.category) return false;
    if (currentFilters.wallet && exp.wallet !== currentFilters.wallet) return false;
    if (currentFilters.addedBy && exp.addedByUid !== currentFilters.addedBy) return false;
    return true;
  });
}

/**
 * Render filter dropdowns
 */
function renderFilters() {
  const categoryFilter = document.getElementById("filterCategory");
  const walletFilter = document.getElementById("filterWallet");
  const addedByFilter = document.getElementById("filterAddedBy");

  const categories = [...new Set(allExpenses.map(e => e.category))];
  const wallets = [...new Set(allExpenses.map(e => e.wallet))];

  // Deduplicate by uid using Map
  const addedByMap = new Map();
  allExpenses.forEach(e => {
    if (!addedByMap.has(e.addedByUid)) {
      addedByMap.set(e.addedByUid, e.addedByName);
    }
  });
  const addedBy = Array.from(addedByMap.entries()).map(([uid, name]) => ({ uid, name }));

  categoryFilter.innerHTML = '<option value="">All Categories</option>' + categories
    .map(c => `<option value="${escapeHtml(c)}" ${currentFilters.category === c ? "selected" : ""}>${escapeHtml(getCategoryLabel(c))}</option>`)
    .join("");
  walletFilter.innerHTML = '<option value="">All Wallets</option>' + wallets
    .map(w => `<option value="${escapeHtml(w)}" ${currentFilters.wallet === w ? "selected" : ""}>${escapeHtml(getWalletLabel(w))}</option>`)
    .join("");
  addedByFilter.innerHTML = '<option value="">All Members</option>' + addedBy
    .map(m => `<option value="${escapeHtml(m.uid)}" ${currentFilters.addedBy === m.uid ? "selected" : ""}>${escapeHtml(m.name)}</option>`)
    .join("");
}

/**
 * Render recurring bills drawer
 */
async function renderRecurringBills() {
  const container = document.getElementById("recurringBillsList");

  let templates = [];
  try {
    templates = await getRecurringTemplates();
  } catch (error) {
    console.warn("Failed to load recurring bills:", error);
    container.innerHTML = `<p class="px-2 py-6 text-center text-sm text-slate-500 dark:text-slate-400">Unable to load recurring bills right now.</p>`;
    return;
  }

  if (templates.length === 0) {
    container.innerHTML = `
      <div class="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <div class="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-lg text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <i class="bi bi-calendar2-week"></i>
        </div>
        <p class="text-sm font-medium text-slate-600 dark:text-slate-300">No recurring bills saved</p>
        <p class="max-w-xs text-xs text-slate-400 dark:text-slate-500">Save fixed monthly bills for one-tap logging.</p>
        <button type="button" class="btn-outline mt-1 px-3.5 py-2 text-xs" data-action="open-add-recurring">
          <i class="bi bi-plus-lg"></i>Add recurring bill
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = templates.map(t => `
    <div class="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
      <div class="min-w-0">
        <p class="truncate text-sm font-semibold">${escapeHtml(t.name)}</p>
        <p class="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">${escapeHtml(getCategoryLabel(t.category))} • ${escapeHtml(getWalletLabel(t.wallet))} • ${formatCurrency(t.amount)}</p>
      </div>
      <div class="flex shrink-0 items-center gap-1.5">
        <button type="button" class="btn-primary log-recurring px-3 py-1.5 text-xs" data-id="${t.id}">Log</button>
        <button type="button" class="delete-recurring inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400" data-id="${t.id}" aria-label="Delete recurring bill" title="Delete">
          <i class="bi bi-trash"></i>
        </button>
      </div>
    </div>
  `).join("");

  container.querySelectorAll(".log-recurring").forEach(btn => {
    btn.addEventListener("click", async () => {
      const template = templates.find(t => t.id === btn.dataset.id);
      if (template) {
        try {
          showLoading("Logging bill...");
          await logRecurringBill(template);
          hideLoading();
          await loadDashboardData();
          showToast(`${template.name} logged!`, "success");
        } catch (error) {
          hideLoading();
          showToast(error.message, "danger");
        }
      }
    });
  });

  container.querySelectorAll(".delete-recurring").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (confirm("Delete this recurring bill template?")) {
        try {
          await deleteRecurringTemplate(btn.dataset.id);
          await renderRecurringBills();
        } catch (error) {
          showToast(error.message, "danger");
        }
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Expense & recurring modals
// ---------------------------------------------------------------------------

/**
 * Open add expense modal
 */
function openAddModal() {
  const form = document.getElementById("expenseForm");
  form.reset();
  document.getElementById("expenseId").value = "";
  document.getElementById("expenseCategory").value = "";
  document.getElementById("expenseWallet").value = "";
  document.getElementById("expenseDate").value = formatDateKey();
  renderCategoryPills("expenseCategory");
  renderWalletPills("expenseWallet");
  document.getElementById("expenseModalTitle").textContent = "Add Expense";
  document.getElementById("expenseSubmitBtn").textContent = "Save";
  openLayer("addExpenseModal");
}

/**
 * Open edit expense modal
 */
function openEditModal(expenseId) {
  const expense = allExpenses.find(e => e.id === expenseId);
  if (!expense) return;

  const form = document.getElementById("expenseForm");
  form.reset();
  document.getElementById("expenseId").value = expense.id;
  document.getElementById("expenseAmount").value = expense.amount;
  document.getElementById("expenseCategory").value = expense.category;
  document.getElementById("expenseWallet").value = expense.wallet;
  document.getElementById("expenseDate").value = expense.date;
  document.getElementById("expenseNote").value = expense.note || "";
  renderCategoryPills("expenseCategory", expense.category);
  renderWalletPills("expenseWallet", expense.wallet);
  document.getElementById("expenseModalTitle").textContent = "Edit Expense";
  document.getElementById("expenseSubmitBtn").textContent = "Save Changes";
  openLayer("addExpenseModal");
}

/**
 * Open add recurring bill modal
 */
function openRecurringModal() {
  const form = document.getElementById("recurringForm");
  form.reset();
  document.getElementById("recurringCategory").value = "";
  document.getElementById("recurringWallet").value = "";
  renderCategoryPills("recurringCategory");
  renderWalletPills("recurringWallet");
  openLayer("addRecurringModal");
}

/**
 * Render category selector pills
 */
function renderCategoryPills(inputId, selected = "") {
  const container = document.getElementById(`${inputId}Pills`);
  const selectedId = findCategory(selected)?.id || selected;
  container.innerHTML = CATEGORIES.map(c => `
    <button type="button" class="pill category-pill ${c.id === selectedId ? "pill-active" : ""}" data-category="${c.id}" aria-pressed="${c.id === selectedId}">
      <i class="bi ${c.icon}"></i>${c.name}
    </button>
  `).join("");

  container.querySelectorAll(".category-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".category-pill").forEach(b => {
        b.classList.remove("pill-active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("pill-active");
      btn.setAttribute("aria-pressed", "true");
      document.getElementById(inputId).value = btn.dataset.category;
    });
  });
}

/**
 * Render wallet selector pills
 */
function renderWalletPills(inputId, selected = "") {
  const container = document.getElementById(`${inputId}Pills`);
  const selectedId = findWallet(selected)?.id || selected;
  container.innerHTML = WALLETS.map(w => `
    <button type="button" class="pill wallet-pill ${w.id === selectedId ? "pill-active" : ""}" data-wallet="${w.id}" aria-pressed="${w.id === selectedId}">
      <i class="bi ${w.icon}"></i>${w.name}
    </button>
  `).join("");

  container.querySelectorAll(".wallet-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".wallet-pill").forEach(b => {
        b.classList.remove("pill-active");
        b.setAttribute("aria-pressed", "false");
      });
      btn.classList.add("pill-active");
      btn.setAttribute("aria-pressed", "true");
      document.getElementById(inputId).value = btn.dataset.wallet;
    });
  });
}

/**
 * Handle expense form submit (add or edit)
 */
async function handleExpenseSubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;

  const expenseId = document.getElementById("expenseId").value;
  const expenseData = {
    amount: parseFloat(document.getElementById("expenseAmount").value),
    category: document.getElementById("expenseCategory").value,
    wallet: document.getElementById("expenseWallet").value,
    date: document.getElementById("expenseDate").value,
    note: document.getElementById("expenseNote").value.trim()
  };

  if (!expenseData.category || !expenseData.wallet) {
    showToast("Please select category and wallet", "warning");
    return;
  }

  try {
    showLoading(expenseId ? "Updating..." : "Adding...");
    if (expenseId) {
      await updateExpense(expenseId, expenseData);
      showToast("Expense updated!", "success");
    } else {
      await addExpense(expenseData);
      showToast("Expense added!", "success");
    }
    hideLoading();
    closeLayer("addExpenseModal");
    await loadDashboardData();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

/**
 * Confirm delete expense
 */
function confirmDelete(expenseId) {
  if (confirm("Delete this expense? This cannot be undone.")) {
    deleteExpense(expenseId)
      .then(() => {
        showToast("Expense deleted", "success");
        loadDashboardData();
      })
      .catch(err => showToast(err.message, "danger"));
  }
}

/**
 * Handle month navigation
 */
function navigateMonth(delta) {
  const date = parseMonthKey(currentMonthKey);
  date.setMonth(date.getMonth() + delta);
  currentMonthKey = formatMonthKey(date);
  saveState();
  loadDashboardData();
}

/**
 * Handle filter changes
 */
function handleFilterChange(e) {
  const filterMap = {
    filterCategory: "category",
    filterWallet: "wallet",
    filterAddedBy: "addedBy"
  };
  const key = filterMap[e.target.id];
  if (key) {
    currentFilters[key] = e.target.value;
    saveState();
    renderTransactionList(allExpenses);
  }
}

/**
 * Handle CSV export
 */
function handleExportCSV() {
  const filtered = applyFilters(allExpenses);
  if (filtered.length === 0) {
    showToast("No data to export", "warning");
    return;
  }

  const headers = ["Date", "Category", "Wallet", "Amount", "Note", "Added By"];
  const rows = filtered.map(exp => [
    exp.date,
    getCategoryLabel(exp.category),
    getWalletLabel(exp.wallet),
    exp.amount.toFixed(2),
    exp.note || "",
    exp.addedByName
  ]);

  // Escape quotes: " -> ""
  const escapeCsv = (v) => String(v).replaceAll('"', '""');
  const csv = [headers, ...rows].map(r => r.map(v => `"${escapeCsv(v)}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `expenses-${currentMonthKey}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("CSV exported!", "success");
}

/**
 * Handle add recurring bill
 */
async function handleAddRecurring(e) {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;

  const template = {
    name: document.getElementById("recurringName").value.trim(),
    amount: parseFloat(document.getElementById("recurringAmount").value),
    category: document.getElementById("recurringCategory").value,
    wallet: document.getElementById("recurringWallet").value,
    note: document.getElementById("recurringNote").value.trim()
  };

  if (!template.category || !template.wallet) {
    showToast("Please select category and wallet", "warning");
    return;
  }

  try {
    showLoading("Saving...");
    await saveRecurringTemplate(template);
    hideLoading();
    closeLayer("addRecurringModal");
    form.reset();
    await renderRecurringBills();
    showToast("Recurring bill saved!", "success");
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

/**
 * Setup all event listeners
 */
function setupEventListeners() {
  // Month navigation
  document.getElementById("prevMonth").addEventListener("click", () => navigateMonth(-1));
  document.getElementById("nextMonth").addEventListener("click", () => navigateMonth(1));

  // Filters
  document.getElementById("filterCategory").addEventListener("change", handleFilterChange);
  document.getElementById("filterWallet").addEventListener("change", handleFilterChange);
  document.getElementById("filterAddedBy").addEventListener("change", handleFilterChange);

  // Export CSV
  document.getElementById("exportCsvBtn").addEventListener("click", handleExportCSV);

  // Theme toggle
  document.getElementById("themeToggle").addEventListener("click", toggleTheme);

  // Add expense triggers
  document.getElementById("fabAddExpense").addEventListener("click", openAddModal);
  document.getElementById("addExpenseBtn").addEventListener("click", openAddModal);

  // Recurring bills drawer
  document.getElementById("recurringBtn").addEventListener("click", async () => {
    await renderRecurringBills();
    openLayer("recurringDrawer");
  });

  // Forms
  document.getElementById("expenseForm").addEventListener("submit", handleExpenseSubmit);
  document.getElementById("recurringForm").addEventListener("submit", handleAddRecurring);

  // Sign out & household ID copy
  document.getElementById("signOutBtn").addEventListener("click", () => {
    toggleAccountMenu(false);
    signOutUser();
  });
  document.getElementById("copyHouseholdId").addEventListener("click", () => {
    toggleAccountMenu(false);
    copyHouseholdId();
  });

  // Global click delegation for overlays, account menu and dynamic action buttons
  document.addEventListener("click", (e) => {
    const closer = e.target.closest("[data-close-layer]");
    if (closer) {
      closeLayer(closer.dataset.closeLayer);
      return;
    }

    const actionEl = e.target.closest("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === "open-add-expense") {
        openAddModal();
        return;
      }
      if (action === "open-add-recurring") {
        closeLayer("recurringDrawer");
        openRecurringModal();
        return;
      }
    }

    if (e.target.closest("#accountMenuBtn")) {
      toggleAccountMenu();
      return;
    }
    if (!e.target.closest("#accountMenu")) {
      toggleAccountMenu(false);
    }
  });

  // Close top-most layer on Escape
  document.addEventListener("keydown", (e) => {
    if (e.key !== "Escape") return;

    const accountMenu = document.getElementById("accountMenu");
    if (accountMenu && !accountMenu.classList.contains("hidden")) {
      toggleAccountMenu(false);
      document.getElementById("accountMenuBtn").focus();
      return;
    }
    if (layerStack.length) closeTopLayer();
  });
}

/**
 * Copy household ID to clipboard
 */
function copyHouseholdId() {
  const householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID) || "";
  if (!householdId) {
    showToast("No household ID to copy", "warning");
    return;
  }
  navigator.clipboard.writeText(householdId).then(() => {
    showToast("Household ID copied!", "success");
  }).catch(() => {
    showToast("Could not copy household ID", "danger");
  });
}

// ---------------------------------------------------------------------------
// Formatting & label helpers
// ---------------------------------------------------------------------------

/**
 * Format currency in PHP
 */
export function formatCurrency(amount) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(amount);
}

/**
 * Format date for display
 */
function formatDisplayDate(dateStr) {
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });
}

/**
 * Resolve a stored category value (id or legacy name) to its definition
 */
function findCategory(value) {
  return CATEGORIES.find(c => c.id === value || c.name === value);
}

function getCategoryLabel(value) {
  return findCategory(value)?.name || value;
}

function getCategoryIcon(value) {
  return findCategory(value)?.icon || "bi-three-dots";
}

function getCategoryColor(value) {
  const cat = findCategory(value);
  return CATEGORY_COLORS[value] || (cat && CATEGORY_COLORS[cat.id]) || "#6C757D";
}

/**
 * Resolve a stored wallet value (id or legacy name) to its definition
 */
function findWallet(value) {
  return WALLETS.find(w => w.id === value || w.name === value);
}

function getWalletLabel(value) {
  return findWallet(value)?.name || value;
}

function getWalletIcon(value) {
  return findWallet(value)?.icon || "bi-wallet2";
}

/**
 * Escape HTML
 */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Loading & toasts
// ---------------------------------------------------------------------------

/**
 * Show loading overlay
 */
function showLoading(message = "Loading...") {
  document.getElementById("loadingText").textContent = message;
  const overlay = document.getElementById("loadingOverlay");
  overlay.classList.remove("hidden");
  overlay.classList.add("flex");
}

/**
 * Hide loading overlay
 */
function hideLoading() {
  const overlay = document.getElementById("loadingOverlay");
  overlay.classList.add("hidden");
  overlay.classList.remove("flex");
}

const TOAST_STYLES = {
  success: {
    wrap: "border-emerald-200 bg-emerald-50 text-emerald-800 dark:border-emerald-800/60 dark:bg-emerald-950/90 dark:text-emerald-200",
    icon: "bi-check-circle-fill"
  },
  danger: {
    wrap: "border-rose-200 bg-rose-50 text-rose-800 dark:border-rose-800/60 dark:bg-rose-950/90 dark:text-rose-200",
    icon: "bi-exclamation-octagon-fill"
  },
  warning: {
    wrap: "border-amber-200 bg-amber-50 text-amber-800 dark:border-amber-800/60 dark:bg-amber-950/90 dark:text-amber-200",
    icon: "bi-exclamation-triangle-fill"
  },
  info: {
    wrap: "border-sky-200 bg-sky-50 text-sky-800 dark:border-sky-800/60 dark:bg-sky-950/90 dark:text-sky-200",
    icon: "bi-info-circle-fill"
  }
};

/**
 * Show toast notification
 */
function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  const style = TOAST_STYLES[type] || TOAST_STYLES.info;
  const toast = document.createElement("div");
  toast.className = `pointer-events-auto flex items-start gap-2.5 rounded-xl border px-3.5 py-3 text-sm font-medium shadow-lg shadow-slate-900/10 animate-pop-in ${style.wrap}`;
  toast.setAttribute("role", type === "danger" ? "alert" : "status");
  toast.innerHTML = `
    <i class="bi ${style.icon} mt-0.5 shrink-0"></i>
    <p class="min-w-0 flex-1 break-words">${escapeHtml(message)}</p>
    <button type="button" class="shrink-0 rounded-md p-0.5 opacity-70 transition hover:opacity-100" aria-label="Dismiss notification">
      <i class="bi bi-x-lg text-xs"></i>
    </button>
  `;

  let dismissed = false;
  const dismiss = () => {
    if (dismissed) return;
    dismissed = true;
    toast.classList.add("opacity-0", "translate-y-2");
    setTimeout(() => toast.remove(), 200);
  };

  toast.querySelector("button").addEventListener("click", dismiss);
  container.appendChild(toast);
  setTimeout(dismiss, 3200);
}

// Initialize app on startup
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}
