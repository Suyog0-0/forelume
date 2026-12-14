# FORELUME AI Context Entry Point

FORELUME ("Forecasts, illuminated by reality") verifies weather-model forecasts against observed VNKT METAR reports. This file is the tool-independent starting point for any AI assistant or contributor.

> Claude Code agents: start with [CLAUDE.md](CLAUDE.md). Binding agent behaviour is in [.ai-instructions](.ai-instructions).

## Read before changing code

1. Read [architecture.md](architecture.md) and [steps.md](steps.md): they are the architectural and roadmap authorities.
2. Read [`.ai/ai-context.md`](.ai/ai-context.md) for verified current state and conventions.
3. Load only the context your task needs: `npm run context:load -- frontend|api|database|pipeline|weather|testing|deployment|full`, or read the matching file in [`.ai/architecture/`](.ai/architecture/), [`.ai/domain/`](.ai/domain/), [`.ai/rules.md`](.ai/rules.md), [`.ai/troubleshooting.md`](.ai/troubleshooting.md).
4. Inspect `git status --short`, then the affected code and tests. Do not overwrite uncommitted work.

The root-level `ai-context.md` and `spec.md` are legacy compatibility copies superseded by `.ai/ai-context.md` and [`.ai/spec.md`](.ai/spec.md); do not rely on them.

## Context and memory system

- `.ai/` is intentionally version controlled and must never contain credentials, raw private data, or provider tokens.
- Historical session records use `.ai/memory/memory-YYYY-MM-DD-HH-mm-ss.md`, always in UTC. Never overwrite an existing record.
- Use `npm run memory:create -- --session "..." --category "..."` to create a new template, then complete and review it before handoff.
- Run `npm run context:validate` after changing context documents, and `npm run context:index` after adding memory records.
- Usage and all supported automation commands are in [scripts/README.md](scripts/README.md).

## Development rules

- Preserve the TypeScript ES-module, PostgreSQL, React, and Vite architecture already in the repository. Type-check with `npm run typecheck` and run TS scripts with the configured Node type-stripping commands.
- Keep raw-first ingestion, point-in-time forecast semantics, idempotency, and reader/writer separation intact.
- Validate external input and use parameterized SQL. Keep secrets in ignored environment files or provider secret stores.
- Run the smallest relevant tests and builds; report only observed results. Clearly separate local code verification from database, AWS, Neon, Vercel, and GitHub configuration.
- Record durable decisions and meaningful progress in the `.ai/` system rather than ephemeral chat logs.
