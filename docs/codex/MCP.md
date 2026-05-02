# MCP

Project MCP configuration lives in:
- `.codex/config.toml`

Configured servers:
- `openaiDeveloperDocs` (enabled, streamable HTTP)
- `context7` (disabled by default, stdio via `npx`)

How to inspect in Codex:
- `/mcp` in TUI
- `codex mcp --help`

How to add more:
- CLI: `codex mcp add <name> -- <command>`
- Or edit `.codex/config.toml` with `[mcp_servers.<name>]`.
