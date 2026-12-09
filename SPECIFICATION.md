# Identity Hub — Specification

The single, current specification of the application: what it does, how it is built, and the decisions behind it.

- **User-facing feature detail** (every option, screen by screen) is in [`README.md`](README.md) › *Main features*. This document summarises each module and gives the rules that the code must keep.
- **The data model** is defined by [`server/prisma/schema.prisma`](server/prisma/schema.prisma). Section 4 summarises it. If the two disagree, the schema is correct.
- **Working conventions** for contributors are in [`CLAUDE.md`](CLAUDE.md).
- **Earlier planning documents** are kept in [`docs/archive/`](docs/archive/) and describe the project at the time they were written. **Proposals** not built yet are in [`docs/proposals/`](docs/proposals/).

Keep this file up to date when a module, a rule or a decision changes.

---

## 1. Purpose

Identity Hub is a **local, single-user workbench** for identity-governance (IAM / IGA) consultants and administrators. In one tool, it brings together:

- the configuration of the identity platforms you work with (SailPoint ISC, Saviynt EIC, or any REST platform);
- the execution of their APIs;
- the supervision and comparison of each client's tenants;
- the documentation that goes with them: procedures and flow matrices.

The application needs no scripts, and no data leaves the computer apart from the API calls you make to your own tenants.

## 2. Principles

1. **Local and trusted.** There is no login and no user model. The server listens on loopback by default. Only third-party secrets are protected (encrypted at rest); the tool itself is not.
2. **Describe once, reuse everywhere.** An authentication method, a solution (platform type) and its API catalog are described once. Every client environment of that solution reuses them.
3. **Every platform call goes through the API catalog.** Features never call a platform directly. They use catalog requests or *capabilities* (named output contracts). This lets a user see, fix and share every call.
4. **Secrets never travel.** Credentials, `MASTER_KEY` and API keys are never returned to the browser, logged, exported in a package, passed to a CLI, or reachable from a catalog template.
5. **Nothing tenant-side is stored.** API responses, supervision results, comparisons, identity values and bulk files are held in memory only, never written to disk. The only exception is the comparator's undo snapshots of the objects it changed (section 6.6).
6. **The user owns the configuration.** Capabilities, catalog requests, dashboards and comparator types are all editable and deletable. Built-in kits and packs only seed them, and updating a kit never touches the user's own calls.

## 3. Architecture

| Layer | Technologies |
|---|---|
| Client | React 19, TypeScript, Vite, Tailwind CSS v4, Base UI (shadcn/ui), TanStack Query, React Router, i18next, React Flow + elkjs |
| Server | Node.js 20+, Express, Prisma, SQLite, zod |
| Delivery | Docker image, or a portable Windows `.exe` (Electron) that embeds the server |

```
client/     React single-page application (pages, components, i18n, user guide content)
server/     Express API, Prisma schema and migrations, services
electron/   Portable desktop bootstrap (embedded server, data folder, splash)
build/      Application icon and splash screen for packaging
scripts/    Build helpers
docs/       Mock-ups, archived plans, proposals
```

- **One process, one port in production.** The server serves the built client and the API under `/api`. In development, Vite on port 5173 proxies to the API on port 3000.
- **Third-party calls are made by the server** (`services/httpClient.ts`, `services/apiCatalog/`), never by the browser. The server resolves templates, injects authentication and follows redirects. When a redirect goes to another origin, it drops the auth headers first. It relays the platform's status and body.
- **Tokens** from `token_request` authentication are cached in process memory, per environment. A restart simply asks for a new token.
- **i18n is client-side only.** The server sends console messages as an i18n key with non-sensitive parameters. English and French are maintained side by side in `client/src/i18n/locales/`.
- **Search is client-side.** It filters data already cached by TanStack Query; there is no search endpoint.
- **Routes load lazily.** Each page is its own chunk, and `elkjs` loads only when a diagram is opened.

## 4. Data model

SQLite through Prisma. Column names are snake_case, and field names are French where the domain was first written in French. Main entities and their relations:

