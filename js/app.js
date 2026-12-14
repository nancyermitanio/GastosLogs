/**
 * Main Application Module
 * UI rendering, event listeners, filters, CSV export
 */

import { onAuthChange, signInWithEmail, createAccountWithEmail, signInWithGoogle, signOutUser, getCurrentUser } from "./auth.js";
import { addExpense, updateExpense, deleteExpense, getExpensesForMonth, getMonthlySummary, getLastSixMonthsSummaries, saveRecurringTemplate, getRecurringTemplates, deleteRecurringTemplate, logRecurringBill, formatDateKey, formatMonthKey, parseMonthKey } from "./db.js";
import { initCharts, updateCategoryChart, updateDailyChart, updateTrendChart, destroyCharts } from "./charts.js";
import { CATEGORIES, WALLETS, STORAGE_KEYS, CATEGORY_COLORS } from "./constants.js";
import { db } from "./firebase-config.js";
import { doc, getDoc } from "https://www.gstatic.com/firebasejs/11.6.0/firebase-firestore.js";
import { COLLECTIONS } from "./constants.js";

// Theme management
const THEME_KEY = "gastoslog_theme";

function initTheme() {
  const savedTheme = localStorage.getItem(THEME_KEY);
  const prefersDark = window.matchMedia("(prefers-color-scheme: dark)").matches;
  const theme = savedTheme || (prefersDark ? "dark" : "light");
  applyTheme(theme);
}

function applyTheme(theme) {
  document.documentElement.setAttribute("data-theme", theme);
  localStorage.setItem(THEME_KEY, theme);
}

function toggleTheme() {
  const currentTheme = document.documentElement.getAttribute("data-theme") || "light";
  const newTheme = currentTheme === "dark" ? "light" : "dark";
  applyTheme(newTheme);
}

let currentMonthKey = formatMonthKey();
let currentFilters = { category: "", wallet: "", addedBy: "" };
let allExpenses = [];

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
      currentFilters = JSON.parse(storedFilters);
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
  document.getElementById("authScreen").classList.remove("d-none");
  renderAuthForms();
}

/**
 * Show household setup modal (create/join)
 */
function showHouseholdSetup() {
  hideAllScreens();
  document.getElementById("householdSetupScreen").classList.remove("d-none");
  renderHouseholdSetup();
}

/**
 * Show main dashboard
 */
function showDashboard() {
  hideAllScreens();
  document.getElementById("dashboardScreen").classList.remove("d-none");
  updateDashboardHeader();
}

/**
 * Hide all main screens
 */
function hideAllScreens() {
  document.querySelectorAll(".main-screen").forEach(el => el.classList.add("d-none"));
}

/**
 * Render auth forms (login/register)
 */
function renderAuthForms() {
  const container = document.getElementById("authForms");
  container.innerHTML = `
    <div class="auth-tabs nav nav-pills mb-3" role="tablist">
      <button class="nav-link active" data-bs-toggle="pill" data-bs-target="#loginTab" role="tab">Login</button>
      <button class="nav-link" data-bs-toggle="pill" data-bs-target="#registerTab" role="tab">Register</button>
    </div>
    <div class="tab-content">
      <div class="tab-pane fade show active" id="loginTab" role="tabpanel">
        <form id="loginForm" class="needs-validation" novalidate>
          <div class="mb-3">
            <label class="form-label">Email</label>
            <input type="email" class="form-control" id="loginEmail" required autocomplete="email">
          </div>
          <div class="mb-3">
            <label class="form-label">Password</label>
            <input type="password" class="form-control" id="loginPassword" required autocomplete="current-password">
          </div>
          <div class="d-grid mb-2">
            <button type="submit" class="btn btn-primary btn-lg">Login</button>
          </div>
          <div class="d-grid mb-2">
            <button type="button" id="googleLoginBtn" class="btn btn-outline-secondary btn-lg">
              <i class="bi bi-google me-2"></i> Continue with Google
            </button>
          </div>
        </form>
      </div>
      <div class="tab-pane fade" id="registerTab" role="tabpanel">
        <form id="registerForm" class="needs-validation" novalidate>
          <div class="mb-3">
            <label class="form-label">Name</label>
            <input type="text" class="form-control" id="registerName" required autocomplete="name">
          </div>
          <div class="mb-3">
            <label class="form-label">Email</label>
            <input type="email" class="form-control" id="registerEmail" required autocomplete="email">
          </div>
          <div class="mb-3">
            <label class="form-label">Password</label>
            <input type="password" class="form-control" id="registerPassword" required minlength="6" autocomplete="new-password">
          </div>
          <div class="d-grid">
            <button type="submit" class="btn btn-success btn-lg">Create Account</button>
          </div>
        </form>
      </div>
    </div>
  `;
  
  document.getElementById("loginForm").addEventListener("submit", handleLogin);
  document.getElementById("registerForm").addEventListener("submit", handleRegister);
  document.getElementById("googleLoginBtn").addEventListener("click", handleGoogleLogin);
}

