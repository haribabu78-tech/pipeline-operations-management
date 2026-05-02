# Codex Setup For This Repo

This repository now includes project-scoped Codex setup for:
- `AGENTS.md` guidance
- rules
- MCP
- skills
- multi-agent roles

## Files Added
- `AGENTS.md`
- `.codex/config.toml`
- `.codex/rules/default.rules`
- `.codex/agents/*.toml`
- `.agents/skills/*/SKILL.md`
- `docs/codex/*.md`

## Quick Start
1. Open Codex in this repository root.
2. Ensure the project is trusted so `.codex/config.toml` is applied.
3. If needed, run `/experimental` and confirm Multi-agents is enabled.
4. Run `/skills` to confirm repo skills are detected.
5. Run `/mcp` to confirm MCP servers are visible.

## Reference Docs
- Rules: `/codex/rules`
- AGENTS.md: `/codex/guides/agents-md`
- MCP: `/codex/mcp`
- Skills: `/codex/skills`
- Multi-agents: `/codex/multi-agent`
