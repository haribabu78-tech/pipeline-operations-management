# Multi-agents

Project multi-agent config:
- `.codex/config.toml`

Enabled:
- `[features] multi_agent = true`

Configured role routing:
- `explorer` -> `.codex/agents/explorer.toml`
- `worker` -> `.codex/agents/worker.toml`
- `php_integrator` -> `.codex/agents/php-integrator.toml`
- `release_checker` -> `.codex/agents/release-checker.toml`

Limits:
- `agents.max_threads = 6`
- `agents.max_depth = 1`

How to use:
- In Codex CLI, use `/experimental` to confirm multi-agent mode.
- Ask for explicit delegation in prompt (for example, "spawn explorer and release_checker").