/**
 * Handle email/password login
 */
async function handleLogin(e) {
  e.preventDefault();
  const form = e.target;
  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    return;
  }
  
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
  const form = e.target;
  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    return;
  }
  
  const name = document.getElementById("registerName").value;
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
    <div class="text-center mb-4">
      <i class="bi bi-house-heart text-primary" style="font-size: 3rem;"></i>
      <h3 class="mt-2">Set Up Your Household</h3>
      <p class="text-muted">Create a new household or join an existing one</p>
    </div>
    <div class="auth-tabs nav nav-pills mb-3" role="tablist">
      <button class="nav-link active" data-bs-toggle="pill" data-bs-target="#createTab" role="tab">Create Household</button>
      <button class="nav-link" data-bs-toggle="pill" data-bs-target="#joinTab" role="tab">Join Household</button>
    </div>
    <div class="tab-content">
      <div class="tab-pane fade show active" id="createTab" role="tabpanel">
        <form id="createHouseholdForm">
          <div class="mb-3">
            <label class="form-label">Household Name</label>
            <input type="text" class="form-control" id="householdName" placeholder="e.g., Smith Family" required>
          </div>
          <div class="d-grid">
            <button type="submit" class="btn btn-primary btn-lg">Create Household</button>
          </div>
        </form>
      </div>
      <div class="tab-pane fade" id="joinTab" role="tabpanel">
        <form id="joinHouseholdForm">
          <div class="mb-3">
            <label class="form-label">Household ID</label>
            <input type="text" class="form-control text-uppercase" id="householdIdInput" placeholder="e.g., A1B2C3D4" maxlength="8" required style="letter-spacing: 0.2em;">
          </div>
          <div class="d-grid">
            <button type="submit" class="btn btn-outline-primary btn-lg">Join Household</button>
          </div>
        </form>
      </div>
    </div>
    <div class="text-center mt-3">
      <button type="button" id="signOutFromSetup" class="btn btn-link">Sign out</button>
    </div>
  `;
  
  document.getElementById("createHouseholdForm").addEventListener("submit", handleCreateHousehold);
  document.getElementById("joinHouseholdForm").addEventListener("submit", handleJoinHousehold);
  document.getElementById("signOutFromSetup").addEventListener("click", () => signOutUser());
}

/**
 * Handle create household
 */
async function handleCreateHousehold(e) {
  e.preventDefault();
  const name = document.getElementById("householdName").value.trim();
  if (!name) return;
  
  const user = getCurrentUser();
  if (!user) return;
  
  try {
    showLoading("Creating household...");
    await import("./auth.js").then(m => m.createHousehold(name, user.uid, user.displayName || name));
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
  const householdId = document.getElementById("householdIdInput").value.trim().toUpperCase();
  if (!householdId) return;
  
  const user = getCurrentUser();
  if (!user) return;
  
  try {
    showLoading("Joining household...");
    await import("./auth.js").then(m => m.joinHousehold(householdId, user.uid, user.displayName || "Member"));
    hideLoading();
    showDashboard();
    await loadDashboardData();
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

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
  document.getElementById("currentMonthDisplayDesktop").textContent = monthStr;
}

/**
 * Update dashboard header with household info
 */
function updateDashboardHeader() {
  const householdName = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_NAME) || "Household";
  const userName = localStorage.getItem(STORAGE_KEYS.USER_NAME) || "User";
  document.getElementById("householdNameDisplay").textContent = householdName;
  document.getElementById("userNameDisplay").textContent = userName;
  document.getElementById("householdNameDisplayDesktop").textContent = householdName;
  document.getElementById("userNameDisplayDesktop").textContent = userName;
  
  // Update dropdown household info
  const householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID) || "XXXXXXXX";
  document.getElementById("dropdownHouseholdName").textContent = householdName;
  document.getElementById("dropdownHouseholdId").textContent = `ID: ${householdId}`;
  document.getElementById("dropdownHouseholdNameDesktop").textContent = householdName;
  document.getElementById("dropdownHouseholdIdDesktop").textContent = `ID: ${householdId}`;
}

/**
 * Render KPI cards
 */
function renderKPICards(summary, expenses) {
  const total = summary?.totalSpent || 0;
  const count = summary?.txCount || expenses.length;
  const dailyAvg = count > 0 ? total / new Date(parseMonthKey(currentMonthKey).getFullYear(), parseMonthKey(currentMonthKey).getMonth() + 1, 0).getDate() : 0;
  
  // Top category
  let topCategory = "—";
  if (summary?.byCategory) {
    const top = Object.entries(summary.byCategory).sort((a, b) => b[1] - a[1])[0];
    if (top) topCategory = top[0];
  }
  
  document.getElementById("kpiTotal").textContent = formatCurrency(total);
  document.getElementById("kpiDailyAvg").textContent = formatCurrency(dailyAvg);
  document.getElementById("kpiTopCategory").textContent = topCategory;
  document.getElementById("kpiCount").textContent = count.toLocaleString();
}

/**
 * Render transaction list with filters
 */
function renderTransactionList(expenses) {
  const container = document.getElementById("transactionList");
  const filtered = applyFilters(expenses);
  
  if (filtered.length === 0) {
    container.innerHTML = `
      <div class="text-center py-5 text-muted">
        <i class="bi bi-receipt-cutoff" style="font-size: 2rem;"></i>
        <p class="mt-2">No expenses found</p>
        <button class="btn btn-sm btn-primary mt-2" data-bs-toggle="modal" data-bs-target="#addExpenseModal">Add your first expense</button>
      </div>
    `;
    return;
  }
  
  container.innerHTML = filtered.map(exp => `
    <div class="transaction-item d-flex align-items-center p-3 border-bottom" data-id="${exp.id}">
      <div class="category-icon me-3" style="background: ${CATEGORY_COLORS[exp.category] || "#6C757D"}20; color: ${CATEGORY_COLORS[exp.category] || "#6C757D"};">
        <i class="bi ${getCategoryIcon(exp.category)}"></i>
      </div>
      <div class="flex-grow-1">
        <div class="d-flex justify-content-between">
          <span class="fw-medium">${exp.category}</span>
          <span class="text-danger fw-bold">${formatCurrency(exp.amount)}</span>
        </div>
        <div class="d-flex gap-3 small text-muted">
          <span><i class="bi bi-wallet2 me-1"></i>${exp.wallet}</span>
          <span><i class="bi bi-calendar me-1"></i>${formatDisplayDate(exp.date)}</span>
          <span><i class="bi bi-person me-1"></i>${escapeHtml(exp.addedByName)}</span>
        </div>
        ${exp.note ? `<div class="small text-muted mt-1">${escapeHtml(exp.note)}</div>` : ""}
      </div>
      <div class="dropdown ms-2">
        <button class="btn btn-sm btn-outline-secondary" data-bs-toggle="dropdown"><i class="bi bi-three-dots-vertical"></i></button>
        <ul class="dropdown-menu dropdown-menu-end">
          <li><button class="dropdown-item edit-expense" data-id="${exp.id}"><i class="bi bi-pencil me-2"></i>Edit</button></li>
          <li><button class="dropdown-item text-danger delete-expense" data-id="${exp.id}"><i class="bi bi-trash me-2"></i>Delete</button></li>
        </ul>
      </div>
    </div>
  `).join("");
  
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
  
  categoryFilter.innerHTML = '<option value="">All Categories</option>' + categories.map(c => `<option value="${c}" ${currentFilters.category === c ? "selected" : ""}>${c}</option>`).join("");
  walletFilter.innerHTML = '<option value="">All Wallets</option>' + wallets.map(w => `<option value="${w}" ${currentFilters.wallet === w ? "selected" : ""}>${w}</option>`).join("");
  addedByFilter.innerHTML = '<option value="">All Members</option>' + addedBy.map(m => `<option value="${m.uid}" ${currentFilters.addedBy === m.uid ? "selected" : ""}>${escapeHtml(m.name)}</option>`).join("");
}

/**
 * Render recurring bills drawer
 */
async function renderRecurringBills() {
  const container = document.getElementById("recurringBillsList");
  const templates = await getRecurringTemplates();
  
  if (templates.length === 0) {
    container.innerHTML = `
      <div class="text-center py-3 text-muted">
        <p class="mb-1">No recurring bills saved</p>
        <button class="btn btn-sm btn-outline-primary" data-bs-toggle="modal" data-bs-target="#addRecurringModal">Add recurring bill</button>
      </div>
    `;
    return;
  }
  
  container.innerHTML = templates.map(t => `
    <div class="d-flex align-items-center justify-content-between p-2 border-bottom">
      <div>
        <div class="fw-medium">${escapeHtml(t.name)}</div>
        <div class="small text-muted">${t.category} • ${t.wallet} • ${formatCurrency(t.amount)}</div>
      </div>
      <div class="d-flex gap-1">
        <button class="btn btn-sm btn-primary log-recurring" data-id="${t.id}">Log</button>
        <button class="btn btn-sm btn-outline-danger delete-recurring" data-id="${t.id}"><i class="bi bi-trash"></i></button>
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

