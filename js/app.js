/**
 * Main Application Module
 * Cashflow dashboard UI: monthly income/expense view, category management,
 * transaction CRUD, recurring templates, filters and CSV export.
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
  addTransaction,
  updateTransaction,
  deleteTransaction,
  getTransactionsForMonth,
  getMonthlySummary,
  getLastSixMonthsSummaries,
  saveRecurringTemplate,
  getRecurringTemplates,
  deleteRecurringTemplate,
  logRecurringTemplate,
  formatDateKey,
  formatMonthKey,
  parseMonthKey
} from "./db.js";
import {
  ensureCategories,
  getCategories,
  getAllCategories,
  createCategory,
  updateCategory,
  deleteCategory,
  setCategoryArchived,
  resolveCategory,
  refreshCategories,
  invalidateCategories
} from "./categories.js";
import { initCharts, updateCategoryChart, updateDailyChart, updateTrendChart, refreshChartTheme } from "./charts.js";
import {
  WALLETS,
  STORAGE_KEYS,
  COLLECTIONS,
  TRANSACTION_TYPES,
  CATEGORY_ICON_CHOICES,
  CATEGORY_COLOR_CHOICES
} from "./constants.js";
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

// ---------------------------------------------------------------------------
// Application state
// ---------------------------------------------------------------------------
let currentMonthKey = formatMonthKey();
let currentFilters = { type: "", category: "", wallet: "", addedBy: "" };
let allTransactions = [];
let currentSummary = null;
let trendSummaries = [];
let chartMode = TRANSACTION_TYPES.EXPENSE;
let categoryTab = TRANSACTION_TYPES.EXPENSE;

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

export async function initApp() {
  initTheme();
  setupEventListeners();
  restoreState();
  await checkAuthAndLoad();
}

async function checkAuthAndLoad() {
  onAuthChange(async user => {
    if (user) {
      let householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);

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

async function restoreHouseholdFromFirestore(uid) {
  try {
    const userSnap = await getDoc(doc(db, COLLECTIONS.USERS, uid));

    if (userSnap.exists()) {
      const userData = userSnap.data();
      if (userData.householdId) {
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

function restoreState() {
  const storedMonth = localStorage.getItem(STORAGE_KEYS.SELECTED_MONTH);
  if (storedMonth) currentMonthKey = storedMonth;

  const storedFilters = localStorage.getItem(STORAGE_KEYS.FILTERS);
  if (storedFilters) {
    try {
      currentFilters = { type: "", category: "", wallet: "", addedBy: "", ...JSON.parse(storedFilters) };
    } catch (error) {
      currentFilters = { type: "", category: "", wallet: "", addedBy: "" };
    }
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEYS.SELECTED_MONTH, currentMonthKey);
  localStorage.setItem(STORAGE_KEYS.FILTERS, JSON.stringify(currentFilters));
}

function showAuthScreen() {
  hideAllScreens();
  document.getElementById("authScreen").classList.remove("hidden");
  renderAuthForms();
}

function showHouseholdSetup() {
  hideAllScreens();
  document.getElementById("householdSetupScreen").classList.remove("hidden");
  renderHouseholdSetup();
}

function showDashboard() {
  hideAllScreens();
  document.getElementById("dashboardScreen").classList.remove("hidden");
  updateDashboardHeader();
}

function hideAllScreens() {
  closeAllLayers();
  toggleAccountMenu(false);
  document.querySelectorAll(".main-screen").forEach(el => el.classList.add("hidden"));
}

// ---------------------------------------------------------------------------
// Auth & household setup screens
// ---------------------------------------------------------------------------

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

function validateForm(form) {
  if (!form.checkValidity()) {
    form.reportValidity();
    return false;
  }
  return true;
}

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
    invalidateCategories();
    hideLoading();
    showDashboard();
    await loadDashboardData();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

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
    invalidateCategories();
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

async function loadDashboardData() {
  if (!localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID)) return;

  showLoading("Loading cashflow...");

  try {
    await ensureCategories();

    const [transactions, summary, trend] = await Promise.all([
      getTransactionsForMonth(currentMonthKey),
      getMonthlySummary(currentMonthKey),
      getLastSixMonthsSummaries()
    ]);

    allTransactions = transactions;
    currentSummary = summary;
    trendSummaries = trend;

    initCharts();
    renderDashboard();
    hideLoading();
  } catch (error) {
    hideLoading();
    showToast("Failed to load data: " + error.message, "danger");
  }
}

function renderDashboard() {
  updateMonthDisplay();
  renderKPIs();
  renderCategoryBreakdown();
  updateDailyChart(allTransactions);
  updateTrendChart(trendSummaries);
  renderFilters();
  renderTransactionList();
  renderRecurringBills();
}

function updateMonthDisplay() {
  const date = parseMonthKey(currentMonthKey);
  document.getElementById("currentMonthDisplay").textContent =
    date.toLocaleDateString("en-PH", { month: "long", year: "numeric" });
}

function updateDashboardHeader() {
  const householdName = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_NAME) || "Household";
  const userName = localStorage.getItem(STORAGE_KEYS.USER_NAME) || "User";
  document.getElementById("householdNameDisplay").textContent = householdName;
  document.getElementById("userNameDisplay").textContent = userName;

  const householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID) || "XXXXXXXX";
  document.getElementById("dropdownHouseholdName").textContent = householdName;
  document.getElementById("dropdownHouseholdId").textContent = `ID: ${householdId}`;
}

function roundMoney(value) {
  return Math.round((Number(value) + Number.EPSILON) * 100) / 100;
}

function renderKPIs() {
  const income = Number(currentSummary?.totalIncome) || 0;
  const expense = Number(currentSummary?.totalExpense) || 0;
  const net = roundMoney(income - expense);
  const rate = income > 0 ? (net / income) * 100 : null;
  const incomeCount = Number(currentSummary?.incomeCount) || 0;
  const expenseCount = Number(currentSummary?.expenseCount) || 0;

  document.getElementById("kpiIncome").textContent = formatCurrency(income);
  document.getElementById("kpiExpense").textContent = formatCurrency(expense);
  document.getElementById("kpiNet").textContent = formatCurrency(net);
  document.getElementById("kpiSavingsRate").textContent = rate === null ? "—" : `${rate.toFixed(1)}%`;

  document.getElementById("kpiIncomeHint").textContent =
    incomeCount > 0 ? `${incomeCount} ${incomeCount === 1 ? "entry" : "entries"} logged` : "No income logged";
  document.getElementById("kpiExpenseHint").textContent =
    expenseCount > 0 ? `${expenseCount} ${expenseCount === 1 ? "entry" : "entries"} logged` : "No expenses logged";
  document.getElementById("kpiSavingsHint").textContent =
    rate === null ? "Log income to calculate" : "of income kept";

  const netHint = document.getElementById("kpiNetHint");
  netHint.textContent = net > 0
    ? "Surplus — money kept"
    : net < 0
      ? "Deficit — spending exceeded income"
      : "Break-even this month";
  netHint.className = `mt-1 text-[11px] font-medium ${net > 0
    ? "text-emerald-600 dark:text-emerald-400"
    : net < 0
      ? "text-rose-600 dark:text-rose-400"
      : "text-slate-400 dark:text-slate-500"}`;
}

function renderCategoryBreakdown() {
  const isIncome = chartMode === TRANSACTION_TYPES.INCOME;
  const map = isIncome ? currentSummary?.byIncomeCategory : currentSummary?.byCategory;

  const items = Object.entries(map || {})
    .map(([key, value]) => {
      const meta = resolveCategory(key);
      return { label: meta.name, value: Number(value) || 0, color: meta.color };
    })
    .filter(item => item.value > 0)
    .sort((a, b) => b.value - a.value);

  updateCategoryChart(items);
  renderCategoryLegend(items, isIncome);

  document.querySelectorAll("[data-chart-type]").forEach(btn => {
    const active = btn.dataset.chartType === chartMode;
    btn.classList.toggle("chart-tab-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });
}

function renderCategoryLegend(items, isIncome) {
  const container = document.getElementById("categoryLegend");
  if (!container) return;

  if (!items.length) {
    container.innerHTML = `<p class="text-xs text-slate-400 dark:text-slate-500">No ${isIncome ? "income" : "expenses"} recorded for this month.</p>`;
    return;
  }

  container.innerHTML = items.map(item => `
    <span class="inline-flex items-center gap-1.5 rounded-lg bg-slate-50 px-2 py-1 text-xs font-medium text-slate-600 dark:bg-slate-800 dark:text-slate-300">
      <span class="h-2.5 w-2.5 rounded-sm" style="background: ${escapeHtml(item.color)};"></span>
      <span>${escapeHtml(item.label)}</span>
      <span class="tabular-nums text-slate-400 dark:text-slate-500">${formatCurrency(item.value)}</span>
    </span>
  `).join("");
}

function renderTransactionList() {
  const container = document.getElementById("transactionList");
  const filtered = applyFilters(allTransactions);
  const badge = document.getElementById("transactionCountBadge");
  if (badge) badge.textContent = filtered.length.toLocaleString();

  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="flex flex-col items-center justify-center gap-2 px-4 py-12 text-center">
        <div class="flex h-12 w-12 items-center justify-center rounded-2xl bg-slate-100 text-xl text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <i class="bi bi-receipt-cutoff"></i>
        </div>
        <p class="text-sm font-medium text-slate-600 dark:text-slate-300">No transactions found</p>
        <p class="max-w-xs text-xs text-slate-400 dark:text-slate-500">Try adjusting the filters, or log cash coming in or going out for this month.</p>
        <div class="mt-2 flex flex-wrap items-center justify-center gap-2">
          <button type="button" class="btn-primary px-3.5 py-2 text-xs" data-action="open-add" data-type="expense">
            <i class="bi bi-dash-lg"></i>Add expense
          </button>
          <button type="button" class="btn-success px-3.5 py-2 text-xs" data-action="open-add" data-type="income">
            <i class="bi bi-plus-lg"></i>Add income
          </button>
        </div>
      </div>
    `;
    return;
  }

  container.innerHTML = filtered.map(entry => {
    const meta = resolveCategory(entry.category);
    const isIncome = entry.type === TRANSACTION_TYPES.INCOME;
    return `
      <div class="flex items-start gap-3 border-b border-slate-100 px-4 py-3.5 transition last:border-0 hover:bg-slate-50/80 dark:border-slate-800 dark:hover:bg-slate-800/40 sm:px-5" data-id="${entry.id}">
        <div class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base sm:h-11 sm:w-11 sm:text-lg" style="background: ${escapeHtml(meta.color)}1f; color: ${escapeHtml(meta.color)};">
          <i class="bi ${escapeHtml(meta.icon)}"></i>
        </div>
        <div class="min-w-0 flex-1">
          <div class="flex items-start justify-between gap-3">
            <div class="min-w-0">
              <div class="flex items-center gap-1.5">
                <p class="truncate text-sm font-semibold text-slate-900 dark:text-slate-100">${escapeHtml(meta.name)}</p>
                <span class="shrink-0 rounded-full px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide ${isIncome
                  ? "bg-emerald-50 text-emerald-600 dark:bg-emerald-500/15 dark:text-emerald-300"
                  : "bg-rose-50 text-rose-600 dark:bg-rose-500/15 dark:text-rose-300"}">${isIncome ? "In" : "Out"}</span>
              </div>
              <div class="mt-1 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-slate-500 dark:text-slate-400">
                <span class="inline-flex items-center gap-1"><i class="bi ${getWalletIcon(entry.wallet)}"></i>${escapeHtml(getWalletLabel(entry.wallet))}</span>
                <span class="inline-flex items-center gap-1"><i class="bi bi-calendar3"></i>${formatDisplayDate(entry.date)}</span>
                <span class="inline-flex items-center gap-1"><i class="bi bi-person"></i>${escapeHtml(entry.addedByName)}</span>
              </div>
              ${entry.note ? `<p class="mt-1.5 break-words text-xs text-slate-500 dark:text-slate-400">${escapeHtml(entry.note)}</p>` : ""}
            </div>
            <div class="flex shrink-0 flex-col items-end gap-1.5">
              <span class="whitespace-nowrap text-sm font-bold tabular-nums sm:text-base ${isIncome
                ? "text-emerald-600 dark:text-emerald-400"
                : "text-rose-600 dark:text-rose-400"}">${isIncome ? "+" : "−"}${formatCurrency(entry.amount)}</span>
              <div class="flex items-center gap-0.5">
                <button type="button" class="edit-transaction inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-slate-700 dark:hover:text-brand-300 sm:h-8 sm:w-8" data-id="${entry.id}" aria-label="Edit transaction" title="Edit">
                  <i class="bi bi-pencil"></i>
                </button>
                <button type="button" class="delete-transaction inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400 sm:h-8 sm:w-8" data-id="${entry.id}" aria-label="Delete transaction" title="Delete">
                  <i class="bi bi-trash"></i>
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll(".edit-transaction").forEach(btn => {
    btn.addEventListener("click", () => {
      const entry = allTransactions.find(item => item.id === btn.dataset.id);
      if (entry) openTransactionModal({ transaction: entry });
    });
  });

  container.querySelectorAll(".delete-transaction").forEach(btn => {
    btn.addEventListener("click", () => confirmDeleteTransaction(btn.dataset.id));
  });
}

function applyFilters(entries) {
  return entries.filter(entry => {
    if (currentFilters.type && entry.type !== currentFilters.type) return false;
    if (currentFilters.category && entry.category !== currentFilters.category) return false;
    if (currentFilters.wallet && entry.wallet !== currentFilters.wallet) return false;
    if (currentFilters.addedBy && entry.addedByUid !== currentFilters.addedBy) return false;
    return true;
  });
}

function renderFilters() {
  const typeFilter = document.getElementById("filterType");
  const categoryFilter = document.getElementById("filterCategory");
  const walletFilter = document.getElementById("filterWallet");
  const addedByFilter = document.getElementById("filterAddedBy");

  // Categories present in this month's ledger (raw values keep legacy data filterable)
  const categoryOptions = new Map();
  allTransactions.forEach(entry => {
    if (!entry.category || categoryOptions.has(entry.category)) return;
    const meta = resolveCategory(entry.category);
    categoryOptions.set(entry.category, {
      value: entry.category,
      label: meta.name,
      type: meta.type
    });
  });

  const expenseOptions = [...categoryOptions.values()].filter(option => option.type === TRANSACTION_TYPES.EXPENSE)
    .sort((a, b) => a.label.localeCompare(b.label));
  const incomeOptions = [...categoryOptions.values()].filter(option => option.type === TRANSACTION_TYPES.INCOME)
    .sort((a, b) => a.label.localeCompare(b.label));

  const categoryGroups = [
    expenseOptions.length ? `<optgroup label="Expenses">${expenseOptions.map(option =>
      `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}</optgroup>` : "",
    incomeOptions.length ? `<optgroup label="Income">${incomeOptions.map(option =>
      `<option value="${escapeHtml(option.value)}">${escapeHtml(option.label)}</option>`).join("")}</optgroup>` : ""
  ].join("");

  categoryFilter.innerHTML = `<option value="">All categories</option>${categoryGroups}`;

  const walletOptions = new Map();
  allTransactions.forEach(entry => {
    if (entry.wallet && !walletOptions.has(entry.wallet)) walletOptions.set(entry.wallet, getWalletLabel(entry.wallet));
  });
  walletFilter.innerHTML = `<option value="">All wallets</option>${[...walletOptions.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([value, label]) => `<option value="${escapeHtml(value)}">${escapeHtml(label)}</option>`).join("")}`;

  const memberMap = new Map();
  allTransactions.forEach(entry => {
    if (entry.addedByUid && !memberMap.has(entry.addedByUid)) memberMap.set(entry.addedByUid, entry.addedByName || "Member");
  });
  addedByFilter.innerHTML = `<option value="">All members</option>${[...memberMap.entries()]
    .sort((a, b) => a[1].localeCompare(b[1]))
    .map(([uid, name]) => `<option value="${escapeHtml(uid)}">${escapeHtml(name)}</option>`).join("")}`;

  // Drop filters that no longer match the month so the list never looks empty for no reason
  if (currentFilters.type && currentFilters.type !== TRANSACTION_TYPES.EXPENSE && currentFilters.type !== TRANSACTION_TYPES.INCOME) {
    currentFilters.type = "";
  }
  if (currentFilters.category && !categoryOptions.has(currentFilters.category)) currentFilters.category = "";
  if (currentFilters.wallet && !walletOptions.has(currentFilters.wallet)) currentFilters.wallet = "";
  if (currentFilters.addedBy && !memberMap.has(currentFilters.addedBy)) currentFilters.addedBy = "";

  typeFilter.value = currentFilters.type;
  categoryFilter.value = currentFilters.category;
  walletFilter.value = currentFilters.wallet;
  addedByFilter.value = currentFilters.addedBy;
  saveState();
}

async function renderRecurringBills() {
  const container = document.getElementById("recurringBillsList");
  if (!container) return;

  let templates = [];
  try {
    templates = await getRecurringTemplates();
  } catch (error) {
    console.warn("Failed to load recurring templates:", error);
    container.innerHTML = `<p class="px-2 py-6 text-center text-sm text-slate-500 dark:text-slate-400">Unable to load recurring templates right now.</p>`;
    return;
  }

  if (templates.length === 0) {
    container.innerHTML = `
      <div class="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <div class="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-lg text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <i class="bi bi-calendar2-week"></i>
        </div>
        <p class="text-sm font-medium text-slate-600 dark:text-slate-300">No recurring templates saved</p>
        <p class="max-w-xs text-xs text-slate-400 dark:text-slate-500">Save fixed bills or steady income for one-tap logging.</p>
        <button type="button" class="btn-outline mt-1 px-3.5 py-2 text-xs" data-action="open-add-recurring">
          <i class="bi bi-plus-lg"></i>Add recurring entry
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = templates.map(template => {
    const meta = resolveCategory(template.category);
    const isIncome = template.type === TRANSACTION_TYPES.INCOME;
    return `
      <div class="flex items-center justify-between gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
        <div class="flex min-w-0 items-center gap-2.5">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl" style="background: ${escapeHtml(meta.color)}1f; color: ${escapeHtml(meta.color)};">
            <i class="bi ${escapeHtml(meta.icon)}"></i>
          </span>
          <div class="min-w-0">
            <p class="truncate text-sm font-semibold">${escapeHtml(template.name)}</p>
            <p class="mt-0.5 truncate text-xs text-slate-500 dark:text-slate-400">${escapeHtml(meta.name)} • ${escapeHtml(getWalletLabel(template.wallet))} • ${formatCurrency(template.amount)}</p>
          </div>
        </div>
        <div class="flex shrink-0 items-center gap-1.5">
          <button type="button" class="btn-primary log-recurring px-3 py-1.5 text-xs" data-id="${template.id}">${isIncome ? "Add in" : "Log"}</button>
          <button type="button" class="delete-recurring inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400" data-id="${template.id}" aria-label="Delete recurring template" title="Delete">
            <i class="bi bi-trash"></i>
          </button>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll(".log-recurring").forEach(btn => {
    btn.addEventListener("click", async () => {
      const template = templates.find(item => item.id === btn.dataset.id);
      if (!template) return;
      try {
        showLoading("Logging entry...");
        await logRecurringTemplate(template);
        hideLoading();
        await loadDashboardData();
        showToast(`${template.name} logged!`, "success");
      } catch (error) {
        hideLoading();
        showToast(error.message, "danger");
      }
    });
  });

  container.querySelectorAll(".delete-recurring").forEach(btn => {
    btn.addEventListener("click", async () => {
      if (!confirm("Delete this recurring template?")) return;
      try {
        await deleteRecurringTemplate(btn.dataset.id);
        await renderRecurringBills();
        showToast("Recurring template deleted", "success");
      } catch (error) {
        showToast(error.message, "danger");
      }
    });
  });
}

// ---------------------------------------------------------------------------
// Transaction modal
// ---------------------------------------------------------------------------

function openTransactionModal({ type = TRANSACTION_TYPES.EXPENSE, transaction = null } = {}) {
  const form = document.getElementById("transactionForm");
  form.reset();

  const entryType = transaction ? transaction.type : type;

  document.getElementById("transactionId").value = transaction?.id || "";
  document.getElementById("transactionAmount").value = transaction ? transaction.amount : "";
  document.getElementById("transactionDate").value = transaction?.date || formatDateKey();
  document.getElementById("transactionNote").value = transaction?.note || "";
  document.getElementById("transactionWallet").value = transaction?.wallet || "";

  setTransactionType(entryType, { selectedCategory: transaction?.category || "" });
  renderWalletPills("transactionWallet", transaction?.wallet || "");
  updateTransactionModalLabels();
  openLayer("transactionModal");
}

function setTransactionType(type, { selectedCategory = "" } = {}) {
  const normalized = type === TRANSACTION_TYPES.INCOME ? TRANSACTION_TYPES.INCOME : TRANSACTION_TYPES.EXPENSE;

  document.getElementById("transactionType").value = normalized;
  document.getElementById("transactionCategory").value = selectedCategory;

  document.querySelectorAll("[data-tx-type]").forEach(btn => {
    const active = btn.dataset.txType === normalized;
    btn.classList.toggle("segmented-btn-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });

  renderCategoryPills("transactionCategory", selectedCategory, normalized);
  updateTransactionModalLabels();
}

function updateTransactionModalLabels() {
  const isEdit = Boolean(document.getElementById("transactionId").value);
  const type = document.getElementById("transactionType").value;
  const label = type === TRANSACTION_TYPES.INCOME ? "income" : "expense";

  document.getElementById("transactionModalTitle").textContent = isEdit ? "Edit transaction" : `Add ${label}`;
  document.getElementById("transactionSubmitLabel").textContent = isEdit ? "Save changes" : `Save ${label}`;
}

function renderCategoryPills(inputId, selected = "", type = TRANSACTION_TYPES.EXPENSE) {
  const container = document.getElementById(`${inputId}Pills`);
  if (!container) return;

  const selectedMeta = resolveCategory(selected);
  let options = getCategories(type);

  // Keep an archived/legacy category selectable while editing historic entries
  if (selected && !options.some(category => category.id === selectedMeta.id)) {
    options = [{ ...selectedMeta, archived: true }, ...options];
  }

  if (options.length === 0) {
    container.innerHTML = `
      <div class="flex flex-col gap-2 rounded-xl border border-dashed border-slate-200 p-3 text-xs text-slate-500 dark:border-slate-700 dark:text-slate-400">
        <span>No ${type} categories yet.</span>
        <button type="button" class="btn-outline w-fit px-3 py-1.5 text-xs" data-action="open-categories">
          <i class="bi bi-tags"></i>Manage categories
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = options.map(category => {
    const active = category.id === selectedMeta.id
      || category.id === selected
      || category.name === selected;
    return `
      <button type="button" class="pill category-pill ${active ? "pill-active" : ""}" data-category="${escapeHtml(category.id)}" aria-pressed="${active}">
        <i class="bi ${escapeHtml(category.icon)}"></i>${escapeHtml(category.name)}${category.archived ? '<i class="bi bi-archive text-[10px] opacity-70"></i>' : ""}
      </button>
    `;
  }).join("");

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

function renderWalletPills(inputId, selected = "") {
  const container = document.getElementById(`${inputId}Pills`);
  if (!container) return;

  const selectedId = findWallet(selected)?.id || selected;

  container.innerHTML = WALLETS.map(wallet => `
    <button type="button" class="pill wallet-pill ${wallet.id === selectedId ? "pill-active" : ""}" data-wallet="${wallet.id}" aria-pressed="${wallet.id === selectedId}">
      <i class="bi ${wallet.icon}"></i>${wallet.name}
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

async function handleTransactionSubmit(e) {
  e.preventDefault();
  const form = e.target;
  if (!validateForm(form)) return;

  const entryId = document.getElementById("transactionId").value;
  const payload = {
    type: document.getElementById("transactionType").value,
    amount: parseFloat(document.getElementById("transactionAmount").value),
    category: document.getElementById("transactionCategory").value,
    wallet: document.getElementById("transactionWallet").value,
    date: document.getElementById("transactionDate").value,
    note: document.getElementById("transactionNote").value.trim()
  };

  if (!payload.category || !payload.wallet) {
    showToast("Please select a category and wallet.", "warning");
    return;
  }

  const label = payload.type === TRANSACTION_TYPES.INCOME ? "Income" : "Expense";

  try {
    showLoading(entryId ? "Saving changes..." : "Saving...");
    if (entryId) {
      await updateTransaction(entryId, payload);
      showToast("Transaction updated!", "success");
    } else {
      await addTransaction(payload);
      showToast(`${label} added!`, "success");
    }
    hideLoading();
    closeLayer("transactionModal");
    await loadDashboardData();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

function confirmDeleteTransaction(entryId) {
  const entry = allTransactions.find(item => item.id === entryId);
  const label = entry ? `${resolveCategory(entry.category).name} (${formatCurrency(entry.amount)})` : "this transaction";

  if (!confirm(`Delete ${label}? This cannot be undone.`)) return;

  deleteTransaction(entryId)
    .then(() => {
      showToast("Transaction deleted", "success");
      return loadDashboardData();
    })
    .catch(error => showToast(error.message, "danger"));
}

function navigateMonth(delta) {
  const date = parseMonthKey(currentMonthKey);
  date.setMonth(date.getMonth() + delta);
  currentMonthKey = formatMonthKey(date);
  saveState();
  loadDashboardData();
}

function handleFilterChange(e) {
  const filterMap = {
    filterType: "type",
    filterCategory: "category",
    filterWallet: "wallet",
    filterAddedBy: "addedBy"
  };
  const key = filterMap[e.target.id];
  if (!key) return;

  currentFilters[key] = e.target.value;
  saveState();
  renderTransactionList();
}

function handleExportCSV() {
  const filtered = applyFilters(allTransactions);
  if (filtered.length === 0) {
    showToast("No data to export", "warning");
    return;
  }

  const headers = ["Date", "Type", "Category", "Wallet", "Amount", "Note", "Added By"];
  const rows = filtered.map(entry => [
    entry.date,
    entry.type === TRANSACTION_TYPES.INCOME ? "Income" : "Expense",
    resolveCategory(entry.category).name,
    getWalletLabel(entry.wallet),
    Number(entry.amount).toFixed(2),
    entry.note || "",
    entry.addedByName
  ]);

  const escapeCsv = value => String(value).replaceAll('"', '""');
  const csv = [headers, ...rows].map(row => row.map(value => `"${escapeCsv(value)}"`).join(",")).join("\n");
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8;" });
  const link = document.createElement("a");
  link.href = URL.createObjectURL(blob);
  link.download = `gastoslog-cashflow-${currentMonthKey}.csv`;
  link.click();
  URL.revokeObjectURL(link.href);
  showToast("CSV exported!", "success");
}

// ---------------------------------------------------------------------------
// Recurring templates
// ---------------------------------------------------------------------------

function openRecurringModal() {
  const form = document.getElementById("recurringForm");
  form.reset();

  document.getElementById("recurringCategory").value = "";
  document.getElementById("recurringWallet").value = "";

  setRecurringType(TRANSACTION_TYPES.EXPENSE);
  renderWalletPills("recurringWallet");
  openLayer("recurringModal");
}

function setRecurringType(type) {
  const normalized = type === TRANSACTION_TYPES.INCOME ? TRANSACTION_TYPES.INCOME : TRANSACTION_TYPES.EXPENSE;

  document.getElementById("recurringType").value = normalized;
  document.getElementById("recurringCategory").value = "";

  document.querySelectorAll("[data-template-type]").forEach(btn => {
    const active = btn.dataset.templateType === normalized;
    btn.classList.toggle("segmented-btn-active", active);
    btn.setAttribute("aria-pressed", String(active));
  });

  renderCategoryPills("recurringCategory", "", normalized);
}

async function handleAddRecurring(e) {
  e.preventDefault();
  if (!validateForm(e.target)) return;

  const template = {
    name: document.getElementById("recurringName").value.trim(),
    type: document.getElementById("recurringType").value,
    amount: parseFloat(document.getElementById("recurringAmount").value),
    category: document.getElementById("recurringCategory").value,
    wallet: document.getElementById("recurringWallet").value,
    note: document.getElementById("recurringNote").value.trim()
  };

  if (!template.category || !template.wallet) {
    showToast("Please select a category and wallet.", "warning");
    return;
  }

  try {
    showLoading("Saving...");
    await saveRecurringTemplate(template);
    hideLoading();
    closeLayer("recurringModal");
    e.target.reset();
    await renderRecurringBills();
    showToast("Recurring entry saved!", "success");
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

// ---------------------------------------------------------------------------
// Category manager
// ---------------------------------------------------------------------------

function countCategoryUsage(categoryId) {
  return allTransactions.filter(entry =>
    entry.category === categoryId || resolveCategory(entry.category).id === categoryId
  ).length;
}

/** Re-render category pickers if a transaction/recurring form is open */
function refreshOpenCategoryPickers() {
  const transactionModal = document.getElementById("transactionModal");
  if (transactionModal && !transactionModal.classList.contains("hidden")) {
    renderCategoryPills(
      "transactionCategory",
      document.getElementById("transactionCategory").value,
      document.getElementById("transactionType").value
    );
  }

  const recurringModal = document.getElementById("recurringModal");
  if (recurringModal && !recurringModal.classList.contains("hidden")) {
    renderCategoryPills(
      "recurringCategory",
      document.getElementById("recurringCategory").value,
      document.getElementById("recurringType").value
    );
  }
}