| Entity | Purpose | Key fields / relations |
|---|---|---|
| `Client` | A customer | `nom`, `logo?`, `description?` |
| `AuthMethod` | Reusable authentication recipe | `nom`, `definition` (JSON, section 5) |
| `Solution` | A platform type | `nom`, `logo?`, `formatUrlTenant`, `formatUrlApi` (templates with `{tenant}`, `{demo}`), `authMethodId` (restrict), `visualizer?` |
| `Environnement` | One tenant of a solution for a client | `clientId`, `solutionId` (both restrict), `classification`, `nomTenant`, `actif`, `demoTenant`, `comparatorValues` |
| `Credential` | Encrypted secrets of one environment | `environnementId` (unique, cascade), `valeurs` (AES-256-GCM), `dateMaj` |
| `AppSettings` | Singleton (`id = "default"`) | `primaryColor`, `logo?`, `uiContrast`, `confirmMethods`, `maxIterationItems` (0 = no cap), `defaultPageSize`, `supervisionConcurrency`, `bulkConcurrency`, `packRegistryUrl?` |
| `ApiCapability` | Named output contract (e.g. `sources.list`) | `cle`, `label`, `kind`, `contract` |
| `ApiRequestFolder` | Catalog folder tree per solution | `solutionId`, `parentId?`, `nom`, `ordre` |
| `ApiRequest` | One catalog call | `solutionId`, `folderId?`, `capabilityId?`, `method`, `pathTemplate`, `headers`, `queryParams`, `bodyType`, `bodyTemplate?`, `params`, `pagination`, `extraction`, `requiresConfirmation?`, `expectedStatus?` |
| `ApiSequence` | List call chained with a per-item call | `solutionId`, `capabilityId?`, `steps` |
| `Dashboard` / `DashboardWidget` | Supervision views per solution | widgets: `type`, `capabilityKey`, `aggregation`, `filter?`, `valueMappings`, `layout`, `compliance?` |
| `Procedure` | Markdown runbook per solution | `nom`, `contenu`, `tags` |
| `BulkScenario` | Chain of steps replayed per CSV row (no solution of its own) | `nom`, `steps` |
| `FlowMatrix` | Architecture map per client and classification (unique pair) | `clientId`, `classification` |
| `Zone` / `Systeme` / `Connexion` | Matrix content | zones nest through `parentId` (set null on delete); connexion: `sourceId`, `destinationId`, `protocole`, `port` |
| `FlowMatrixTemplate` | Reusable matrix content | `nom` (unique), `contenu` |
| `ComparatorType` | One comparable object type per solution | list / detail / update / create / delete capabilities, `matchPath`, `idPath`, `ignore`, `resolve`, `secrets`, `protectedPaths`, `parent?`, `writeEnabled`… |
| `ComparatorSnapshot` | Undo record of an align action | `environnementId`, `typeId`, `objectName`, `action`, `before?`, `applied`, `undoneAt?` |
| `AssistantSettings` | Singleton for the assistant | provider (`fournisseur`), models, CLI paths, `openaiCle?` (encrypted), action switches, `consignes`, web domains |
| `AssistantConversation` / `AssistantMessage` / `AssistantKnowledge` | Assistant history and knowledge base | |
| `ActivityLog` | Write requests journal | `methode`, `route`, `libelle?`, `statut` |
| `InstalledPack` | Version of each installed registry pack | `key`, `name`, `version`, `installedAt` |

**Deletion contract.** By default, deleting an object is blocked while other objects depend on it. Cascading is explicit: the user is shown the dependents and confirms. The exceptions:

- Zones, systems and connections are deleted with a simple confirmation.
- Environments can be **deactivated** (`actif`), which keeps them, or deleted together with their credentials.

## 5. Authentication methods

An `AuthMethod.definition` is validated by `server/src/schemas/authDefinition.schema.ts`. It always declares the credential fields (`champs`) the environment form asks for. Each method has one of three modes:

| Mode | Behaviour |
|---|---|
| `token_request` | A fully configurable token call: method, path, headers, body template (`none`, JSON or form), the token extracted from a response path with its expiry, then injection into a header or query parameter. Covers OAuth2 client credentials and JSON logins (ISC, Saviynt). |
| `basic` | `Authorization: Basic` built from two fields. |
| `custom` | One or more headers or query parameters filled from the fields. |

Any mode can add a `health_check` (path, `GET`/`HEAD`/`POST`, expected status). An environment is tested before it is saved. Secret field values are never shown back: the form only shows whether each is set.

## 6. Modules

The README describes each module's details; the rules below are the ones the code must keep.

### 6.1 Clients & environments
- Each client lists its environments, one tenant per solution and classification.
- The **active client** (chosen in the top bar) filters Home, Supervision, Bulk operations and the visualizers.
- The environment form tests authentication before saving.

### 6.2 Solutions, kits and packs
- **Platform kits** (built-in, `server/src/services/kits/definitions.ts`; `/api/kits`) set up SailPoint ISC or Saviynt EIC in one action. A kit creates the authentication method, the solution, every catalog call its features use (in named folders, with calls used by several features in *Shared calls*) and the comparator types.
  - Re-running a kit only adds what is missing.
  - **Update** rewrites the calls the kit placed, but never the user's own calls.
- **Registry packs** (`/api/packs`, registry URL in settings) are configuration packages installed through import. `InstalledPack` records their versions.

### 6.3 API catalog
- Requests belong to a **solution**, never to an environment: the environment is only an execution context injected at run time, so the same request can run on two tenants.
- Templates resolve against `inputs` and `env` only, and an unknown reference fails. **Credentials are mechanically out of reach of any template**, including one from an imported package.
- Pagination modes: none, offset/limit (in the query or the JSON body), and next link/token. The cap is `maxIterationItems`, and a truncated result is flagged.
- Field extraction supports lists of objects (`items[].field`).
- On `429`, every catalog call waits and retries up to 3 times (1 s, 3 s, 8 s).
- Confirmation before a call is a setting (`confirmMethods`, which can be overridden per request), not a property of the HTTP method.
- **Capabilities** decouple features from requests. A feature asks for `sources.list`, and the resolver finds each solution's implementation. When a solution doesn't cover a capability, the screen shows it as a state, not an error.
- A catalog run is never stored. The last status is held in memory and the call is logged to the activity console.
- **Postman import** (v2.0/v2.1) creates requests, not capabilities. It never imports tokens, auth headers or clear-text passwords. A request whose name already exists in the solution is renamed.

### 6.4 Bulk operations
- A scenario replays catalog steps for each row of a CSV file. Each step carries its own solution or capability, so one row can read on one platform and write on another.
- **The file never leaves the browser.** It is read client-side, only the retained rows are sent when the run starts, and nothing is kept after the run.
- The run is blocked before it starts if a required parameter is fed neither by a column nor by an earlier step's output.
- Safeguards:
  - simulate mode;
  - one confirmation naming the methods, the row count and the tenants;
  - a pilot run on the first rows;
  - a circuit breaker after repeated failures;
  - read-only lookups memoised per distinct value;
  - concurrency set by `bulkConcurrency`.
- To resume a run, the user downloads the failed rows as a CSV and runs that file again.
- Out of scope: per-step conditions or branches, scheduling, and automatic resume.

### 6.5 Visualizers
- **SailPoint ISC identity model.** A lineage view from source attributes through identity profile mappings and transforms to provisioning. It can also show real identity values along the lineage, run a profile scan, and export drifts to Excel or CSV.
  - All 13 of its calls come from the catalog.
  - The model is built server-side and kept in memory per environment.
  - Identity values are read for the screen only: never stored, logged or sent to the assistant.
- **Background schedules** (ISC, Saviynt). A weekly agenda of aggregations, workflows, searches, campaigns and job triggers, with graded overlaps, time-zone handling and an Excel export.
  - Saviynt exposes no API for job triggers, so the agenda reads them through one standard SQL analytics control.