/**
 * Open add expense modal
 */
function openAddModal() {
  const modal = new bootstrap.Modal(document.getElementById("addExpenseModal"));
  document.getElementById("expenseForm").reset();
  document.getElementById("expenseDate").value = formatDateKey();
  renderCategoryPills("expenseCategory");
  renderWalletPills("expenseWallet");
  document.getElementById("expenseId").value = "";
  document.getElementById("expenseModalTitle").textContent = "Add Expense";
  
  // Focus amount input after modal is fully shown
  const modalEl = document.getElementById("addExpenseModal");
  modalEl.addEventListener("shown.bs.modal", () => {
    document.getElementById("expenseAmount").focus();
  }, { once: true });
  
  modal.show();
}

/**
 * Open edit expense modal
 */
function openEditModal(expenseId) {
  const expense = allExpenses.find(e => e.id === expenseId);
  if (!expense) return;
  
  const modal = new bootstrap.Modal(document.getElementById("addExpenseModal"));
  document.getElementById("expenseForm").reset();
  document.getElementById("expenseId").value = expense.id;
  document.getElementById("expenseAmount").value = expense.amount;
  document.getElementById("expenseCategory").value = expense.category;
  document.getElementById("expenseWallet").value = expense.wallet;
  document.getElementById("expenseDate").value = expense.date;
  document.getElementById("expenseNote").value = expense.note || "";
  renderCategoryPills("expenseCategory", expense.category);
  renderWalletPills("expenseWallet", expense.wallet);
  document.getElementById("expenseModalTitle").textContent = "Edit Expense";
  
  // Focus amount input after modal is fully shown
  const modalEl = document.getElementById("addExpenseModal");
  modalEl.addEventListener("shown.bs.modal", () => {
    document.getElementById("expenseAmount").focus();
  }, { once: true });
  
  modal.show();
}

