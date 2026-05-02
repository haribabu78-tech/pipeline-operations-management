# Skills

Repository skill location:
- `.agents/skills`

Included skills:
- `pipeline-frontend`
- `pipeline-superfone`
- `pipeline-release-deploy`

How Codex loads skills:
- Codex scans `.agents/skills` from current directory up to repo root.
- Each skill is a directory containing `SKILL.md`.

How to use:
- Explicit invocation in prompt using the skill name.
- Or let Codex pick implicitly based on `description` in `SKILL.md`.
