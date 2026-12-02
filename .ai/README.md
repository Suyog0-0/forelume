# FORELUME AI Context

This directory is portable project context for human contributors and any AI coding assistant. It deliberately uses ordinary Markdown and Node.js scripts rather than vendor-specific configuration.

| Path | Responsibility |
|---|---|
| `ai-context.md` | Verified implementation state, architecture overview, conventions, and current priorities. |
| `spec.md` | Concise product and technical requirements; it links to the detailed authorities. |
| `instructions/` | Reusable development and handoff instructions. |
| `memory/` | Immutable, timestamped records of meaningful sessions and durable decisions. |
| `templates/` | Source templates for repeatable records. |

Start with [../AI_CONTEXT.md](../AI_CONTEXT.md). All timestamps in memory filenames and metadata are UTC. Do not place credentials, private raw payloads, account identifiers, or generated secret-bearing logs here.
