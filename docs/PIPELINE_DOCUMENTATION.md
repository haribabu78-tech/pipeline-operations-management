# Pipeline Documentation and Future Implementation Plan

## 1. Overview
Pipeline is a role-based operations platform built as a Vite + React + TypeScript frontend with Tailwind CSS. It supports:
- Hosted web deployment under `/pipeline/`.
- Native packaging for Windows (Electron) and mobile (Capacitor).
- Three data modes: mock API, backend API, and Firestore-backed adapters.
- Superfone webhook/pull integration for call events and lead conversion workflows.

Core business domains:
- Leads and recent logins.
- Shift operations.
- Billing and helicopter payments.
- Activities catalog.
- Track operations.
- Workspaces, tasks, todos, contacts, files.
- Role dashboards and admin controls.

## 2. Tech Stack
- Runtime: `React 19`, `React Router 7`, `TypeScript 5`.
- Build: `Vite 6`, custom chunk splitting in `vite.config.ts`.
- Styling: `TailwindCSS`.
- Data: Firestore (direct browser access) plus optional API backend.
- Native:
- Windows desktop with Electron.
- Android/iOS with Capacitor.
- Build helpers:
- `scripts/postbuild-copy.mjs` for deployment artifacts.
- `scripts/package-windows.mjs` for Windows packaging.

## 3. Repository Structure
- `src/`: app source code.
- `src/app/`: runtime mode, router, and providers.
- `src/pages/`: dashboards and module pages.
- `src/api/`: typed API layer and Firestore adapters.
- `src/features/`: auth, navigation, preferences, theme, dashboard config.
- `scripts/`: build/deploy/packaging scripts.
- `deploy/`: deployment files (including `.htaccess`).
- `superfone-webhook.php`: PHP webhook integration endpoint.
- `dist/`: hosted production output.
- `dist-native/`: native web bundle output.
- `docs/`: project and design docs.

## 4. Application Runtime Model
### 4.1 Entry and Providers
- Entry: `src/main.tsx`.
- Providers:
- `ThemeProvider`
- `AuthProvider`
- Auth session is stored in localStorage key: `pipeline-auth`.

### 4.2 Router and Base Path
- Runtime config lives in `src/app/runtime.ts`.
- Router mode:
- Browser router for web (default).
- Hash router for native builds (`VITE_ROUTER_MODE=hash`).
- Basename derives from `import.meta.env.BASE_URL`.
- Hosted web base path is `/pipeline/`.

### 4.3 Route Coverage
Major route groups:
- `/dashboard/:role`
- `/leads/*`
- `/shifts/*`
- `/billing/*`
- `/activities/*`
- `/track/*`
- `/workspaces/*`
- `/tasks/*`
- `/files/*`
- `/reports/*`
- `/admin/*`
- `/settings/*`

Legacy redirects are maintained for backward compatibility, including:
- `/recent-logins` -> `/leads/recent-logins`
- `/telecallers` -> `/admin/telecallers`
- `/call-history` -> `/reports/call-history`
- `/insights` -> `/reports/insights`
- `/helicopter-bookings` -> `/billing/helicopter`

## 5. Roles and Access
Supported roles:
- Owner
- Admin
- Telecaller
- Cashier
- TrackMarshall
- Editor
- Developer
- Backend
- ThirdParty

Role capabilities are controlled by:
- `src/features/navigation/module-manifest.ts`
- `src/features/dashboard/role-config.ts`

Default role landing paths are mapped in `rolePathMap`. User preferences can override landing tab via localStorage key `pipeline-preferences:<userId>`.

## 6. Data and API Architecture
### 6.1 Data Modes
Pipeline supports layered fallback behavior:
1. Firestore adapters for specific modules when enabled.
2. API backend via `VITE_API_BASE_URL`.
3. Mock API mode (`VITE_USE_MOCK_API=true` by default unless set to `false`).

### 6.2 API Layer
- Main client: `src/api/client.ts`.
- It contains:
- Mock state simulation.
- REST request wrapper with typed errors (`ApiError`).
- Recent logins integration logic.
- Superfone event fetch logic.

### 6.3 Firestore Adapters
Enabled by environment flags:
- `VITE_USE_FIRESTORE_USERS`
- `VITE_USE_FIRESTORE_LEADS`
- `VITE_USE_FIRESTORE_TASKS`
- `VITE_USE_FIRESTORE_CONTACTS`
- `VITE_USE_FIRESTORE_TODOS`
- `VITE_USE_FIRESTORE_SHIFTS`
- `VITE_USE_FIRESTORE_ACTIVITIES`
- `VITE_USE_FIRESTORE_SUPERFONE`
- `VITE_USE_FIRESTORE_ACTIVITY_CATALOG`
- `VITE_USE_FIRESTORE_BILLING`
- `VITE_USE_FIRESTORE_FILES`

