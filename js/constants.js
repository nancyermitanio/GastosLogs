/**
 * Application Constants
 * Customized categories and wallets for the expense tracker
 */

export const CATEGORIES = [
  { id: "food-dining", name: "Food & Dining", icon: "bi-cup-hot" },
  { id: "groceries", name: "Groceries", icon: "bi-cart" },
  { id: "transport", name: "Transport", icon: "bi-bus-front" },
  { id: "utilities", name: "Utilities", icon: "bi-lightning" },
  { id: "entertainment", name: "Entertainment", icon: "bi-controller" },
  { id: "healthcare", name: "Healthcare", icon: "bi-heart-pulse" },
  { id: "shopping", name: "Shopping", icon: "bi-bag" },
  { id: "other", name: "Other", icon: "bi-three-dots" }
];

export const WALLETS = [
  { id: "cash", name: "Cash", icon: "bi-cash-stack" },
  { id: "gcash", name: "GCash", icon: "bi-phone" },
  { id: "bank-transfer", name: "Bank Transfer", icon: "bi-bank" },
  { id: "maya", name: "Maya", icon: "bi-phone" },
  { id: "credit-card", name: "Credit Card", icon: "bi-credit-card" }
];

export const CATEGORY_COLORS = {
  "food-dining": "#FF6B6B",
  "groceries": "#4ECDC4",
  "transport": "#45B7D1",
  "utilities": "#FFBE0B",
  "entertainment": "#FB5607",
  "healthcare": "#8338EC",
  "shopping": "#3A86FF",
  "other": "#6C757D"
};

export const STORAGE_KEYS = {
  HOUSEHOLD_ID: "gastoslog_household_id",
  HOUSEHOLD_NAME: "gastoslog_household_name",
  USER_NAME: "gastoslog_user_name",
  SELECTED_MONTH: "gastoslog_selected_month",
  FILTERS: "gastoslog_filters"
};

export const COLLECTIONS = {
  EXPENSES: "expenses",
  SUMMARIES: "summaries",
  RECURRING: "recurring",
  HOUSEHOLDS: "households",
  USERS: "users"
};