---
name: pipeline-release-deploy
description: Use for release preparation, build verification, dist artifact checks, and deployment packaging for /pipeline hosting.
---

## Use This Skill When
- The task is about preparing a production build.
- The task is about deployment to cPanel/GoDaddy under `public_html/.../pipeline`.
- The task involves `.htaccess` rewrite behavior or dist artifact completeness.

## Do Not Use This Skill When
- The task is only local feature development with no release/deploy impact.
- The request is only data model changes in source code.

## Workflow
1. Run `npm run build`.
2. Verify `dist/` includes static assets, `index.html`, `.htaccess`, and Superfone PHP files.
3. Validate that SPA rewrites target `/pipeline/index.html`.
4. Confirm production base assumptions remain `/pipeline/`.

## Project-Specific Checks
- `scripts/postbuild-copy.mjs` must still copy deploy helpers into `dist/`.
- `deploy/.htaccess` rewrite base must remain `/pipeline/` unless hosting path changes.