function setCategoryTab(tab) {
  categoryTab = tab === TRANSACTION_TYPES.INCOME ? TRANSACTION_TYPES.INCOME : TRANSACTION_TYPES.EXPENSE;
  renderCategoryTabs();
  renderCategoryList();
}

function renderCategoryTabs() {
  document.querySelectorAll("[data-cat-tab]").forEach(btn => {
    const active = btn.dataset.catTab === categoryTab;
    btn.classList.toggle("nav-tab-active", active);
    btn.setAttribute("aria-selected", String(active));
  });

  const subtitle = document.getElementById("categoryDrawerSubtitle");
  if (subtitle) {
    subtitle.textContent = categoryTab === TRANSACTION_TYPES.INCOME
      ? "Where money comes from"
      : "Where money goes";
  }
}

function openCategoryManager() {
  toggleAccountMenu(false);
  renderCategoryTabs();
  renderCategoryList();
  openLayer("categoryDrawer");
}

function renderCategoryList() {
  const container = document.getElementById("categoryList");
  if (!container) return;

  const items = getAllCategories({ includeArchived: true })
    .filter(category => category.type === categoryTab)
    .sort((a, b) => (Number(a.archived) - Number(b.archived))
      || (Number(a.order) - Number(b.order))
      || a.name.localeCompare(b.name));

  if (items.length === 0) {
    container.innerHTML = `
      <div class="flex flex-col items-center gap-2 px-4 py-8 text-center">
        <div class="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-lg text-slate-400 dark:bg-slate-800 dark:text-slate-500">
          <i class="bi bi-tags"></i>
        </div>
        <p class="text-sm font-medium text-slate-600 dark:text-slate-300">No ${categoryTab} categories</p>
        <button type="button" class="btn-outline mt-1 px-3.5 py-2 text-xs" data-action="open-category-form">
          <i class="bi bi-plus-lg"></i>Create category
        </button>
      </div>
    `;
    return;
  }

  container.innerHTML = items.map(category => {
    const usage = countCategoryUsage(category.id);
    return `
      <div class="flex items-center gap-3 rounded-xl border border-slate-100 bg-slate-50/70 p-3 dark:border-slate-800 dark:bg-slate-800/50">
        <span class="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl text-base" style="background: ${escapeHtml(category.color)}1f; color: ${escapeHtml(category.color)};">
          <i class="bi ${escapeHtml(category.icon)}"></i>
        </span>
        <div class="min-w-0 flex-1">
          <div class="flex items-center gap-1.5">
            <p class="truncate text-sm font-semibold">${escapeHtml(category.name)}</p>
            ${category.archived ? '<span class="shrink-0 rounded-full bg-slate-200 px-1.5 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-slate-500 dark:bg-slate-700 dark:text-slate-400">Archived</span>' : ""}
          </div>
          <p class="mt-0.5 text-xs text-slate-500 dark:text-slate-400">${usage} ${usage === 1 ? "transaction" : "transactions"} this month</p>
        </div>
        <div class="flex shrink-0 items-center gap-0.5">
          <button type="button" class="edit-category inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-brand-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-brand-500 dark:hover:bg-slate-700 dark:hover:text-brand-300" data-id="${category.id}" aria-label="Edit ${escapeHtml(category.name)}" title="Edit">
            <i class="bi bi-pencil"></i>
          </button>
          <button type="button" class="archive-category inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-slate-100 hover:text-amber-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-amber-500 dark:hover:bg-slate-700 dark:hover:text-amber-300" data-id="${category.id}" aria-label="${category.archived ? "Restore" : "Archive"} ${escapeHtml(category.name)}" title="${category.archived ? "Restore" : "Archive"}">
            <i class="bi ${category.archived ? "bi-arrow-counterclockwise" : "bi-archive"}"></i>
          </button>
          <button type="button" class="delete-category inline-flex h-9 w-9 items-center justify-center rounded-lg text-slate-400 transition hover:bg-rose-50 hover:text-rose-600 focus:outline-none focus-visible:ring-2 focus-visible:ring-rose-500 dark:hover:bg-rose-950/50 dark:hover:text-rose-400" data-id="${category.id}" aria-label="Delete ${escapeHtml(category.name)}" title="Delete">
            <i class="bi bi-trash"></i>
          </button>
        </div>
      </div>
    `;
  }).join("");

  container.querySelectorAll(".edit-category").forEach(btn => {
    btn.addEventListener("click", () => {
      const category = getAllCategories({ includeArchived: true }).find(item => item.id === btn.dataset.id);
      if (category) openCategoryForm(category);
    });
  });

  container.querySelectorAll(".archive-category").forEach(btn => {
    btn.addEventListener("click", async () => {
      const category = getAllCategories({ includeArchived: true }).find(item => item.id === btn.dataset.id);
      if (!category) return;
      try {
        await setCategoryArchived(category.id, !category.archived);
        renderCategoryList();
        renderDashboard();
        refreshOpenCategoryPickers();
        showToast(category.archived ? "Category restored" : "Category archived", "success");
      } catch (error) {
        showToast(error.message, "danger");
      }
    });
  });

  container.querySelectorAll(".delete-category").forEach(btn => {
    btn.addEventListener("click", async () => {
      const category = getAllCategories({ includeArchived: true }).find(item => item.id === btn.dataset.id);
      if (!category) return;

      const usage = countCategoryUsage(category.id);
      if (usage > 0) {
        showToast("This category is used by transactions. Archive it instead.", "warning");
        return;
      }
      if (!confirm(`Delete "${category.name}" permanently? Past months are not checked, so archiving is safer for your history.`)) return;

      try {
        await deleteCategory(category.id);
        renderCategoryList();
        renderDashboard();
        refreshOpenCategoryPickers();
        showToast("Category deleted", "success");
      } catch (error) {
        showToast(error.message, "danger");
      }
    });
  });
}

