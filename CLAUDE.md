# TheIdentityHub — working conventions

## Branches and merges
- `main` is the only branch. Commit and push directly on `main`.
- Do not open pull requests unless asked.

## Releases
- The public repo `realARLEKIN/identityhub` holds feedback and releases only. Never push, copy or mirror source code, config, secrets or code snippets there; only the release Action publishes to it.
- Versions are semantic (`vMAJOR.MINOR.PATCH`). Propose the next version and wait for confirmation before tagging.
- To release: write `CHANGELOG-latest.md` (user-facing notes only: no code, file names or internal details), commit it, then `git tag vX.Y.Z && git push origin main vX.Y.Z`.
- The tag runs `.github/workflows/release.yml`: it builds the portable exe on Windows and runs `gh release create --repo realARLEKIN/identityhub --notes-file CHANGELOG-latest.md` (never `--generate-notes`).
- The token exists only as the Actions secret `PUBLIC_REPO_TOKEN`: never read, print, store or ask for it, and never put tokens in files, `.env`, commits or logs.
- After pushing a tag, run `gh run watch` and report whether the release succeeded; on failure show the error and do not retry blindly.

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