/**
 * Render category selector pills
 */
function renderCategoryPills(inputId, selected = "") {
  const container = document.getElementById(`${inputId}Pills`);
  container.innerHTML = CATEGORIES.map(c => `
    <button type="button" class="btn btn-outline-secondary category-pill ${c.id === selected ? "active" : ""}" data-category="${c.id}">
      <i class="bi ${c.icon} me-1"></i>${c.name}
    </button>
  `).join("");
  
  container.querySelectorAll(".category-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".category-pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
      document.getElementById(inputId).value = btn.dataset.category;
    });
  });
}

/**
 * Render wallet selector pills
 */
function renderWalletPills(inputId, selected = "") {
  const container = document.getElementById(`${inputId}Pills`);
  container.innerHTML = WALLETS.map(w => `
    <button type="button" class="btn btn-outline-secondary wallet-pill ${w.id === selected ? "active" : ""}" data-wallet="${w.id}">
      <i class="bi ${w.icon} me-1"></i>${w.name}
    </button>
  `).join("");
  
  container.querySelectorAll(".wallet-pill").forEach(btn => {
    btn.addEventListener("click", () => {
      container.querySelectorAll(".wallet-pill").forEach(b => b.classList.remove("active"));
      btn.classList.add("active");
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
  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    return;
  }
  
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
    bootstrap.Modal.getInstance(document.getElementById("addExpenseModal")).hide();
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
    exp.category,
    exp.wallet,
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
  if (!form.checkValidity()) {
    form.classList.add("was-validated");
    return;
  }
  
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
    bootstrap.Modal.getInstance(document.getElementById("addRecurringModal")).hide();
    form.reset();
    await renderRecurringBills();
    showToast("Recurring bill saved!", "success");
  } catch (error) {
    hideLoading();
    showToast(error.message, "danger");
  }
}

/**
 * Setup all event listeners
 */
function setupEventListeners() {
  // Month navigation (mobile + desktop)
  document.getElementById("prevMonth").addEventListener("click", () => navigateMonth(-1));
  document.getElementById("nextMonth").addEventListener("click", () => navigateMonth(1));
  document.getElementById("prevMonthDesktop").addEventListener("click", () => navigateMonth(-1));
  document.getElementById("nextMonthDesktop").addEventListener("click", () => navigateMonth(1));
  
  // Filters
  document.getElementById("filterCategory").addEventListener("change", handleFilterChange);
  document.getElementById("filterWallet").addEventListener("change", handleFilterChange);
  document.getElementById("filterAddedBy").addEventListener("change", handleFilterChange);
  
  // Export CSV
  document.getElementById("exportCsvBtn").addEventListener("click", handleExportCSV);
  
  // Theme toggle (mobile + desktop)
  document.getElementById("themeToggle").addEventListener("click", toggleTheme);
  document.getElementById("themeToggleDesktop").addEventListener("click", toggleTheme);
  
  // Add expense FAB
  document.getElementById("fabAddExpense").addEventListener("click", openAddModal);
  document.getElementById("desktopAddExpense").addEventListener("click", openAddModal);
  
  // Expense form
  document.getElementById("expenseForm").addEventListener("submit", handleExpenseSubmit);
  
  // Recurring bill form
  document.getElementById("recurringForm").addEventListener("submit", handleAddRecurring);
  document.getElementById("addRecurringModal").addEventListener("show.bs.modal", () => {
    document.getElementById("recurringForm").reset();
    renderCategoryPills("recurringCategory");
    renderWalletPills("recurringWallet");
  });
  
  // Sign out (mobile + desktop)
  document.getElementById("signOutBtnMobile").addEventListener("click", () => signOutUser());
  document.getElementById("signOutBtnDesktop").addEventListener("click", () => signOutUser());
  
  // Household ID copy (mobile + desktop)
  document.getElementById("copyHouseholdId").addEventListener("click", copyHouseholdId);
  document.getElementById("copyHouseholdIdDesktop").addEventListener("click", copyHouseholdId);
}

/**
 * Copy household ID to clipboard
 */
function copyHouseholdId() {
  const householdId = localStorage.getItem(STORAGE_KEYS.HOUSEHOLD_ID);
  navigator.clipboard.writeText(householdId).then(() => {
    showToast("Household ID copied!", "success");
  });
}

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
 * Get category icon class
 */
function getCategoryIcon(category) {
  const cat = CATEGORIES.find(c => c.id === category);
  return cat ? cat.icon : "bi-three-dots";
}

/**
 * Escape HTML
 */
function escapeHtml(text) {
  const div = document.createElement("div");
  div.textContent = text;
  return div.innerHTML;
}

/**
 * Show loading overlay
 */
function showLoading(message = "Loading...") {
  document.getElementById("loadingText").textContent = message;
  document.getElementById("loadingOverlay").classList.remove("d-none");
}

/**
 * Hide loading overlay
 */
function hideLoading() {
  document.getElementById("loadingOverlay").classList.add("d-none");
}

/**
 * Show toast notification
 */
function showToast(message, type = "info") {
  const container = document.getElementById("toastContainer");
  const toast = document.createElement("div");
  toast.className = `toast align-items-center text-white bg-${type} border-0`;
  toast.setAttribute("role", "alert");
  toast.innerHTML = `
    <div class="d-flex">
      <div class="toast-body">${escapeHtml(message)}</div>
      <button type="button" class="btn-close btn-close-white me-2 m-auto" data-bs-dismiss="toast"></button>
    </div>
  `;
  container.appendChild(toast);
  const bsToast = new bootstrap.Toast(toast, { delay: 3000 });
  bsToast.show();
  toast.addEventListener("hidden.bs.toast", () => toast.remove());
}

// Initialize app on startup
if (document.readyState === "loading") {
  document.addEventListener("DOMContentLoaded", initApp);
} else {
  initApp();
}