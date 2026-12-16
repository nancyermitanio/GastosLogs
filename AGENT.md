# Project: GastosLog — Household Cashflow Tracker (Zero-Cost Netlify + Firebase)

Act as a senior full-stack web engineer. Build and maintain a complete, mobile-first, installable Progressive Web App (PWA) that tracks **all household cashflow** — money in and money out — on **$0/month free tiers** (Netlify Free + Firebase Spark).

Version 2 replaced the expense-only tracker. The app now records income and expenses in one ledger, summarizes net cashflow, and lets each household manage its own categories from the UI.

## 1. Tech Stack & Constraints (Strict)

- **Frontend:** Plain HTML5, Tailwind CSS 3 (Play CDN), Bootstrap Icons (CDN), Vanilla ES6+ JavaScript (`type="module"`).
- **No build step:** No React, Vue, Vite, Webpack, npm bundlers or Tailwind CLI. Files must run as static files on Netlify.
- **Charts:** Chart.js 4 (CDN) — doughnut, grouped bar and mixed bar/line charts.
- **Backend:** Firebase Modular SDK v11 (gstatic CDN), Firebase Authentication (Google + Email/Password) and Cloud Firestore.
- **Currency & locale:** Philippine Peso (`₱` / `PHP`, `en-PH`, e.g. `₱1,250.00`).
- **PWA:** `manifest.json` + `sw.js` for offline shell caching and installability.
- **Scope guard:** income + expenses only. Wallet-to-wallet transfers are intentionally out of scope (no third transaction type).

## 2. Data Model

All data is household-scoped under `households/{householdId}`.

### 2.1 Cashflow ledger — `expenses/{entryId}`

The collection keeps its v1 name so existing history is preserved; every document is now a ledger entry:

| Field | Type | Notes |
|-------|------|-------|
| `type` | `"expense"` \| `"income"` | Missing `type` means expense (legacy v1 data) |
| `amount` | number | Always positive |
| `category` | string | Category document id (legacy entries may hold a category name) |
| `wallet` | string | `cash`, `gcash`, `maya`, `bank-transfer`, `credit-card` |
| `note` | string | Optional, max 140 chars |
| `date` | `YYYY-MM-DD` | Local date key |
| `monthKey` | `YYYY-MM` | Indexed; derived from `date` |
| `addedByUid`, `addedByName` | string | Author audit trail |
| `createdAt`, `updatedAt` | serverTimestamp | |

### 2.2 Monthly summaries — `summaries/{monthKey}`

One small document per month, written atomically with every ledger mutation.

```js
{
  totalIncome, totalExpense, totalSpent,   // totalSpent mirrors totalExpense (v1 compatibility)
  netCashflow,                             // totalIncome - totalExpense
  byCategory: {},                          // categoryId -> expense total
  byIncomeCategory: {},                    // categoryId -> income total
  byWallet: {},                            // wallet -> expense total
  byWalletIncome: {},                      // wallet -> income total
  txCount, expenseCount, incomeCount
}
```

**Invariants (must hold on every write):**
1. `totalIncome`, `totalExpense`, per-category and per-wallet values are `>= 0` and rounded to 2 decimals.
2. `netCashflow === totalIncome - totalExpense`.
3. `txCount === expenseCount + incomeCount` for v2 summaries.
4. Removing an entry clamps totals at 0 instead of producing negatives (protects stale summaries).
5. All ledger + summary writes happen in one `runTransaction`, reads before writes.
6. Legacy summary documents (no `totalIncome`, `byIncomeCategory`, etc.) are normalized on read; `expenseCount` defaults to `txCount`.

### 2.3 Categories — `categories/{categoryId}`

Household-managed definitions (CRUD from the app):

| Field | Type | Notes |
|-------|------|-------|
| `name` | string | 2–40 chars, unique per type |
| `type` | `"expense"` \| `"income"` | **Immutable** after creation |
| `icon` | string | Bootstrap Icons class from the palette |
| `color` | string | Hex from `CATEGORY_COLOR_CHOICES` |
| `order` | number | Display order within type |
| `system` | boolean | Seeded default |
| `archived` | boolean | Hidden from pickers, still resolvable |
| `createdBy`, `createdAt` | | |

Rules:
- Seed `DEFAULT_CATEGORIES` with a single `writeBatch` only when the collection is empty (first run). One-time cost: 23 writes.
- Category ids are stable slugs derived from the name; renaming never changes the id.
- Deleting is blocked in the UI while the category is referenced; **archiving** is the safe removal path and keeps historical labels/colors.
- Legacy category values stored as names (`"Food & Dining"`, `"Health"`, `"Misc"`) must resolve to the matching category via id/name/alias lookup.

### 2.4 Recurring templates — `recurring/{templateId}`

`{ name, type, amount, category, wallet, note, createdBy, createdAt }`. "Log" creates a ledger entry dated today via `addTransaction`.

### 2.5 Users — `users/{uid}`

`{ householdId, householdName, displayName, role }` — used to restore membership after sign-in.

## 3. Low-Read Architecture (CRITICAL)

Stay far below Spark's 50,000 reads/day, even after years of usage:

