# GastosLog — Household Cashflow Tracker

A mobile-first, installable Progressive Web App (PWA) for tracking **all household cashflow** — money in and money out — plus a full category manager. Built to run 100% on **$0/month free tiers** (Netlify Free + Firebase Spark).

## 🚀 Features

- **Cashflow Ledger** — Log income and expenses in one ledger with a type toggle
- **Monthly Cashflow Dashboard** — Income, Expenses, Net Cashflow and Savings Rate KPIs
- **Cashflow Charts** — Category breakdown (expense/income toggle), daily money-in vs money-out, 6-month income/expense/net trend
- **Category Manager (CRUD)** — Create, rename, recolor, re-icon, archive, restore and delete household categories from the app
- **Multi-user Households** — Create or join households with shareable 8-character IDs
- **Google + Email/Password Auth** — Secure authentication via Firebase
- **Recurring Templates** — One-tap logging for bills *and* steady income
- **Filters & Export** — Filter by type, category, wallet or member; export the current month as CSV
- **Offline-First PWA** — Service worker caches the app shell, installable on mobile
- **Philippine Peso Support** — ₱ formatting with `en-PH` locale
- **Backwards Compatible** — Existing v1 expenses become expense entries automatically

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Plain HTML5, Tailwind CSS 3 (Play CDN, no build step), Vanilla ES6+ JS Modules |
| Charts | Chart.js 4 (CDN) |
| Backend | Firebase Auth + Cloud Firestore (Modular SDK v11 via CDN) |
| Hosting | Netlify (static files) |
| Icons | Bootstrap Icons (CDN) |
| PWA | manifest.json + sw.js |

## 📁 Project Structure

```
gastoslog/
├── index.html           # App shell: dashboard, modals, category manager
├── manifest.json        # PWA manifest
├── sw.js                # Service worker
├── firestore.rules      # Firestore security rules
├── firestore.indexes.json
├── css/
│   └── style.css        # Safe areas, scrollbars, print
└── js/
    ├── app.js           # UI, events, filters, category manager, CSV
    ├── auth.js          # Authentication & household management
    ├── db.js            # Cashflow ledger + atomic summary updates
    ├── categories.js    # Category CRUD, seeding, cache, resolution
    ├── charts.js        # Chart.js views
    ├── firebase-config.js
    └── constants.js     # Types, seed categories, wallets, keys
```

## 🔧 Setup Instructions

### 1. Firebase Project Setup

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Create a new project (or use existing)
3. **Enable Authentication:**
   - Authentication → Sign-in method
   - Enable **Email/Password** and **Google**
4. **Create Firestore Database:**
   - Firestore Database → Create database
   - Start in **production mode** (rules will be deployed)
   - Choose a region close to you
5. **Get Web App Config:**
   - Project Settings → General → Your apps → Web app (`</>`)
   - Copy the `firebaseConfig` object
6. **Update `js/firebase-config.js`** with your config values.

### 2. Deploy Firestore Rules & Indexes

```bash
npm install -g firebase-tools
firebase login
firebase init firestore   # Select the project, keep firestore.rules

firebase deploy --only firestore:rules,firestore:indexes
```

### 3. Netlify Deployment

1. Push this folder to a Git repository
2. Netlify → Add new site → Import from Git
3. Build command: *leave empty*; Publish directory: `.` (root)
4. Deploy

### 4. Configure Firebase Authorized Domains

Firebase Console → Authentication → Settings → Authorized domains:
add your Netlify URL and `localhost` for development.

### 5. Local Development

```bash
python -m http.server 8000
# or
npx http-server .
```

Then open `http://localhost:8000`.

## 📊 Firestore Data Model (Low-Read Optimized)

