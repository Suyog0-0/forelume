# Scripts

## AI context and memory automation

These TypeScript scripts use Node.js type stripping and no additional runtime dependencies. They work on ordinary Markdown files, so no AI-vendor-specific tool or configuration is required. All memory timestamps are UTC.

| Command | Purpose |
|---|---|
| `npm run memory:create -- --session "..." --category "..." [--related "..."]` | Creates a new, non-overwriting timestamped memory template. Complete and review it before treating it as a handoff. |
| `npm run memory:list` | Lists timestamped historical memory records chronologically. |
| `npm run memory:validate` | Validates timestamped-memory names, UTC dates, metadata, and required sections. |
| `npm run memory:search -- <query>` | Searches timestamped memory records case-insensitively. |
| `npm run memory:summary` | Prints a compact chronological summary without changing files. |
| `npm run memory:conflicts` | Flags identical historical technical-decision bullets for human review. |
| `npm run context:index` | Rebuilds only the marked memory index in `.ai/memory/README.md`. |
| `npm run context:validate` | Checks required context files, authority references, and direct ignore conflicts. |
| `npm run context:decisions` | Checks that the core architectural decisions have durable documentation. |

After a meaningful session: create one memory record, complete it with confirmed information, validate it, update the index, then validate the context. These scripts organize information; they do not decide whether a memory statement is accurate.

## FORELUME application automation

The application requires Node.js 22.6 or later. This is declared in `package.json` and is needed for native TypeScript execution and the DHM live-feed WebSocket.

| Command | Purpose |
|---|---|
| `npm run migrate` | Applies unapplied SQL migrations using the admin URL. |
| `npm run seed` | Upserts configured stations and models. |
| `npm run check` | Checks the live NOAA and Open-Meteo sources without database writes. |
| `npm run ingest -- metar [hours]` | Ingests METAR data; default is three hours. |
| `npm run ingest -- forecast` | Ingests one forecast snapshot per configured model. |
| `npm run api` | Starts only the local Express adapter on `API_PORT` (5000 by default), loading `.env` and then `.env.neon` when present. Values in `.env.neon` override matching `.env` values. `npm run dev` already starts the API and Vite together. |
| `npm run replay -- <yyyy/mm/dd[/hh]>` | Reprocesses saved raw wrappers below a date/hour prefix. |
| `npm run checksum -- <ISO timestamp>` | Prints counts/checksums for replay or restore comparison. |
| `npm run sql -- <file.sql>` | Runs a SQL file through the admin database connection. |

Scripts do not contain credentials. Read their usage comments before applying a command to a hosted database. Replay is idempotent for observations and forecasts, but a recovery drill should always begin with a checksum and a deliberately bounded target window.
