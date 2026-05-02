# Pipeline MVP

Frontend-only static build of Pipeline web app.

## Quick Start

```bash
npm install
npm run dev:web
```

This build supports both in-browser mock mode and Firebase-backed mode. For Firebase-first usage, keep `VITE_USE_MOCK_API=false`.

## Firebase Setup (A Square GoKarting)

The frontend now includes Firebase initialization for your project:

- Project name: `A Square GoKarting`
- Project ID: `a-square-6720c`
- Project number / sender ID: `1042048485512`
- Firestore database ID: `pipeline`

To complete the connection, fill these in `.env.production` (and `.env.example` if you want the same defaults in templates):

- `VITE_FIREBASE_API_KEY` (from Firebase console web app config)
- `VITE_FIREBASE_APP_ID` (from Firebase console web app config)
- `VITE_USE_FIRESTORE_LEADS=true` (enables Firestore as leads data source)
- `VITE_USE_FIRESTORE_USERS=true` (enables Firestore as user/role data source)
- `VITE_USE_FIRESTORE_TASKS=true` (enables Firestore for workspace boards + tasks)
- `VITE_USE_FIRESTORE_CONTACTS=true` (enables Firestore for workspace contacts)
- `VITE_USE_FIRESTORE_TODOS=true` (enables Firestore for task todos)

The remaining Firebase values are already prefilled for this project.

In local dev (`npm run dev:web`), open browser console:

- Success log: `Firestore ready for project "a-square-6720c" (database "pipeline")`
- Missing config log: a warning listing missing env variables

Note: Vite `dev` reads `.env` / `.env.local` (not `.env.production`). This project also includes built-in Firebase defaults for `a-square-6720c`.

## Excel Tab Lead Import

In the Leads module (`/leads/pool` as Owner/Admin), use **Import Workbook** to distribute leads to telecallers directly from Excel tabs.

- One tab per telecaller.
- Tab name must match telecaller `name`, `email`, or `id`.
- Required columns: `customerName`, `customerPhone`.
- Optional columns: `customerEmail`, `source`, `assignedTo`.
- If `assignedTo` is not present, assignee is derived from tab name.
- Tabs named `unassigned`, `pool`, `leadpool`, `general`, or `all` import leads without assignment.

## Role-Based User Creation (Firebase)

Admin user management now uses Firestore when `VITE_USE_FIRESTORE_USERS=true`.

- Open `/admin/users`.
- Create users with role selection including `Admin`, `Developer`, and `Backend`.
- Users are written to Firestore collection `users` with an explicit `username` field.
- Login and password reset are also validated against Firestore `users` records (not the mock `/auth/login` path).
- Login accepts document ID, `username`, `userName`, or `email` from Firestore.
- Each Firestore user document should provide `name`, `username`, `email`, `role`, `password`, and `isActive`.
- The first admin/owner account must exist in Firestore before you can sign in to the app.

If you still see `Missing or insufficient permissions`, update Firestore Rules for database `pipeline` to allow your app access pattern. This frontend directly reads/writes Firestore collections from the browser.

Workspace boards/tasks, workspace contacts, and task todos also read/write directly to Firestore when their corresponding `VITE_USE_FIRESTORE_*` flags are `true`.

Optionally, the app can fetch recent login metrics from an external website API if you provide specific environment variables. Put them in `.env.production` (see `.env.example`). The relevant variables are:

- `VITE_WEBSITE_API_URL` – the base URL of the external website API
- `VITE_WEBSITE_API_KEY` – the API key for authenticating requests
- `VITE_WEBSITE_API_PASSWORD` – password used by the website API (`Asquare@012026` or URL-encoded `Asquare%40012026` both work)
- `VITE_WEBSITE_API_BRANCH_ID` – branch identifier sent with requests
- `VITE_WEBSITE_RECENT_LOGINS_TRANSAC` – name of the "recent logins" transaction (defaults to `get_recent_logins_count` if unset)
- `VITE_WEBSITE_INTERAKT_TRANSAC` – (optional) transaction name for Interakt calls

When `VITE_USE_MOCK_API=false`, endpoints without Firestore adapters still require a reachable API at `VITE_API_BASE_URL`.

For Superfone webhook-backed data in Leads module, configure:

- `VITE_SUPERFONE_WEBHOOK_URL` – defaults to `${BASE_URL}superfone-webhook.php`
- `VITE_SUPERFONE_WEBHOOK_TOKEN` – token expected by `superfone-webhook.php`
- `VITE_SUPERFONE_WEBHOOK_MODE` – defaults to `events`
- `VITE_SUPERFONE_WEBHOOK_LIMIT` – defaults to `200` (max `500`)

Leads routes:

- `Leads > Recent Logins` (`/leads/recent-logins`) keeps existing recent-login flow.
- `Leads > Superfone` (`/leads/superfone`) is Owner/Admin-only and polls every 10 seconds.

`/leads/superfone` uses webhook `GET mode=events` and supports server-side filters (`event`, `callType`, `disposition`, `phone`, `from`, `to`, `limit`) plus JSON inspection for `meta`, `normalized`, and `raw`.

For one-time Firestore recovery from webhook JSONL logs, deploy and run `superfone-backfill.php?token=YOUR_BACKFILL_TOKEN&limit=500`.
Set `SUPERFONE_BACKFILL_TOKEN` and `GOOGLE_SERVICE_ACCOUNT_JSON_PATH` in `superfone-config.php` before running it.

For recent logins, you can override the configured branch at runtime by adding `branchId` in URL query params:

- `/leads/recent-logins?branchId=1`

## Deploy

- Build frontend: `npm run build:web`
- Upload `dist/*` to your Hostinger domain/subdomain document root.

## Windows, Android, and iOS Builds

This repo now supports:

- Windows desktop packaging with Electron
- Android packaging with Capacitor
- iOS packaging with Capacitor

The existing hosted web deploy remains unchanged and still builds under `/pipeline/`.

### Native build prerequisites

- Node.js 20+
- `npm install`
- For Android: Android Studio + SDK, then `npm run native:add:android`
- For iOS: macOS + Xcode + CocoaPods, then `npm run native:add:ios` on the Mac

Important:

- Native builds use a hash router and relative asset paths automatically.
- Hosted web output stays in `dist/`; native shell output is written to `dist-native/`.
- Native builds cannot use the hosted `/pipeline/api/v1` or local PHP fallback URLs.
- If `VITE_USE_MOCK_API=false`, set an absolute `VITE_API_BASE_URL`.
- For Superfone in native builds, set an absolute `VITE_SUPERFONE_WEBHOOK_URL`.

### Commands

```bash
# hosted web build
npm run build:web

# native web bundle used by Android/iOS/Windows shells
npm run build:native

# sync native web assets into Capacitor platforms
npm run native:sync
npm run native:sync:android
npm run native:sync:ios

# open native projects in their IDEs
npm run native:open:android
npm run native:open:ios

# Windows desktop development and packaging
npm run dev:windows
npm run build:windows
```

### Platform notes

- `npm run build:windows` creates a packaged Windows app folder with `Pipeline.exe` in `release/windows/`.
- Android APK/AAB generation is done from the Android Studio project after `npm run native:sync:android`.
- iOS `.ipa` generation is done from the Xcode project after `npm run native:sync:ios`.
- You cannot produce the final iOS build on Windows. The iOS steps must be completed on macOS.
