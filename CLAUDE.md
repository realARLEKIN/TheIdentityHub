# TheIdentityHub — working conventions

## Branches and merges
- `main` is the only long-lived branch (and the GitHub default). There is no `master` any more.
- Every new topic gets its own feature branch, created from `main` (e.g. `claude/schedule-excel-export`). Do not pile unrelated subjects on one branch.
- Merge into `main` only when asked; never merge into any other branch.
- Do not open pull requests unless asked.

## Project
- `server/`: Express + Prisma (SQLite) + zod. `npm test` (node test runner via `tsx --test`; new test files must be added to the `test` script), `npx tsc --noEmit -p .`.
- `client/`: React 19 + Vite + TypeScript + Tailwind v4 + TanStack Query + i18next. `npm test` (same runner as the server; new test files must be added to the `test` script), `npx tsc -b`, `npm run lint`, `npm run build`.
- Run all of these before committing a change.

## Rules
- Every user-facing string goes through i18next, in both `client/src/i18n/locales/en.json` and `fr.json`.
- Status colours use the semantic tokens `success`, `warning`, `destructive` (`text-warning`, `bg-success/10`…), never raw `amber`/`emerald`/`red` classes; state callouts are `rounded-md border border-<state>/40 bg-<state>/10`. Raw hues stay only for categorical palettes (HTTP methods, schedule colours, node kinds).
- Use the shared `ui/` components rather than hand-rolled controls: `Button` for actions (`size="inline"` for a link-action inside text), `ToggleGroup` for segmented single-choice switches.
- Platform calls (SailPoint ISC, Saviynt) go through the API catalog (`installCall` / `runCapability`), never called directly from a feature. Calls used by several features go in the "Shared calls" folder; a feature's pack is registered as a kit feature in `server/src/services/kits/definitions.ts`.
- Secrets (credentials, `MASTER_KEY`, API keys) are never returned to the browser, logged, or passed to CLIs.
- Code comments are in French; commit messages and README in English.
- Data model names (Prisma models and fields, API routes and payloads, stored JSON keys, export formats) and the assistant prompt are in English. Do not add French names there.
- Keep `README.md` up to date when a feature changes.
- The repo is technical only. Communication material (LinkedIn posts, carousels, marketing images, their templates and scripts) is delivered in the session, never committed.