function openCategoryForm(category = null) {
  const form = document.getElementById("categoryForm");
  form.reset();

  const type = category?.type || categoryTab;
  const icon = category?.icon || CATEGORY_ICON_CHOICES[0];
  const color = category?.color || CATEGORY_COLOR_CHOICES[0];

  document.getElementById("categoryId").value = category?.id || "";
  document.getElementById("categoryType").value = type;
  document.getElementById("categoryName").value = category?.name || "";
  document.getElementById("categoryIcon").value = icon;
  document.getElementById("categoryColor").value = color;

  document.getElementById("categoryModalTitle").textContent = category
    ? "Edit category"
    : `New ${type} category`;
  document.getElementById("categorySubmitLabel").textContent = category ? "Save changes" : "Create category";

  renderIconPicker(icon);
  renderColorPicker(color);
  openLayer("categoryModal");
}

function renderIconPicker(selected) {
  const container = document.getElementById("categoryIconGrid");
  if (!container) return;

  container.innerHTML = CATEGORY_ICON_CHOICES.map(icon => `
    <button type="button" class="icon-choice ${icon === selected ? "icon-choice-active" : ""}" data-icon="${icon}" aria-pressed="${icon === selected}" aria-label="Icon ${icon}">
      <i class="bi ${icon}"></i>
    </button>
  `).join("");
}

