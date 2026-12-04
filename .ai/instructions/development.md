# Reusable Development Instructions

## Start a meaningful session

1. Read `AI_CONTEXT.md`, `.ai/ai-context.md`, `.ai/spec.md`, this file, and the newest timestamped memory record.
2. Read `architecture.md` and `steps.md` when architecture or roadmap work is involved.
3. Inspect `git status --short` and preserve all unrelated or uncommitted changes.
4. Find the next unverified roadmap step; work on it only when its required local access or credentials exist.

## During implementation

- Keep changes scoped, modular, and compatible with the repository's strict TypeScript ES modules.
- Do not replace established architecture with inferred requirements.
- Validate inputs, preserve raw-first/idempotent pipeline behavior, and retain database read/write separation.
- Use context automation rather than manually recreating repeated indexes or validation checks.

## End a meaningful session

1. Run relevant tests, builds, and context validation; distinguish passes, failures, and blocked checks.
2. Update durable context and roadmap status only with confirmed facts.
3. Create a new timestamped memory record from the template, complete it accurately, then run the memory validator and index updater.
4. Review `git diff` and `git status`; do not commit or push without explicit authorization.