```
households/{householdId}/
├── expenses/{entryId}                # cashflow ledger (legacy collection name)
│   ├── type: "expense" | "income"    # missing type ⇒ expense (v1 data)
│   ├── amount: number                # always positive
│   ├── category: string              # category document id
│   ├── wallet: string                # cash | gcash | maya | bank-transfer | credit-card
│   ├── note: string
│   ├── date: "YYYY-MM-DD"
│   ├── monthKey: "YYYY-MM"           # indexed
│   ├── addedByUid: string
│   ├── addedByName: string
│   ├── createdAt / updatedAt: serverTimestamp
├── summaries/{monthKey}
│   ├── totalIncome: number
│   ├── totalExpense: number
│   ├── totalSpent: number            # mirror of totalExpense for v1 compatibility
│   ├── netCashflow: number           # income − expense
│   ├── byCategory: map<categoryId, expense total>
│   ├── byIncomeCategory: map<categoryId, income total>
│   ├── byWallet: map<wallet, expense total>
│   ├── byWalletIncome: map<wallet, income total>
│   ├── txCount / expenseCount / incomeCount: number
├── categories/{categoryId}
│   ├── name: string
│   ├── type: "expense" | "income"    # immutable
│   ├── icon: string                  # Bootstrap Icons class
│   ├── color: string                 # hex from the app palette
│   ├── order: number
│   ├── system: boolean               # seeded default
│   ├── archived: boolean
│   ├── createdBy: string
│   └── createdAt: serverTimestamp
└── recurring/{templateId}
    ├── name, type, amount, category, wallet, note
    └── createdBy, createdAt

users/{uid}
    ├── householdId, householdName, displayName, role
```

**Read optimization**

- Only query the ledger by `monthKey` (one month at a time, indexed)
- The 6-month trend reads only 6 `summaries` docs
- Categories are seeded once, cached in memory + `localStorage` (15-minute TTL)
- Firestore offline persistence enabled (IndexedDB)
- Every add/edit/delete updates the summary atomically in a `runTransaction`

## 🗂 Category Management

Open the Category Manager from the **tags icon** in the header or **Account menu → Manage Categories**.

- Two tabs: **Expenses** and **Income**
- Create a category with a name, icon and color
- Edit name, icon or color (category type is immutable so the ledger stays consistent)
- **Archive** a category to hide it from pickers while keeping its label/color on past transactions
- **Delete** is only allowed when the category is unused in the current month; used categories must be archived
- **Refresh** reloads category documents from Firestore (useful when another household member edits them)

Default categories are seeded on first run and can be edited or archived like any other category.

## 💰 Cost Control (Firebase Spark Plan Limits)

| Resource | Spark Limit | GastosLog Usage |
|----------|-------------|-----------------|
| Firestore Reads | 50,000/day | ~50–100/day (monthly ledger + 6 summaries + cached categories) |
| Firestore Writes | 20,000/day | ~10–50/day (entry + summary update) |
| Auth | 10,000/month | Minimal |
| Hosting | Netlify Free | 100GB bandwidth/month |

## 🎨 Customization

**Categories** are managed in-app through the Category Manager. Changes are stored per household and apply immediately to the dashboard, charts and pickers.

**Wallets** are fixed in `js/constants.js`:

```javascript
export const WALLETS = [
  { id: "cash", name: "Cash", icon: "bi-cash-stack" },
  // ...
];
```

**Brand colors** live in the Tailwind config inside `index.html`; chart colors live in `js/charts.js`.

## 🔄 Upgrading from v1 (expenses only)

No migration step is required:

1. The v1 `expenses` collection is reused as the cashflow ledger.
2. Documents without a `type` field are read as **expenses**.
3. Legacy summaries (`totalSpent`, `byCategory`, `byWallet`) are normalized on read.
4. The first dashboard load seeds the default category set (one batched write).
5. Old category values stored as names (e.g. `"Food & Dining"`) still resolve to the matching category.

Deploy the updated `firestore.rules` first so the new `categories` subcollection and income entries are allowed.

## 📱 PWA Installation

- **Android:** Chrome → Menu → "Install app" / "Add to Home screen"
- **iOS:** Safari → Share → "Add to Home Screen"
- **Desktop:** Chrome/Edge → Address bar install icon

## 🔒 Security

- Firestore rules restrict access to authenticated household members only
- Members can only modify their own entries (owners can modify any)
- Category writes are limited to household members
- All writes are validated server-side (positive amounts, valid types, summary guardrails)
- Household IDs are 8-char alphanumeric (unguessable)

## 📝 License

MIT License — feel free to use and modify for personal/household use.

---

**Built with ❤️ for household cashflow**