function renderColorPicker(selected) {
  const container = document.getElementById("categoryColorGrid");
  if (!container) return;

  container.innerHTML = CATEGORY_COLOR_CHOICES.map(color => `
    <button type="button" class="swatch ${color.toLowerCase() === String(selected).toLowerCase() ? "swatch-active" : ""}" data-color="${color}" style="background-color: ${color};" aria-pressed="${color.toLowerCase() === String(selected).toLowerCase()}" aria-label="Color ${color}">
    </button>
  `).join("");
}

async function handleCategorySubmit(e) {
  e.preventDefault();
  if (!validateForm(e.target)) return;

  const categoryId = document.getElementById("categoryId").value;
  const name = document.getElementById("categoryName").value.trim();
  const type = document.getElementById("categoryType").value;
  const icon = document.getElementById("categoryIcon").value;
  const color = document.getElementById("categoryColor").value;

  try {
    showLoading(categoryId ? "Saving category..." : "Creating category...");
    if (categoryId) {
      await updateCategory(categoryId, { name, icon, color });
      showToast("Category updated!", "success");
    } else {
      await createCategory({ name, type, icon, color });
      showToast("Category created!", "success");
    }
    hideLoading();
    closeLayer("categoryModal");
    renderCategoryList();
    renderDashboard();
    refreshOpenCategoryPickers();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

async function refreshCategoryData() {
  try {
    showLoading("Refreshing categories...");
    await refreshCategories();
    hideLoading();
    renderCategoryList();
    renderDashboard();
    refreshOpenCategoryPickers();
    showToast("Categories refreshed", "success");
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

// ---------------------------------------------------------------------------
// Events
// ---------------------------------------------------------------------------

function setupEventListeners() {
  document.getElementById("prevMonth").addEventListener("click", () => navigateMonth(-1));
  document.getElementById("nextMonth").addEventListener("click", () => navigateMonth(1));

  document.getElementById("filterType").addEventListener("change", handleFilterChange);
  document.getElementById("filterCategory").addEventListener("change", handleFilterChange);
  document.getElementById("filterWallet").addEventListener("change", handleFilterChange);
  document.getElementById("filterAddedBy").addEventListener("change", handleFilterChange);

  document.getElementById("exportCsvBtn").addEventListener("click", handleExportCSV);
  document.getElementById("themeToggle").addEventListener("click", toggleTheme);

  document.getElementById("fabAddTransaction").addEventListener("click", () => openTransactionModal());
  document.getElementById("addTransactionBtn").addEventListener("click", () => openTransactionModal());
  document.getElementById("categoriesBtn").addEventListener("click", openCategoryManager);

  document.getElementById("recurringBtn").addEventListener("click", async () => {
    await renderRecurringBills();
    openLayer("recurringDrawer");
  });

  document.getElementById("transactionForm").addEventListener("submit", handleTransactionSubmit);
  document.getElementById("recurringForm").addEventListener("submit", handleAddRecurring);
  document.getElementById("categoryForm").addEventListener("submit", handleCategorySubmit);
  document.getElementById("addCategoryBtn").addEventListener("click", () => openCategoryForm());
  document.getElementById("refreshCategoriesBtn").addEventListener("click", refreshCategoryData);

  document.querySelectorAll("[data-tx-type]").forEach(btn => {
    btn.addEventListener("click", () => {
      // Re-clicking the active type keeps the current category selection
      if (document.getElementById("transactionType").value === btn.dataset.txType) return;
      setTransactionType(btn.dataset.txType);
    });
  });

  document.querySelectorAll("[data-template-type]").forEach(btn => {
    btn.addEventListener("click", () => {
      if (document.getElementById("recurringType").value === btn.dataset.templateType) return;
      setRecurringType(btn.dataset.templateType);
    });
  });

  document.querySelectorAll("[data-chart-type]").forEach(btn => {
    btn.addEventListener("click", () => {
      chartMode = btn.dataset.chartType === TRANSACTION_TYPES.INCOME
        ? TRANSACTION_TYPES.INCOME
        : TRANSACTION_TYPES.EXPENSE;
      renderCategoryBreakdown();
    });
  });

  document.querySelectorAll("[data-cat-tab]").forEach(btn => {
    btn.addEventListener("click", () => setCategoryTab(btn.dataset.catTab));
  });

  document.getElementById("categoryIconGrid").addEventListener("click", e => {
    const choice = e.target.closest("[data-icon]");
    if (!choice) return;
    document.getElementById("categoryIcon").value = choice.dataset.icon;
    renderIconPicker(choice.dataset.icon);
  });

  document.getElementById("categoryColorGrid").addEventListener("click", e => {
    const choice = e.target.closest("[data-color]");
    if (!choice) return;
    document.getElementById("categoryColor").value = choice.dataset.color;
    renderColorPicker(choice.dataset.color);
  });

  document.getElementById("signOutBtn").addEventListener("click", () => {
    toggleAccountMenu(false);
    invalidateCategories();
    signOutUser();
  });

  document.getElementById("copyHouseholdId").addEventListener("click", () => {
    toggleAccountMenu(false);
    copyHouseholdId();
  });

  // Delegated clicks for overlays and dynamic action buttons
  document.addEventListener("click", e => {
    const closer = e.target.closest("[data-close-layer]");
    if (closer) {
      closeLayer(closer.dataset.closeLayer);
      return;
    }

    const actionEl = e.target.closest("[data-action]");
    if (actionEl) {
      const action = actionEl.dataset.action;
      if (action === "open-add") {
        const type = actionEl.dataset.type === TRANSACTION_TYPES.INCOME
          ? TRANSACTION_TYPES.INCOME
          : TRANSACTION_TYPES.EXPENSE;
        openTransactionModal({ type });
        return;
      }
      if (action === "open-add-recurring") {
        closeLayer("recurringDrawer");
        openRecurringModal();
        return;
      }
      if (action === "open-categories") {
        toggleAccountMenu(false);
        renderCategoryTabs();
        renderCategoryList();
        openLayer("categoryDrawer");
        return;
      }
      if (action === "open-category-form") {
        openCategoryForm();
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

  document.addEventListener("keydown", e => {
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

function copyHouseholdId() {
  const householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID) || "";
  if (!householdId) {
    showToast("No household ID to copy", "warning");
    return;
  }
  navigator.clipboard.writeText(householdId)
    .then(() => showToast("Household ID copied!", "success"))
    .catch(() => showToast("Could not copy household ID", "danger"));
}

// ---------------------------------------------------------------------------
// Formatting & label helpers
// ---------------------------------------------------------------------------

export function formatCurrency(amount) {
  return new Intl.NumberFormat("en-PH", {
    style: "currency",
    currency: "PHP",
    minimumFractionDigits: 2
  }).format(Number(amount) || 0);
}

function formatDisplayDate(dateStr) {
  if (!dateStr) return "";
  const date = new Date(dateStr + "T00:00:00");
  return date.toLocaleDateString("en-PH", { weekday: "short", month: "short", day: "numeric" });
}

function findWallet(value) {
  return WALLETS.find(wallet => wallet.id === value || wallet.name === value);
}

function getWalletLabel(value) {
  return findWallet(value)?.name || value || "Wallet";
}

function getWalletIcon(value) {
  return findWallet(value)?.icon || "bi-wallet2";
}

function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text == null ? "" : String(text);
  return div.innerHTML;
}

// ---------------------------------------------------------------------------
// Loading & toasts
// ---------------------------------------------------------------------------

function showLoading(message = "Loading...") {
  document.getElementById("loadingText").textContent = message;
  const overlay = document.getElementById("loadingOverlay");
  overlay.classList.remove("hidden");
  overlay.classList.add("flex");
}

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

if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}
