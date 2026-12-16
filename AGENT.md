# Project: Household Daily Expense Tracker (Zero-Cost Netlify + Firebase Stack)

Act as a senior full-stack web engineer. Build a complete, mobile-first, installable Progressive Web App (PWA) for tracking daily household expenses designed to run 100% on **$0/month free tiers** (Netlify Free + Firebase Spark).

## 1. Tech Stack & Constraints (Strict)
- **Frontend:** Plain HTML5, Tailwind CSS 3 (via Play CDN), Bootstrap Icons (via CDN), and Vanilla ES6+ JavaScript (`type="module"`).
- **No Build Step:** Do NOT use React, Vue, Vite, Webpack, npm bundlers, or Tailwind CLI. All files must run directly as static files on Netlify.
- **Charts:** Chart.js (via CDN) for category breakdown and daily spending charts.
- **Backend:** Firebase Modular SDK v11 (loaded via gstatic CDN) using **Firebase Authentication** (Google Sign-In + Email/Password) and **Cloud Firestore**.
- **Currency & Locale:** Philippine Peso (`₱` / `PHP`, formatted with `en-PH` locale, e.g., `₱1,250.00`).
- **PWA Support:** Include `manifest.json` and a basic `sw.js` service worker for offline shell caching and "Add to Home Screen" mobile installation.

## 2. Low-Read Firestore Architecture (CRITICAL)
Design the database and queries to stay well below Firebase Spark's 50,000 reads/day limit even after years of usage:
1. **Collection Structure:**
   - `households/{householdId}/expenses/{expenseId}`:
     - `amount` (number)
     - `category` (string: `"Food & Dining"`, `"Groceries"`, `"Utilities"`, `"Transport & Fuel"`, `"Kids & Family"`, `"Maintenance"`, `"Health"`, `"Misc"`)
     - `wallet` (string: `"Cash"`, `"GCash"`, `"Maya"`, `"Bank / Debit"`, `"Credit Card"`)
     - `note` (string, optional)
     - `date` (string, `YYYY-MM-DD` for fast range/prefix filtering)
     - `monthKey` (string, `YYYY-MM`, indexed)
     - `addedByUid` (string)
     - `addedByName` (string)
     - `createdAt` (serverTimestamp)
   - `households/{householdId}/summaries/{monthKey}` (e.g., `2026-12`):
     - `totalSpent` (number)
     - `byCategory` (map of category -> total)
     - `byWallet` (map of wallet -> total)
     - `txCount` (number)
   - `households/{householdId}/recurring/{templateId}`:
     - Saved fixed bills (e.g., Internet, Electric, Water) for 1-tap logging.
2. **Read Optimization Rules:**
   - Enable Firestore local IndexedDB persistence (`initializeFirestore` with `persistentLocalCache`).
   - **Never** fetch the entire `expenses` collection. Only query expenses matching the currently selected `monthKey` (`where('monthKey', '==', selectedMonth)`), ordered by `date` desc.
   - Use Firestore `runTransaction` or `writeBatch` + `increment()` when adding, editing, or deleting an expense so `summaries/{monthKey}` updates atomically in the same operation.
   - For the 6-month trend chart, read ONLY the 6 summary docs from `summaries/` (6 reads total instead of thousands).

## 3. Core UI & User Experience (Mobile-First)
- **Auth Gate:** Clean login screen supporting Google Sign-In and Email/Password. Include a first-time setup modal to either **Create a Household** (generates a shareable Household ID) or **Join an Existing Household** by pasting its ID.
- **Sub-5-Second Quick Add:**
  - Sticky bottom-right `+` Floating Action Button (FAB) on mobile + top bar button on desktop.
  - Opens a clean Tailwind modal (mobile bottom sheet, desktop centered dialog) with:
    - Large autofocused numeric amount input (`inputmode="decimal"`, `step="0.01"`).
    - Tap-friendly category pill selector (with icons).
    - Wallet pill selector (`Cash`, `GCash`, `Maya`, `Bank`, `Card`).
    - Date input defaulting to today (`YYYY-MM-DD`).
    - Optional short note input.
- **Dashboard View:**
  - Month switcher (`< Prev` | `December 2026` | `Next >`).
  - Summary KPI cards: **Total Spent**, **Daily Average**, **Top Category**, and **Transaction Count**.
  - Interactive **Category Donut Chart** and **Daily Spending Bar Chart** (Chart.js).
  - Filterable Transaction List (filter by Category, Wallet, or Added By) with Edit and Delete actions.
- **Recurring Bills Drawer:** 1-tap "Log Bill" buttons for saved monthly bills.
- **Data Export:** "Export CSV" button that downloads the currently viewed month's transactions as a clean `.csv` file (client-side, zero backend cost).

## 4. Deliverables to Generate
Create a clean, modular folder structure and write complete, working code (no placeholders or `// TODO` stubs):
1. `index.html` (responsive layout, modals, CDN imports)
2. `css/style.css` (minimal helpers: safe areas, scrollbars, print; dark/light theming handled by Tailwind's `dark:` variants)
3. `js/firebase-config.js` (placeholder config object + Firestore initialization with offline persistence)
4. `js/auth.js` (authentication state, household creation/joining stored in `localStorage` + `users/{uid}`)
5. `js/db.js` (CRUD operations with atomic `summaries/{monthKey}` updates, recurring templates)
6. `js/charts.js` (Chart.js initialization and dynamic updates)
7. `js/app.js` (UI rendering, event listeners, filters, CSV export)
8. `manifest.json` & `sw.js` (PWA setup)
9. `firestore.rules` (strict security rules restricting access to authenticated members of `householdId`)
10. `README.md` (step-by-step setup guide for Firebase Console + Netlify deployment)

Start by creating the directory structure and building the files step-by-step, ensuring all ES module imports match exact file paths and exported function names.