### 6.6 Environment comparator
- Two environments of the same solution are read live through the catalog. The comparator shows an inventory of every configured type and a field-by-field diff. With *Ignore formatting*, JSON is normalised without being reinterpreted: only whitespace and key order are ignored.
- Objects are paired by name, then by a looser name, then by hand. References are compared by name, so tenant ids don't create false differences.
- **Environment values** name the settings that differ by design, so they don't show up as differences.
- **Align** (copy fields, create or delete) shows the exact request before it is sent. It asks for confirmation when the target is production and for every deletion. Secrets and protected paths are never written. Each write leaves a `ComparatorSnapshot` that can be undone.

### 6.7 Dashboards & supervision
- Widgets (tile, gauge, pie, bar, table) are built on capabilities. Each has an aggregation (`count`, `countBy`, `sum`, `ratio`, `raw`), filters, value mappings and compliance thresholds.
- Date filters use explicit `date_*` operators and relative expressions (`today - 30d`), in local time. An ambiguous date such as `03/04/2026` is refused rather than guessed.
- **Supervision** runs every dashboard of the environment's solution at once, sharing calls between widgets. Concurrency is set by `supervisionConcurrency`.
- The last result stays **in memory only**, cleared when the app quits. It is never in `localStorage` or `sessionStorage`.
- Refreshing a widget re-runs its *source*, which updates every widget fed by that source.

### 6.8 Procedures & flow matrices
- **Procedures** are Markdown documents per solution, with tags, a live preview and printing.
- **Flow matrices** are kept per client and classification. They contain nested zones, systems and connections, laid out automatically by ELK with orthogonal routing (computed, so no link crosses a box).
- A connection's colour is derived from its protocol name, never chosen. Matrices can be exported to and imported from Excel; an import replaces the whole matrix.
- There is no manual node positioning, and no connection between two different clients.

### 6.9 Toolbox
- Toolbox processing is **100 % in the browser**:
  - JSON/XML formatter and auto-fix;
  - JSON/XML → CSV;
  - JSONPath tester;
  - data-quality deduplication (connected components, run in a Web Worker);
  - output comparator;
  - branding generator.
- An input file is capped at 20 MB, and nothing is persisted between sessions.

### 6.10 Assistant
- A chat panel on every screen (`Ctrl + J`). It has three providers:
  - **Claude** through the Claude Code CLI;
  - **ChatGPT** through the Codex CLI;
  - **OpenAI** through an API key, stored encrypted.
- Each message carries a summary of the configuration (never credentials) and the knowledge base. For the two CLI providers, nothing secret is passed to the CLI.
- Changes are proposed as action cards (**Propose → Apply**) that are validated like the UI's own forms.
  - Auto-apply, deletions (shown with their dependents plan) and web documentation lookups (restricted to an allow-list of domains) are each off by default.

### 6.11 Settings, import/export, navigation
- **Settings** has three parts: General (appearance and execution behaviour), Assistant, and Import/Export.
- **Import/Export** packages hold configuration only, **never credentials**. The export cart adds dependencies automatically. On import, each conflict is skipped, overwritten or duplicated.
- **Navigation** is a single-page app with a permanent sidebar (Work / Explore / Configuration) and breadcrumbs. The search palette opens with `Ctrl K` or `/`.
- The help guide is Markdown in English and French (`client/src/content/guide/`). It is the single source for the guide, the home page and the quick tour.

## 7. API surface

All routes are under `/api` (`server/src/app.ts`):

| Area | Mounts |
|---|---|
| Core | `clients`, `solutions`, `environnements`, `auth-methods`, `settings`, `uploads`, `home`, health check |
| Catalog | `api-catalog` (folders, requests, sequences, capabilities, runs) |
| Features | `dashboards`, `dashboard-widgets`, `procedures`, `bulk-operations`, `comparator`, `visualizers` |
| Flow matrices | `flow-matrices`, `flow-matrix-templates`, `zones`, `systemes`, `connexions` |
| Platform setup | `kits`, `packs` |
| Sharing | export / import |
| Assistant | `assistant` |

Request bodies are validated with zod at the route boundary. Write requests are recorded in `ActivityLog`.

## 8. Security

