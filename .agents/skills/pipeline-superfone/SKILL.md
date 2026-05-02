---
name: pipeline-superfone
description: Use for Superfone webhook/pull integration tasks, payload normalization, endpoint contract updates, and GoDaddy/cPanel-safe PHP behavior.
---

## Use This Skill When
- The task touches `superfone-webhook.php`.
- The request involves endpoint URL setup, auth token handling, or Superfone payload fields.
- The task requires mapping external Superfone data into app-compatible structures.

## Do Not Use This Skill When
- The work is purely React UI changes without PHP/API integration.
- The work is only chunk splitting or frontend performance optimization.

## Workflow
1. The integration mode is webhook push (superfone-webhook.php receives events and writes to Firestore).
2. Keep auth checks explicit (`token`/header/Bearer where applicable).
3. Preserve normalized keys expected downstream.
4. Keep responses JSON and include actionable errors.
5. Rebuild and ensure PHP files are copied to `dist/`.
6. When Firestore-first mode is in use, keep JSONL storage as audit/debug backup and upsert normalized events into `superfoneEvents`.
7. Reuse `google-cloud.php` for Google service account access when PHP needs Firestore or Drive writes.

## Project-Specific Checks
- Dist output must include:
  - `superfone-webhook.php`
  - `google-cloud.php`
  - `google-drive-proxy.php`
  - `.htaccess`
- Keep paths compatible with deployment under `/pipeline/`.
- Preserve backward-compatible webhook payload keys even when adding derived Firestore fields.
