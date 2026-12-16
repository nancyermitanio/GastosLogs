/**
 * Application Constants
 * Shared definitions for the cashflow tracker: transaction types, seeded
 * categories, wallets and storage keys.
 *
 * Currency: Philippine Peso (PHP / en-PH)
 */

/** Transaction kinds supported by the ledger */
export const TRANSACTION_TYPES = {
  EXPENSE: "expense",
  INCOME: "income"
};

/** UI metadata per transaction type */
export const TYPE_META = {
  expense: {
    key: "expense",
    label: "Expense",
    plural: "Expenses",
    icon: "bi-arrow-up-right",
    sign: "-"
  },
  income: {
    key: "income",
    label: "Income",
    plural: "Income",
    icon: "bi-arrow-down-left",
    sign: "+"
  }
};

/**
 * Default categories.
 *
 * These are written once per household into
 * `households/{householdId}/categories/{id}` on first use. After that the
 * Firestore documents are the source of truth and can be edited/archived
 * through the in-app category manager. Stable IDs are kept for
 * backwards-compatibility with older expense documents.
 */
export const DEFAULT_CATEGORIES = [
  // Expense categories
  { id: "food-dining", name: "Food & Dining", type: "expense", icon: "bi-cup-hot", color: "#F43F5E" },
  { id: "groceries", name: "Groceries", type: "expense", icon: "bi-cart", color: "#14B8A6" },
  { id: "transport", name: "Transport", type: "expense", icon: "bi-bus-front", color: "#06B6D4" },
  { id: "utilities", name: "Utilities", type: "expense", icon: "bi-lightning-charge", color: "#F59E0B" },
  { id: "housing", name: "Rent & Housing", type: "expense", icon: "bi-house-door", color: "#F97316" },
  { id: "household-supplies", name: "Household Supplies", type: "expense", icon: "bi-basket", color: "#84CC16" },
  { id: "kids-family", name: "Kids & Family", type: "expense", icon: "bi-people", color: "#EC4899" },
  { id: "health", name: "Health", type: "expense", icon: "bi-heart-pulse", color: "#8B5CF6" },
  { id: "education", name: "Education", type: "expense", icon: "bi-mortarboard", color: "#6366F1" },
  { id: "entertainment", name: "Entertainment", type: "expense", icon: "bi-controller", color: "#EF4444" },
  { id: "shopping", name: "Shopping", type: "expense", icon: "bi-bag", color: "#3B82F6" },
  { id: "maintenance", name: "Maintenance", type: "expense", icon: "bi-tools", color: "#64748B" },
  { id: "debt", name: "Debt & Loans", type: "expense", icon: "bi-credit-card-2-front", color: "#FB7185" },
  { id: "savings", name: "Savings", type: "expense", icon: "bi-piggy-bank", color: "#10B981" },
  { id: "other", name: "Other", type: "expense", icon: "bi-three-dots", color: "#64748B" },

  // Income categories
  { id: "salary", name: "Salary", type: "income", icon: "bi-cash-coin", color: "#10B981" },
  { id: "business", name: "Business", type: "income", icon: "bi-shop", color: "#0EA5E9" },
  { id: "freelance", name: "Freelance", type: "income", icon: "bi-laptop", color: "#6366F1" },
  { id: "allowance", name: "Allowance", type: "income", icon: "bi-wallet2", color: "#F59E0B" },
  { id: "gifts", name: "Gifts", type: "income", icon: "bi-gift", color: "#EC4899" },
  { id: "refunds", name: "Refunds", type: "income", icon: "bi-arrow-counterclockwise", color: "#14B8A6" },
  { id: "investments", name: "Investments", type: "income", icon: "bi-graph-up-arrow", color: "#8B5CF6" },
  { id: "other-income", name: "Other Income", type: "income", icon: "bi-three-dots", color: "#64748B" }
];

/** Curated icon palette for the category editor */
export const CATEGORY_ICON_CHOICES = [
  "bi-cup-hot",
  "bi-cart",
  "bi-basket",
  "bi-bus-front",
  "bi-car-front",
  "bi-fuel-pump",
  "bi-lightning-charge",
  "bi-droplet",
  "bi-wifi",
  "bi-house-door",
  "bi-tools",
  "bi-heart-pulse",
  "bi-capsule",
  "bi-people",
  "bi-person-heart",
  "bi-mortarboard",
  "bi-book",
  "bi-controller",
  "bi-film",
  "bi-bag",
  "bi-phone",
  "bi-laptop",
  "bi-piggy-bank",
  "bi-cash-coin",
  "bi-shop",
  "bi-gift",
  "bi-arrow-counterclockwise",
  "bi-graph-up-arrow",
  "bi-credit-card-2-front",
  "bi-receipt",
  "bi-briefcase",
  "bi-three-dots"
];

/** Curated color palette for the category editor */
export const CATEGORY_COLOR_CHOICES = [
  "#F43F5E",
  "#FB7185",
  "#F97316",
  "#F59E0B",
  "#84CC16",
  "#10B981",
  "#14B8A6",
  "#06B6D4",
  "#0EA5E9",
  "#3B82F6",
  "#6366F1",
  "#8B5CF6",
  "#A855F7",
  "#EC4899",
  "#EF4444",
  "#64748B"
];

export const CATEGORY_FALLBACK_COLOR = "#64748B";
export const CATEGORY_FALLBACK_ICON = "bi-three-dots";

export const WALLETS = [
  { id: "cash", name: "Cash", icon: "bi-cash-stack" },
  { id: "gcash", name: "GCash", icon: "bi-phone" },
  { id: "maya", name: "Maya", icon: "bi-phone" },
  { id: "bank-transfer", name: "Bank Transfer", icon: "bi-bank" },
  { id: "credit-card", name: "Credit Card", icon: "bi-credit-card" }
];

export const STORAGE_KEYS = {
  HOUSEHOLD_ID: "gastoslog_household_id",
  HOUSEHOLD_NAME: "gastoslog_household_name",
  USER_NAME: "gastoslog_user_name",
  SELECTED_MONTH: "gastoslog_selected_month",
  FILTERS: "gastoslog_filters",
  CATEGORY_CACHE: "gastoslog_categories_cache"
};

/**
 * Firestore collections under households/{householdId}.
 * CASHFLOW intentionally reuses the legacy "expenses" collection so existing
 * history is preserved; every document now carries a `type` field
 * ("expense" | "income").
 */
export const COLLECTIONS = {
  CASHFLOW: "expenses",
  SUMMARIES: "summaries",
  RECURRING: "recurring",
  CATEGORIES: "categories",
  HOUSEHOLDS: "households",
  USERS: "users"
};
