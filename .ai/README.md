# Forelume AI knowledge base

Portable, version-controlled context for human contributors and AI coding agents. Plain Markdown plus Node scripts — no vendor-specific tooling required.

## Directory map

| Path | Purpose |
|---|---|
| `ai-context.md` | Verified implementation state (dated), conventions, current priorities. |
| `architecture/frontend.md` | React/Vite app: routing, components, styling, charts, state. |
| `architecture/backend.md` | API handlers, ingestion pipeline, database, deployment. |
| `domain/weather.md` | Weather domain knowledge: METAR, sources, freshness, timezones, units. |
| `rules.md` | Binding repository rules (architecture preservation, SQL, raw-first). |
| `troubleshooting.md` | Known pitfalls and verified fixes. |
| `decisions.md` | Lightweight ADR-style log of durable decisions. |
| `instructions/development.md` | Session workflow: start / implement / hand off. |
| `memory/` | Immutable timestamped session records; `MEMORY.md` is the index. |
| `templates/` | Source templates for repeatable records. |

## Loading strategy

- Always loaded: root `CLAUDE.md` (short entry point).
- Task-specific: `npm run context:load -- frontend|api|database|pipeline|weather|testing|deployment|full`.
- On demand: `troubleshooting.md`, `decisions.md`, and `memory/` records — read when the task touches them.

## Ground rules

- Never place credentials, raw private payloads, account identifiers, or secret-bearing logs here.
- Memory records use `memory-YYYY-MM-DD-HH-mm-ss.md` filenames, always UTC; never overwrite an existing record.
- After editing context documents run `npm run context:validate`; after adding memory records run `npm run context:index`.
- Entry point for any assistant: root [`CLAUDE.md`](../CLAUDE.md).