1. Enable Firestore persistence (`initializeFirestore` + `persistentLocalCache`).
2. **Never** fetch the whole ledger. Query only `where("monthKey", "==", selectedMonth)`, ordered by `date` desc then `createdAt` desc (composite index in `firestore.indexes.json`).
3. The 6-month trend reads **only 6 summary documents**.
4. Categories: one `getDocs` per session/household, memoized in memory and `localStorage` with a 15-minute TTL; invalidate on CRUD and sign-out.
5. Writes use `runTransaction` so no read-modify-write loops are needed.
6. Do not add real-time listeners or per-transaction reads.

## 4. Category CRUD UX Contract

Reachable from the header tags button and **Account menu → Manage Categories**.

- Drawer with **Expenses / Income** tabs and a live list (icon, color, name, usage count this month).
- Create/Edit modal: name, icon grid, color swatches. Type comes from the active tab and cannot be changed on edit.
- **Archive / Restore** toggle per category.
- **Delete** allowed only when the category is unused in the loaded month; otherwise the app requires archiving.
- **Refresh** button re-reads categories from Firestore (multi-member households).
- Any category change re-renders dashboard, charts, filters and any open transaction/recurring form.
- Archived categories stay resolvable so old entries never render blank.

## 5. Core UI & UX

- **Auth gate:** Google + Email/Password, then create/join household (8-char shareable ID).
- **Month switcher:** `< Prev` | `December 2026` | `Next >`.
- **KPI cards:** Income, Expenses, Net Cashflow (surplus/deficit hint), Savings Rate (`net / income`, `—` when no income).
- **Charts:**
  - Category doughnut with Expense/Income toggle and legend chips (label + amount).
  - Daily cashflow grouped bars (money in vs money out).
  - 6-month trend: income bars, expense bars, net line.
- **Quick add:** FAB on mobile, header button on desktop → bottom sheet (mobile) / centered dialog (desktop):
  - Expense/Income segmented control (re-renders category pills and titles),
  - autofocused numeric amount (`inputmode="decimal"`),
  - category pills filtered by type, wallet pills, date (default today), optional note.
- **Transaction list:** signed amount (green + / rose −), category icon/color, wallet, date, author, note, edit/delete actions; type is visible via an In/Out chip.
- **Filters:** type, category (grouped optgroups), wallet, member. Clear stale filters automatically when switching months.
- **Recurring drawer:** templates show type/category/wallet/amount with one-tap logging.
- **CSV export:** current month + active filters; columns `Date, Type, Category, Wallet, Amount, Note, Added By`.
- **Theme:** dark/light with `localStorage` persistence and theme-aware chart colors.
- **Accessibility:** layers close on Escape/backdrop, focus is restored, `aria-pressed`/`aria-selected` reflect state, all dynamic text is escaped.

## 6. Module Responsibilities

| File | Responsibility |
|------|----------------|
| `js/constants.js` | Transaction types, seed categories, icon/color palettes, wallets, storage keys, collection names |
| `js/firebase-config.js` | Firebase app/auth/Firestore init with offline persistence |
| `js/auth.js` | Auth flows, household create/join, local storage (clears category cache on identity/household change) |
| `js/categories.js` | Firestore category CRUD, first-run seeding, cache, resolution/label helpers |
| `js/db.js` | Ledger CRUD, summary math, monthly queries, summaries, recurring templates |
| `js/charts.js` | Chart.js init/update/theme refresh |
| `js/app.js` | Screens, dashboard rendering, forms, category manager, filters, CSV, toasts |
| `index.html` | Layout, Tailwind component classes, modals/drawers, PWA hooks |
| `firestore.rules` | Member-scoped access, entry type/amount validation, category + summary guardrails |

## 7. Coding Conventions

- ES modules with relative imports and exact Firebase CDN version `11.6.0`.
- Collection names only via `COLLECTIONS`; category labels/colors only via `categories.js` helpers.
- Escape all user-controlled strings before injecting HTML (`escapeHtml`).
- Use `serverTimestamp()` for audit fields; keep `date`/`monthKey` as local strings.
- Keep dashboard data flow: `ensureCategories()` → parallel `getTransactionsForMonth` + `getMonthlySummary` + `getLastSixMonthsSummaries` → render.
- No placeholders, `// TODO` stubs or dead exports. Update `sw.js` cache name when app shell files change.

## 8. Backwards Compatibility (Do Not Break)

1. Keep reading/writing the `expenses` collection; do not rename it without a migration plan.
2. Treat missing `type` as expense and missing summary fields as 0.
3. Keep writing `totalSpent` alongside `totalExpense`.
4. Resolve legacy category names/aliases for display, filters and the category manager.
5. Rules must accept legacy-shaped summary writes (optional-field checks) so a family member on a cached v1 client does not get blocked.

## 9. Verification Checklist

- Add/edit/delete an expense and an income entry; KPI totals, net cashflow, savings rate, charts and summary doc all match.
- Move an entry between months and change its type; both month summaries stay correct and non-negative.
- Create, edit, archive, restore and delete a category; pickers, filters, charts and historical rows update.
- Deleting a used category is refused with an archive suggestion.
- Category seed runs exactly once per household (empty collection only).
- Legacy expense with a name-based category still displays its label and filters correctly.
- CSV export includes type and respects filters.
- Escape/backdrop closes modals; sign-out clears household + category caches.
- Deploy `firestore.rules` before shipping the client.

## 10. Out of Scope / Future

- Wallet-to-wallet transfers and running wallet balances.
- Budgets/goals per category, recurring auto-posting schedules, multi-currency.
- Server-side aggregation jobs; the app must remain a static, no-build client.
