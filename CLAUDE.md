# CLAUDE.md

This file provides guidance to Claude Code (claude.ai/code) when working with code in this repository.

## Project Overview

Pipeline is a multi-platform (web, Android, iOS, Windows) CRM/operations app for A Square GoKarting. Built with React 19 + TypeScript + Vite, backed by Firebase Firestore with a mock API fallback.

## Commands

- **Install:** `npm install` (use npm, not yarn/pnpm)
- **Dev server:** `npm run dev` (port 5173)
- **Build:** `npm run build` (also runs postbuild copy of deployment helpers)
- **Preview:** `npm run preview`
- **Tests:** `npm run test` (watch mode) or `npm run test:run` (single run)
- **Windows dev:** `npm run dev:windows` (concurrent dev server + Electron)
- **Native sync:** `npm run native:sync` then `npm run native:open:android` or `native:open:ios`

Always run `npm run build` after changes that affect runtime behavior to verify type checking passes.

## Architecture

### API Adapter Pattern (critical to understand)

Every API module in `src/api/` follows an adapter/facade pattern:
- **Facade files** (`leads.ts`, `users.ts`, `auth.ts`, etc.) check feature flags (`VITE_USE_FIRESTORE_*`) and route to either:
  - **Firestore implementations** (`*-firestore.ts`) — direct Firestore SDK calls from the browser
  - **HTTP/Mock API** (`client.ts`) — REST calls or in-memory mock engine
- When adding new API functionality, follow this pattern: create a facade that delegates to Firestore or HTTP based on the corresponding feature flag.

### Key Modules

- **Router:** `src/app/router.tsx` — all route definitions, `Protected` wrapper for auth
- **Auth:** `src/features/auth/auth-context.tsx` — session stored in localStorage (`pipeline-auth`)
- **Role permissions:** `src/features/navigation/module-manifest.ts` — maps roles to accessible tabs
- **Dashboard config:** `src/features/dashboard/role-config.ts` — role-specific dashboard layouts
- **Page modules:** `src/pages/modules/*.tsx` — each feature area (Leads, Admin, Billing, Track, Tasks, etc.)
- **Firebase init:** `src/lib/firebase.ts`

### State Management

React Context API + localStorage only. No Redux/Zustand. Key contexts: `AuthContext`, `ThemeContext`. Common async pattern via `useAsyncAction` hook in `src/features/shared/`.

### Build Targets & Base Paths

- Production web: base path `/pipeline/`, output `dist/`
- Local dev: base path `/`
- Native (Capacitor/Electron): base path `./`, hash router, output `dist-native/`
- Logic in `src/app/runtime.ts` and `vite.config.ts`

## Roles

Owner, Admin, Telecaller, Cashier, TrackMarshall, Editor, Developer, Backend, ThirdParty. Role-based access controls are in `module-manifest.ts` and `role-config.ts`.

## Branch IDs

Used in UI/logic for multi-location support: 0 = Vizag, 1 = Kakinada, 2 = Rajahmundry.

## Deployment

- Build: `npm run build:web`
- Upload `dist/*` to Hostinger document root
- Deployment helpers (`deploy/.htaccess`, `superfone-webhook.php`) are copied to `dist/` by `scripts/postbuild-copy.mjs` — do not remove these files.

## Validation Checklist

- Type check and build pass (`npm run build`)
- If routing/base-path changes were made, verify deep links resolve under `/pipeline/`
- If deployment helper files changed, confirm they are present in `dist/` after build
