# GastosLog - Household Daily Expense Tracker

A mobile-first, installable Progressive Web App (PWA) for tracking daily household expenses. Built to run 100% on **$0/month free tiers** (Netlify Free + Firebase Spark).

## 🚀 Features

- **Quick Add Expense** - Sub-5-second logging with large numeric input, category/wallet pills
- **Monthly Dashboard** - KPI cards, category donut chart, daily spending bar chart, 6-month trend
- **Multi-user Households** - Create or join households with shareable 8-character IDs
- **Google + Email/Password Auth** - Secure authentication via Firebase
- **Recurring Bills** - Save templates for 1-tap monthly bill logging
- **Filters & Export** - Filter by category/wallet/member, export CSV
- **Offline-First PWA** - Service worker caches app shell, installable on mobile
- **Philippine Peso Support** - ₱ formatting with `en-PH` locale

## 🛠 Tech Stack

| Layer | Technology |
|-------|------------|
| Frontend | Plain HTML5, Tailwind CSS 3 (Play CDN, no build step), Vanilla ES6+ JS Modules |
| Charts | Chart.js (CDN) |
| Backend | Firebase Auth + Cloud Firestore (Modular SDK v11 via CDN) |
| Hosting | Netlify (static files) |
| Icons | Bootstrap Icons (CDN) |
| PWA | manifest.json + sw.js |

## 📁 Project Structure

```
gastoslog/
├── index.html           # Main HTML entry point
├── manifest.json        # PWA manifest
├── sw.js                # Service worker
├── firestore.rules      # Firestore security rules
├── css/
│   └── style.css        # Minimal helpers (safe areas, scrollbars, print)
└── js/
    ├── app.js           # Main app logic (UI, events, charts integration)
    ├── auth.js          # Authentication & household management
    ├── db.js            # Firestore CRUD + atomic summary updates
    ├── charts.js        # Chart.js initialization & updates
    ├── firebase-config.js # Firebase config + initialization
    └── constants.js     # Categories, wallets, colors, keys
```

## 🔧 Setup Instructions

### 1. Firebase Project Setup

1. Go to [Firebase Console](https://console.firebase.google.com/)
2. Create a new project (or use existing)
3. **Enable Authentication:**
   - Go to Authentication → Sign-in method
   - Enable **Email/Password**
   - Enable **Google** (add authorized domain later)
4. **Create Firestore Database:**
   - Go to Firestore Database → Create database
   - Start in **production mode** (rules will be deployed)
   - Choose a region close to you
5. **Get Web App Config:**
   - Project Settings → General → Your apps → Web app (</>)
   - Register app, copy the `firebaseConfig` object
6. **Update `js/firebase-config.js`:**
   ```javascript
   export const firebaseConfig = {
     apiKey: "YOUR_API_KEY",
     authDomain: "YOUR_PROJECT_ID.firebaseapp.com",
     projectId: "YOUR_PROJECT_ID",
     storageBucket: "YOUR_PROJECT_ID.appspot.com",
     messagingSenderId: "YOUR_MESSAGING_SENDER_ID",
     appId: "YOUR_APP_ID"
   };
   ```

### 2. Deploy Firestore Rules

```bash
# Install Firebase CLI if needed
npm install -g firebase-tools

# Login and initialize
firebase login
firebase init firestore  # Select existing project, use firestore.rules

# Deploy rules
firebase deploy --only firestore:rules
```

### 3. Netlify Deployment

1. Push this folder to a Git repository (GitHub, GitLab, Bitbucket)
2. Go to [Netlify](https://app.netlify.com/) → Add new site → Import from Git
3. Connect your repository
4. Build settings (auto-detected for static site):
   - Build command: *leave empty*
   - Publish directory: `.` (root)
5. **Environment Variables** (optional, for build-time config):
   - None required - config is in `js/firebase-config.js`
6. Deploy!

### 4. Configure Firebase Authorized Domains

After Netlify deployment gives you a URL (e.g., `https://gastoslog.netlify.app`):
1. Firebase Console → Authentication → Settings → Authorized domains
2. Add your Netlify domain
3. Also add `localhost` for local testing

### 5. Local Development

Serve with any static server:

```bash
# Using Python
python -m http.server 8000

# Using Node (http-server)
npx http-server .

# Using PHP
php -S localhost:8000
```

Then open `http://localhost:8000`

## 📊 Firestore Data Model (Low-Read Optimized)

```
households/{householdId}/
├── expenses/{expenseId}
│   ├── amount: number
│   ├── category: string
│   ├── wallet: string
│   ├── note: string
│   ├── date: "YYYY-MM-DD"
│   ├── monthKey: "YYYY-MM" (indexed)
│   ├── addedByUid: string
│   ├── addedByName: string
│   └── createdAt: serverTimestamp
├── summaries/{monthKey}
│   ├── totalSpent: number
│   ├── byCategory: map<category, total>
│   ├── byWallet: map<wallet, total>
│   └── txCount: number
└── recurring/{templateId}
    ├── name: string
    ├── amount: number
    ├── category: string
    ├── wallet: string
    ├── note: string
    └── createdBy: string
users/{uid}
    ├── householdId: string
    ├── householdName: string
    ├── displayName: string
    └── role: "owner" | "member"
```

**Read Optimization:**
- Only query `expenses` by `monthKey` (single month at a time)
- 6-month trend reads only 6 `summaries` docs (not thousands of expenses)
- Firestore offline persistence enabled (IndexedDB)
- Atomic updates via `runTransaction` + `increment()`

## 💰 Cost Control (Firebase Spark Plan Limits)

| Resource | Spark Limit | GastosLog Usage |
|----------|-------------|-----------------|
| Firestore Reads | 50,000/day | ~50-100/day (1 read/month for summaries + expenses) |
| Firestore Writes | 20,000/day | ~10-50/day (1 write per expense + summary update) |
| Auth | 10,000/month | Minimal |
| Hosting | Netlify Free | 100GB bandwidth/month |

## 🎨 Customization

### Categories & Wallets
Edit `js/constants.js`:
```javascript
export const CATEGORIES = [
  { id: "food-dining", name: "Food & Dining", icon: "bi-cup-hot" },
  // ... add/remove categories
];

export const WALLETS = [
  { id: "cash", name: "Cash", icon: "bi-cash-stack" },
  // ... add/remove wallets
];
```

### Colors
Update `CATEGORY_COLORS` in `js/constants.js` and the `brand` palette in the Tailwind config inside `index.html`.

## 📱 PWA Installation

- **Android:** Chrome → Menu → "Install app" / "Add to Home screen"
- **iOS:** Safari → Share → "Add to Home Screen"
- **Desktop:** Chrome/Edge → Address bar install icon

## 🔒 Security

- Firestore rules restrict access to authenticated household members only
- Users can only modify their own expenses (owners can modify any)
- Household IDs are 8-char alphanumeric (unguessable)
- All writes validated server-side via rules

## 📝 License

MIT License - Feel free to use and modify for personal/household use.

## 🤝 Contributing

This is a personal project, but suggestions welcome via issues!

---

**Built with ❤️ for household budgeting**