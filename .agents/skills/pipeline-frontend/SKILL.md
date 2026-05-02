---
name: pipeline-frontend
description: Use for React/Vite/Tailwind/Firebase frontend changes in this repository, including routing, module UI updates, and API client wiring.
---

## Use This Skill When
- The task touches files under `src/`.
- The task changes `vite.config.ts`, router setup, or environment-driven frontend behavior.
- The task involves module screens (`src/pages/modules/*`) or dashboard pages.

## Do Not Use This Skill When
- The work is primarily Superfone PHP endpoint integration (`superfone-*.php`).
- The task is only deployment packaging and cPanel upload structure.

## Workflow
1. Identify impacted routes, components, and API adapters.
2. Make focused edits; preserve existing module conventions and role-aware routing.
3. Validate build with `npm run build`.
4. If route/base behavior changed, verify compatibility with `/pipeline/` production base.

## Project-Specific Checks
- Keep `BrowserRouter` basename behavior aligned with `import.meta.env.BASE_URL`.
- Preserve branch mapping in leads recent-logins behavior:
  - `0` Vizag, `1` Kakinada, `2` Rajahmundry.
- Avoid introducing breaking changes to existing env variable names.
- Prefer Firestore-first adapters for operational domains now backed by:
  - `superfoneEvents`
  - `activityCatalog`
  - `billingTransactions`
  - `files`
  - `userProfiles`
  - `userSensitiveProfiles`
  - `trackMarshallShifts`
- For Bookings customer autofill, use the website `check_login` API and do not overwrite the customer name after a manual edit for the same phone number.
- After runtime-impacting changes, verify `npm run build` still copies PHP deploy helpers into `dist/`.
