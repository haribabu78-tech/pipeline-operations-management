# AGENTS.md

## Repository Scope
- Project type: Vite + React + TypeScript frontend with Tailwind.
- Main app code: `src/`.
- Deployment artifacts: `dist/`.
- Deployment helpers copied into build output: `deploy/.htaccess`, `superfone-webhook.php`.

## Working Agreements
- Use `npm` (not `yarn`/`pnpm`) for dependency and script execution.
- Run `npm run build` after code changes that affect runtime behavior.
- Prefer minimal, targeted changes; avoid broad refactors unless requested.
- Do not remove deployment-critical files (`.htaccess`, Superfone PHP endpoints).
- Keep secrets out of source and commit history.

## Commands
- Install: `npm install`
- Dev server: `npm run dev`
- Production build: `npm run build`
- Preview build: `npm run preview`

## App-Specific Notes
- Production base path is `/pipeline/`; local dev uses `/`.
- Router basename is derived from `import.meta.env.BASE_URL`.
- Branch IDs used in UI/logic:
  - `0` = Visakhapatnam (Vizag)
  - `1` = Kakinada
  - `2` = Rajahmundry

## Superfone Integration Notes
- Webhook receiver endpoint file: `superfone-webhook.php`
- Build process copies the PHP file into `dist/` via `scripts/postbuild-copy.mjs`.
- When updating Superfone behavior, preserve backward compatibility of expected payload keys.

## Validation Checklist
- Type check and build pass (`npm run build`).
- If routing/base-path changes were made, verify deep links still resolve under `/pipeline/`.
- If deployment helper files changed, confirm they are present in `dist/` after build.