Important behavior:
- User auth in Firestore mode is pseudo-auth (password fields in user docs).
- Seed users are auto-created if `users` is empty.
- Tasks module supports real-time messaging, typing, read receipts, and notifications through Firestore subcollections.
- Current Firestore-first operational collections now include:
- `superfoneEvents`
- `activityCatalog`
- `billingTransactions`
- `files`
- `userProfiles`
- `userSensitiveProfiles`
- `trackMarshallShifts`

### 6.4 Firestore Rules Status
Current `firestore.rules` is permissive for known collections (`allow read, write: if true;`), with default deny for unknown paths.
This is suitable for early/internal use but not production-grade security.

## 7. Integrations
### 7.1 Website API (Recent Logins)
Configured through:
- `VITE_WEBSITE_API_URL`
- `VITE_WEBSITE_API_KEY`
- `VITE_WEBSITE_API_PASSWORD`
- `VITE_WEBSITE_API_BRANCH_ID`
- `VITE_WEBSITE_RECENT_LOGINS_TRANSAC`
- `VITE_WEBSITE_INTERAKT_TRANSAC` (optional)
- `VITE_WEBSITE_ALL_BRANCH_IDS` (optional)

Branch IDs in current UI/logic:
- `0` = Visakhapatnam (Vizag)
- `1` = Kakinada
- `2` = Rajahmundry

### 7.2 Superfone
Frontend variables:
- `VITE_SUPERFONE_WEBHOOK_URL`
- `VITE_SUPERFONE_WEBHOOK_TOKEN`
- `VITE_SUPERFONE_WEBHOOK_MODE` (default `events`)
- `VITE_SUPERFONE_WEBHOOK_LIMIT` (default `200`, max `500`)

Backend files:
- `superfone-webhook.php`
- `superfone-backfill.php`

`superfone-webhook.php` supports:
- POST inbound webhook ingestion.
- GET read modes:
- `mode=recent_logins`
- `mode=events`
- `mode=interakt_status`
- POST manual interakt mode:
- `mode=interakt_manual`

Token handling supports query token and Bearer token patterns. Payloads are normalized for frontend consumption with backward-compatible keys.
Historical JSONL logs under `dist/superfone-data/` are now audit/debug backup data, while UI/report reads should come from Firestore `superfoneEvents`.
If Firestore sync was unavailable during ingestion, `superfone-backfill.php` can replay `events-*.jsonl` logs into `superfoneEvents` in batches using `cursor` + `limit`.

### 7.3 Google Drive File Library
- Upload proxy:
- `google-drive-proxy.php`
- Shared helper:
- `google-cloud.php`
- Required server config keys:
- `GOOGLE_SERVICE_ACCOUNT_JSON_PATH`
- `GOOGLE_DRIVE_SHARED_FOLDER_ID`
- Files uploaded from `FilesModule` are stored in Drive, published as `anyone with link: reader`, and mirrored into Firestore `files`.
- Current auth caveat: the proxy only requires a current app session token header and is not yet a hardened backend auth boundary.

### 7.4 Reports Source Of Truth
- Operations / Call History / Insights:
- Firestore `superfoneEvents`
- Revenue:
- Asquare paid bookings + Firestore `billingTransactions`
- Shifts:
- Firestore `shifts` + Firestore `trackMarshallShifts`
- Files:
- Firestore `files` + Drive viewer links
- Settings profile:
- Firestore `userProfiles` and `userSensitiveProfiles`

## 8. Build and Deployment
### 8.1 Hosted Web Build
Command:
- `npm run build`

Output:
- `dist/` with Vite assets.
- Post-build copied files:
- `.htaccess`
- `superfone-webhook.php`
- `google-cloud.php`
- `google-drive-proxy.php`
- `superfone-config.example.php`
- optional `superfone-config.php` (if present)
- optional `interakt-helicopter.jpg`

### 8.2 SPA Rewrite
`deploy/.htaccess` keeps `RewriteBase /pipeline/` and rewrites unknown routes to `/pipeline/index.html`.

### 8.3 Native Build
- Native bundle: `npm run build:native` -> `dist-native/`.
- Capacitor sync:
- `npm run native:sync:android`
- `npm run native:sync:ios`
- Windows:
- `npm run build:windows` packages app in `release/windows/`.

Native builds require absolute API/Superfone URLs when not using mock mode.

## 9. Environment Variables
High-impact variables:
- `VITE_USE_MOCK_API`
- `VITE_API_BASE_URL`
- `VITE_APP_BUILD_TARGET`
- `VITE_ROUTER_MODE`
- `VITE_SUPERFONE_WEBHOOK_URL`
- `VITE_SUPERFONE_WEBHOOK_TOKEN`
- `VITE_USE_FIRESTORE_*` flags
- `VITE_FIREBASE_*` settings

