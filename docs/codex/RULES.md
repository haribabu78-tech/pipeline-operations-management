# Rules

Project rules file:
- `.codex/rules/default.rules`

Purpose:
- Block destructive git rewrites.
- Prompt before risky recursive deletions.
- Require confirmation before forced cleanup commands.

How to test:
- `codex execpolicy check --pretty --rules .codex/rules/default.rules -- <command>`

Notes:
- Rules are written using the Codex `.rules` Starlark format.
- Use `prefix_rule(...)` entries with `allow`, `prompt`, or `forbidden`.