- **Credentials** are encrypted with AES-256-GCM under `MASTER_KEY` (64 hex characters). If the key is lost, the stored credentials can no longer be read.
- **Request guard** (`server/src/middleware/requestGuard.ts`):
  - The `Host` header must be local or listed in `ALLOWED_HOSTS` (blocks DNS rebinding).
  - Writes from another `Origin` are refused (blocks CSRF).
  - When `HOST` is not loopback, an `ACCESS_TOKEN` (at least 32 characters) is required: sent as a cookie set from `?access_token=` or as `Authorization: Bearer`. The server refuses to start without it.
- **Content-Security-Policy** (Helmet) with sha256 hashes for inline scripts. Uploaded files are served sandboxed and as attachments, so an SVG cannot run scripts.
- **Electron**: only `http`, `https` and `mailto` links open, and only in the system browser. The window never navigates away from the app, and permission requests are denied.
- **Dependency hygiene**: `npm audit` is kept at 0 for `client/` and `server/`. The remaining root advisories come from build-time Electron tooling only; the README gives the details.

## 9. Delivery and configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Listen address. Anything other than loopback requires `ACCESS_TOKEN` |
| `ACCESS_TOKEN` | — | At least 32 characters, required off loopback |
| `ALLOWED_HOSTS` | — | Extra accepted host names, comma-separated |
| `MASTER_KEY` | — | 64 hex characters, encrypts credentials and the OpenAI key |
| `DATABASE_URL` | — (required) | SQLite file, e.g. `file:../data/app.db` |
| `UPLOAD_DIR` | `./data/uploads` | Logos and other uploads |

- **Docker**: data lives in `/data`, and migrations run at start.
- **Portable exe** (`npm run build:exe`): the database, key and uploads go in a `data/` folder next to the exe. No installation or admin rights are needed.
- **Checks before each commit**:
  - client: `npx tsc -b`, `npm run lint`, `npm test`, `npm run build`;
  - server: `npx tsc --noEmit -p .`, `npm test`.

## 10. Known limits

- Single user, no roles. Every call is made with the environment's credentials.
- English and French only. Adding a language means adding a JSON locale and translating the guide.
- No history of catalog runs. The comparator compares two environments at one moment, never two moments of the same environment.
- Date filters only filter: there is no aggregation over time, and two-digit years and month names are not recognised.
- Toolbox deduplication works on one column at a time and keeps nothing between sessions.

## 11. Design decisions

Each decision below is still in force. The full dated journal, in French, is in [`docs/archive/spec-projet-gouvernance-identites.md`](docs/archive/spec-projet-gouvernance-identites.md).

- **No application login.** It is a trusted local tool; only third-party secrets are protected.
- **`AuthMethod` is a reusable catalogue item.** It is not embedded in each solution, so several similar solutions can share one. `token_request` is fully configurable, which also covers non-standard flows.
- **Logos are uploaded files**, not base64 in the database or external URLs. Avatars use `object-contain`.
- **Proxy passthrough**: the platform's status and body are relayed as they are.
- **Requests belong to solutions; features depend on capabilities**, never on request ids.
- **Template context without credentials.** This is a security guarantee, not a style choice.
- **No built-in or locked capabilities.** Defaults are seeded once, and the user owns them after that.
- **Confirmation is a setting**, because many APIs use POST just to read (for example ISC search).
- **Bulk scenarios belong to no solution.** The run asks for the client first and the file last. Columns are mapped to parameters explicitly. Steps are an ordered list rather than a graph editor.
- **Supervision results live in memory**, because they hold client tenant data. A refresh re-runs a source rather than a widget.
- **Flow matrix**: auto-layout only, nesting through a self-referencing `parentId` (not path strings), the colour derived from the protocol, and an Excel import that replaces the whole matrix.
- **Zoom by base font size**, not CSS `zoom`, so that popups stay anchored.
- **Dropdowns always open downwards** and support a "contains" search (`SearchableSelect`).
- **The guide's Markdown is the single source** for help, home and the tour. The tour is built in-house, without a dependency.
- **Platform calls only through the catalog**, so kits can install, update and de-duplicate them, and the user can see every call.