Security note:
- Do not commit production secrets.
- Keep `superfone-config.php` only on server.

## 9.1 One-Time Migration Scripts
- `npm run migrate:activities`
- `npm run migrate:activity-catalog`
- `npm run migrate:superfone`

These scripts use the frontend Firebase project/database env values and are intended for one-time or repeatable upsert migrations into Firestore.

## 10. Current Strengths
- Clear module and route separation.
- Flexible data strategy for staged migration (mock -> API -> Firestore).
- Good backward compatibility in route aliases and webhook key handling.
- Multi-platform packaging path already established.
- Real-time collaboration foundations in tasks.

## 11. Current Gaps and Risks
1. Firestore security rules are open and rely on frontend logic.
2. Authentication in Firestore mode stores plaintext-style passwords in user docs.
3. No formal automated test suite (unit/integration/e2e) in scripts.
4. Superfone PHP endpoints are large and operationally critical with minimal typed contract validation.
5. Limited centralized observability and audit pipeline across frontend + PHP + Firestore writes.
6. Limited API contract versioning/documentation for cross-team backend integrations.

## 12. Future Implementation Roadmap
### Phase 1: Security Hardening (Highest Priority)
1. Replace Firestore pseudo-auth with Firebase Authentication or backend-issued JWT.
2. Move authorization checks from frontend-only enforcement to Firestore Rules and/or backend policies.
3. Remove password fields from Firestore user documents and migrate to secure identity provider.
4. Add secrets management strategy per environment.
5. Add rate limiting and stricter token validation for PHP webhook endpoints.

### Phase 2: Reliability and Observability
1. Add structured logging for frontend API failures and PHP webhook events.
2. Introduce correlation IDs for request tracing between frontend, PHP, and backend/API calls.
3. Add error monitoring (for example Sentry-like tooling) and alerting.
4. Add retry/backoff strategy with jitter for external integrations.
5. Create health-check dashboard for Superfone ingestion and recent-login fetch success rates.

### Phase 3: Data Quality and Contracts
1. Publish OpenAPI-style contracts for backend endpoints used by frontend.
2. Add schema validation for inbound Superfone payloads and normalized events.
3. Introduce idempotency keys and duplicate suppression in webhook ingestion.
4. Create migration scripts and versioned schema docs for Firestore collections.
5. Standardize enum and field naming across frontend and PHP normalization layers.

### Phase 4: Test Strategy
1. Add unit tests for:
- `src/api/client.ts` parsing and fallback behavior.
- Firestore adapters.
- role-route permission helpers.
2. Add integration tests for module workflows (login, lead claim, shift cycle, task chat).
3. Add end-to-end smoke tests for hosted `/pipeline/` route resolution.
4. Add contract tests for `superfone-webhook.php` GET/POST modes.
5. Add CI gate with type check, tests, and production build validation.

### Phase 5: Performance and Scalability
1. Introduce pagination and server-side filtering for large lead/event/task lists.
2. Virtualize heavy tables and event feeds.
3. Expand chunk strategy and lazy loading by module boundaries.
4. Add caching policy for stable lookup data.
5. Add archival strategy for old webhook and activity logs.

### Phase 6: Product Enhancements
1. Add configurable role policies and permission matrix from admin panel.
2. Add queue SLA and callback SLA tracking in Leads.
3. Add richer reporting exports (CSV/XLSX/PDF) with branch/date presets.
4. Add notification center unification (tasks + shifts + leads + billing events).
5. Add offline-first support for native builds with sync conflict handling.

## 13. Suggested Delivery Milestones
1. Milestone A (2-3 weeks): Security baseline
- Identity migration design.
- Firestore rule tightening plan.
- Webhook token and rate limiting upgrades.
2. Milestone B (2-3 weeks): Testing baseline
- Unit + integration harness.
- CI quality gate.
3. Milestone C (3-4 weeks): Observability + contracts
- Structured logs, dashboards, schema validation, contract docs.
4. Milestone D (4+ weeks): Performance and product expansions
- Pagination, report improvements, role policy admin UI.

## 14. Operational Checklist for Releases
1. Run `npm install`.
2. Run `npm run build`.
3. Confirm `dist/` contains:
- `index.html`
- `.htaccess`
- `superfone-webhook.php`
4. Verify deep links under `/pipeline/` load correctly.
5. Verify Superfone and Website API env values are present in deployment environment.
6. Upload `dist/` to hosting target.

## 15. Recommended Next Documentation Additions
1. Firestore collection-level schema document with examples.
2. Superfone payload mapping and error-code reference.
3. Incident runbook for webhook failures and replay procedures.
4. Role-permission matrix in table form for non-engineering stakeholders.
5. Environment-specific deployment runbook (dev/staging/prod).
