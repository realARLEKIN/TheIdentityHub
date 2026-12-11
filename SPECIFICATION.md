# Identity Hub — Specification

This is the single, current specification of the application: what it does, how it is built, and the decisions behind it.

- **User-facing feature detail** (every option, screen by screen) is in [`README.md`](README.md). This document gives the rules the code must keep, and the reasons for them.
- **The data model** is defined by [`server/prisma/schema.prisma`](server/prisma/schema.prisma). Section 4 summarises it; if the two disagree, the schema is correct.
- **Working conventions** for contributors are in [`CLAUDE.md`](CLAUDE.md).
- **Proposals** that are not built yet are in [`docs/proposals/`](docs/proposals/). Design documents of delivered features are in [`docs/archive/`](docs/archive/).

Update this file in the same change as any module, rule or decision it describes. The French specification and implementation plans this file replaces are still in the git history (removed in the change that closed issue 7).

---

## Contents

1. [Purpose](#1-purpose)
2. [Principles](#2-principles)
3. [Architecture](#3-architecture)
4. [Data model](#4-data-model)
5. [Authentication and outbound calls](#5-authentication-and-outbound-calls)
6. [Modules](#6-modules)
7. [API surface](#7-api-surface)
8. [Security](#8-security)
9. [Delivery and configuration](#9-delivery-and-configuration)
10. [Known limits](#10-known-limits)
11. [Design decisions](#11-design-decisions)

---

## 1. Purpose

Identity Hub is a **local, single-user workbench** for identity-governance (IAM / IGA) consultants and administrators. It brings together, in one tool:

- the configuration of the identity platforms you work with: SailPoint ISC, Saviynt EIC, or any REST platform;
- the execution of their APIs;
- the supervision and comparison of each client's tenants;
- the documentation that goes with them: procedures and flow matrices.

You don't need to write scripts, and no data leaves the computer except the API calls you make to your own tenants.

## 2. Principles

1. **Local and trusted.** There is no login and no user model. The server listens on loopback by default. Only third-party secrets are protected (encrypted at rest); the tool itself is not.
2. **Describe once, reuse everywhere.** An authentication method, a solution (platform type) and its API catalog are each described once. Every client environment of that solution reuses them.
3. **Every platform call goes through the API catalog.** Features never call a platform directly. They use catalog requests or *capabilities* (named output contracts), so every call can be seen, fixed and shared.
4. **Secrets never travel.** Credentials, `MASTER_KEY` and API keys are never:
   - returned to the browser;
   - logged;
   - exported in a package;
   - passed to a CLI;
   - reachable from a catalog template.
5. **Nothing from a tenant is stored.** API responses, supervision results, comparisons, identity values and bulk files are held in memory only. The one exception is the comparator's undo snapshots of the objects it changed (section 6.7).
6. **The user owns the configuration.** Capabilities, requests, dashboards and comparator types are all editable and deletable. Kits and packs only seed them, and updating a kit never touches the user's own calls.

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
docs/       Mock-ups, delivered design documents, proposals
```

- **One process, one port in production.** The server serves both the built client and the API under `/api`. In development, Vite on port 5173 proxies to the API on port 3000.
- **Third-party calls are made by the server**, never by the browser (section 5).
- **Migrations run through our own runner** (`server/src/lib/migrate.ts`) in both delivery modes. It replays Prisma's generated SQL and fills `_prisma_migrations` in Prisma's exact format, so the `prisma` CLI stays a dev dependency.
- **i18n is client-side only.** English and French resources live in `client/src/i18n/locales/`. The server sends console messages as an i18n key plus non-sensitive parameters. Every user-facing string exists in both languages.
- **Search is client-side.** It filters data already cached by TanStack Query; there is no search endpoint.
- **Routes are code-split.** Each page loads on demand, and `elkjs` loads only when a diagram is opened.
- **Interface preferences** are stored in `localStorage`; they are UI preferences, not business data. In the portable exe they follow the `data/` folder. They cover:
  - language, theme and zoom;
  - home shortcuts and Toolbox favourites;
  - whether the welcome screen and the tour have been done;
  - the active client.

## 4. Data model

The database is SQLite, accessed through Prisma. Column names are snake_case. Field and model names are in English (renamed from the original French names in the `english_data_model` migration). JSON values are stored as `String` columns (a SQLite constraint).

| Entity | Purpose | Key fields and relations |
|---|---|---|
| `Client` | A customer | `name`, `logo?`, `description?` |
| `AuthMethod` | Reusable authentication recipe | `name`, `definition` (JSON, section 5) |
| `Solution` | A platform type | `name`, `logo?`, `formatUrlTenant`, `formatUrlApi` (templates with `{tenant}` and `{demo}`), `authMethodId` (restrict), `visualizer?` |
| `Environment` | One tenant of a solution for a client | `clientId`, `solutionId` (both restrict), `classification`, `tenantName`, `active`, `demoTenant`, `comparatorValues` |
| `Credential` | Encrypted secrets of one environment (optional) | `environmentId` (unique, cascade), `values` (AES-256-GCM), `updatedAt` |
| `AppSettings` | Singleton (`id = "default"`) | `primaryColor`, `logo?`, `uiContrast` (`flat` / `soft` / `strong`), `confirmMethods`, `maxIterationItems` (0 = no cap), `defaultPageSize`, `supervisionConcurrency`, `bulkConcurrency`, `packRegistryUrl?` |
| `ApiCapability` | Named output contract, e.g. `sources.list` | `key` (unique, `a-z0-9._-`), `label`, `kind`, `contract` (`{ fields: [{ key, type, required }] }`) |
| `ApiRequestFolder` | Catalog folder tree per solution | `solutionId`, `parentId?`, `name` (unique per parent), `position` |
| `ApiRequest` | One catalog call | `solutionId`, `folderId?`, `capabilityId?`, `method`, `pathTemplate`, `headers`, `queryParams`, `bodyType`, `bodyTemplate?`, `params`, `pagination`, `extraction`, `requiresConfirmation?` (tri-state), `expectedStatus?` |
| `ApiSequence` | A source call, then a call per item | `solutionId`, `capabilityId?`, `steps` |
| `DashboardWidget` | Reusable widget per solution | `type`, `capabilityKey`, `aggregation`, `filter?`, `valueMappings`, `layout`, `severityField?`, `compliance?` |
| `Dashboard` | Ordered selection of widgets | `solutionId`, `name` (unique per solution), `widgetIds` |
| `Procedure` | Markdown runbook per solution | `name` (unique per solution), `content`, `tags` |
| `BulkScenario` | Ordered steps replayed per CSV row (belongs to no solution) | `name` (unique), `steps` |
| `FlowMatrix` | Architecture map per client and classification | `clientId` (cascade), `classification` (unique per client) |
| `Zone` / `System` / `Connection` | Matrix content | zones nest through `parentId` (set null on delete); `System`: `ip?`, `domain?`, `zoneId?`; `Connection`: `sourceId`, `destinationId`, `protocol`, `port` |
| `FlowMatrixTemplate` | Reusable matrix, independent of any client | `name` (unique), `content` (references by name) |
| `ComparatorType` | One comparable object type per solution | list, detail, update, create and delete capabilities; `matchPath`, `idPath`, `ignore`, `resolve`, `secrets`, `protectedPaths`, `parent?`, `referenceLookup?`, `writeEnabled`… |
| `ComparatorSnapshot` | Undo record of one align action | `environmentId`, `typeId`, `objectName`, `action`, `before?`, `applied`, `undoneAt?` |
| `AssistantSettings` | Singleton for the assistant | `provider`, models, CLI paths, `openaiKey?` (encrypted), action switches, `instructions`, web domains |
| `AssistantConversation` / `AssistantMessage` / `AssistantKnowledge` | Assistant history and knowledge base | |
| `ActivityLog` | Journal of write requests | `method`, `route`, `label?`, `status` |
| `InstalledPack` | Version of each installed registry pack | `key`, `name`, `version`, `installedAt` |

### Deleting objects

The rule is **blocked by default, cascade on request**. `DELETE /api/<type>/:id` answers `409` with a count of dependents when other objects depend on the target. The UI then lists what would be destroyed and asks for an explicit confirmation before deleting with cascade. There are two exceptions:

- Zones, systems and connections are drawing elements. They are deleted with a simple confirmation.
- An environment can be **deactivated** (`actif`), which keeps it, or **deleted** together with its credentials. These are two separate actions.

### Duplicating objects

`POST …/:id/duplicate` is available for these objects:

- widget and dashboard;
- request, sequence and capability;
- procedure and matrix template;
- bulk scenario;
- authentication method and solution.

How a copy is made:

- **Name:** `Name (copy)`, then `(copy 2)`, and so on. A capability key becomes `key-copy`.
- **Unsaved changes:** an object with unsaved edits can't be duplicated until it is saved.
- **Capabilities:** a copied request or sequence implements **no capability**. Otherwise it could silently become the source of the dashboards when the original is deleted.
- **Dashboards:** a copied widget belongs to no dashboard.
- **Solutions:** the user chooses whether the copy shares the original's authentication method or gets its own copy of it.
- **Not duplicable:** clients and environments, because they hold client data and credentials.

## 5. Authentication and outbound calls

### Authentication methods

`AuthMethod.definition` is validated by `server/src/schemas/authDefinition.schema.ts`. Every definition declares the credential fields (`champs`) that the environment form asks for; fields marked `secret` are never shown back in clear (`••••1234`). The definition then uses one of three modes:

| Mode | Behaviour |
|---|---|
| `token_request` | A fully configurable token call: method, path, headers, a body template (`none`, `json` or `form_urlencoded`), the token and its expiry read from response paths, and injection into a header or query parameter. Covers OAuth2 client credentials and JSON logins (ISC, Saviynt). Tokens are cached in memory per environment, with a 30-second safety margin before expiry. |
| `basic` | `Authorization: Basic`, built from two fields. |
| `custom` | One or more headers or query parameters filled from the fields. |

Template values are escaped for their context (JSON or form-urlencoded), so a secret containing `"`, `&` or `=` can't break the request.

### The outbound call pipeline

Every outbound call shares one execution context (`loadEnvironnementExecutionContext`) and one HTTP client (`services/httpClient.ts`). That covers catalog requests, sequences, dashboards, health checks, the comparator, bulk operations and the visualizers. For each call, the pipeline:

1. resolves the URL from `Solution.formatUrlApi`, `Environment.tenantName` and the `{demo}` marker;
2. decrypts the environment's credential, and fails explicitly if there is none (for example, an imported environment);
3. gets or refreshes the token, or builds the auth headers;
4. **follows redirects itself.**
   - To the same origin, the request is replayed as it was.
   - To another origin, only `accept`, `accept-language` and `user-agent` are kept, so a custom header such as `X-API-Key` never reaches a third party.
   - At most 5 redirects are followed;
5. applies a single timeout to the whole chain (`PROXY_TIMEOUT_MS`, default 30 s). A timeout returns `504`; a network error returns `502`;
6. relays the platform's status and body as they are, and logs sanitised steps only: method, URL, status and duration.

There is no generic proxy route. Every call is a catalog request with its confirmation gate.

### Health check

- **What it checks:** authentication always (for `token_request`, getting a token proves both connectivity and credentials), then an optional API probe.
- **Which probe:** the request carrying the `health.probe` capability on the solution. Failing that, the method's legacy `health_check` (deprecated, migrated to `health.probe` requests at start-up). Otherwise the environment is `unverified`.
- **Statuses:** `ok`, `auth_failed`, `unreachable`, `unverified`, `error`.
- **Endpoints:** `POST /api/environments/:id/healthcheck` and `POST /api/healthcheck` (every active environment, optionally `?clientId=`).
- A probe that needs confirmation is never run in the background. It reports an error that asks the user to set the request to "never ask".

## 6. Modules

### 6.1 Clients & environments

- Creating a client opens its page. The client's own details are edited in a dialog.
- **Environments** are created and edited in a dialog. **Create and test** authenticates before anything is written. If it succeeds, the dialog offers to run a supervision straight away (`/supervision?clientId=…&environnementId=…&autorun=1`).
- **Demo tenants:** when a solution's URL templates contain `{demo}`, an environment's *demo tenant* switch replaces it with `-demo` for every call.
- The **active client**, chosen in the top bar, filters Home, Supervision, Bulk operations and the visualizers.
- A dialog that holds unsaved input asks before it closes on an outside click or `Esc`.

### 6.2 Solutions, kits and packs

- **Platform kits** are built in (`server/src/services/kits/definitions.ts`, served at `/api/kits`). A kit sets up SailPoint ISC or Saviynt EIC in one action. It creates:
  - the authentication method and the solution;
  - every catalog call its features use, in named folders, with calls used by several features in *Shared calls*;
  - the comparator types.
- Re-running a kit only adds what is missing. **Update** rewrites the calls the kit placed, but never the user's own calls.
- **Registry packs** (`/api/packs`; the registry URL is in settings) are configuration packages installed through import. `InstalledPack` keeps their versions.

### 6.3 API catalog

- **Requests belong to a solution, never to an environment.** The environment is only the execution context, injected at run time, so the same request can run on two tenants.
- **Organisation:** folders nest to any depth (`parentId`). A name is unique within its parent folder. Loops are refused. Deleting a folder moves its content up one level, never deleting it with the folder. Requests, sequences and folders are reordered by drag and drop; moving an item to another folder saves the move and the new order in one transaction.
- **Templates** resolve against `inputs` (the declared parameters) and `env` (`tenant`, `classification`, `clientNom`, `solutionNom`), and nothing else. A reference to an unknown key fails. **Credentials are mechanically out of reach of any template.** The same check runs on package import.
- **Body:** `form_urlencoded` bodies are edited as key/value pairs, never as free text, because a stray newline would become data.
- **`file` parameters** take a file supplied at run time, which is never stored. The total size is limited to 50 MB.
- **Pagination modes:** `none`, `offset_limit` (in the query or in the JSON body) and `next_link`/token. The cap is `maxIterationItems`; a truncated result is flagged. **Extraction** is `{ rootPath, mapping }` with dotted paths; `items[].field` reaches into lists of objects.
- **Rate limits:** on `429`, every catalog call waits and retries the page up to 3 times (1 s, 3 s, 8 s).
- **Confirmation** is a setting, not a property of the HTTP method. `AppSettings.confirmMethods` holds the global list (POST, PUT, PATCH, DELETE by default), and `requiresConfirmation` overrides it per request in either direction. It applies wherever a capability is used: `runCapability` returns `confirmationRequired` without sending anything, and the interactive screens answer `428` with what needs confirming. One confirmation covers one action: a comparison, a dashboard run or a bulk run.
- **Capabilities** decouple features from requests. A feature asks for a key such as `sources.list`, and the resolver finds each solution's implementation. Saving an extraction mapping requires every required field of the contract. A solution that doesn't implement a capability is shown as *not covered*, never as an error. Field detection (`POST /api/api-catalog/detect-fields`) runs one real call and keeps only field names and types, never values.
- **Sequences** compose existing requests. A source step produces rows, and the iteration steps replay their request once per row, binding a field to a declared parameter (`inputBindings: { param, fromPath }`).
- **Runs are never stored.** The last status is kept in memory, and the call is logged to the activity console.
- **Postman import** (v2.0 and v2.1, 10 MB maximum) is converted in the browser (`client/src/lib/apiCatalog/postman.ts`). The decisions it follows:
  - It creates requests, not capabilities.
  - A request whose name already exists in the solution is renamed (qualified by its folder), and the rename is announced before import.
  - The values of Postman variables are never imported, nor are tokens, auth headers or clear-text passwords. `{{variables}}` become declared parameters.
  - Grouping under a folder named after the collection is selected by default.
  - Postman folder descriptions are ignored, and a message says so.

### 6.4 Bulk operations

- A **scenario** is an ordered list of steps. It belongs to no solution. Each step has:
  - a **target**: a request, a sequence or a capability key (a capability step can pin its solution);
  - **mappings**: CSV column → declared parameter, written out explicitly (names don't need to match);
  - **outputs**: alias ← response path, for later steps to use;
  - **onError**: `stopRow` (the default) or `continue`.
- Within a row, steps run in order. Rows are independent and run in parallel, with the number in flight set by `bulkConcurrency` (1–16, default 4). The run uses async I/O, never threads.
- **A run takes at most one environment per solution.** Running the same file on another tenant is a second, explicit run.
- **The CSV never leaves the browser.** It is parsed in the page (`papaparse`). Only the rows kept are sent when the run starts, and they are released when it ends. A scenario that reads no column needs no file and runs once. Files for `file` parameters are attached at launch: 50 MB in total, one per row or one shared by every row.
- **Validation is done by the server** (`POST /api/bulk-operations/plan`) and repeated at launch. The run is blocked when:
  - a required parameter is fed neither by a column, nor by an earlier step's output, nor by a fixed value;
  - a column the scenario uses is missing from the file;
  - a step's solution has no environment in the run;
  - a capability could be served by several solutions in the run.
- **Safeguards:**
  - The preview resolves each row into its exact method, URL and body. Headers are shown by name only.
  - In simulate mode nothing is sent; values that only a real run would produce are shown as `«alias»`.
  - One confirmation names the methods, the row count and every tenant.
  - A pilot run can be limited to the first N rows.
  - A circuit breaker stops the run after repeated failures.
  - The run can be cancelled.
- **Memoisation:** a safe step (`GET`/`HEAD`) is called once per distinct set of inputs, per tenant. The call in flight is memoised, not just its result, so rows running in parallel join it.
- On `429`, the run slows down (waits of 1 s, 3 s and 8 s); after that, the row fails.
- **Progress** is streamed with server-sent events (`/runs/:runId/events`).
- To resume a run, the user downloads the failed rows as a CSV and runs that file again. Results and failures download as CSV. Cells starting with `=`, `+`, `-` or `@` are neutralised.
- Out of scope: per-step conditions or branches, scheduling, automatic resume, and two tenants of one solution in one run.

### 6.5 Dashboards & supervision

- A **widget** is a catalog object of a solution, reusable across several dashboards. A **dashboard** is an ordered selection of widgets. Widgets consume a capability key, never a request id.
- **Types × aggregations:** `stat`, `gauge`, `pie`, `bar` and `table`, combined with `count`, `countBy`, `sum`, `ratio` and `raw`. The schema checks that the combination is compatible.
- **Filters** are combined with `all` or `any`. There are 15 operators:
  - 10 value operators;
  - 5 explicit date operators (`date_before`, `date_after`, `date_on_or_before`, `date_on_or_after`, `date_on`).

  `gt` and `lt` stay numeric, so existing widgets never change result.
  - **Date formats:** `auto`, `dmy`, `mdy`, `ymd`, `unix_s` and `unix_ms`. ISO 8601 is always accepted. In `auto`, an ambiguous day/month date is refused rather than guessed.
  - **References:** `today`, `now` or a literal date, plus offsets such as `today - 30d` or `now - 12h` (units `min`, `h`, `d`, `w`, `mo`, `y`; months and years are calendar months and years). Dates are compared in local time; a day reference compares calendar days.
  - **List criteria** (`kind: "list"`, with *at least one*, *all* or *none*) evaluate their sub-criteria on the **same** item of the list.
- **Value mappings** (`"1"` → *OK*, with a colour role) apply at display time only. The extracted data is never rewritten. The role is the value's severity, stored in `couleur`: `good`, `neutral`, `warning`, `serious` or `critical`.
- **Assistant and widgets**: the assistant sees each widget's full definition (aggregation, filter, value mappings with their severity, `severityField`, compliance, layout). An update it proposes keeps every field it doesn't send, and a property no schema knows is rejected rather than dropped. Its system prompt sets a working order: inventory of existing objects, reuse over creation, web search only for what the catalog doesn't answer, minimal changes. A change to the output of a request, sequence or capability that a kit feature reads (identity model, comparator, schedules) or a comparator type uses is flagged as critical on the card (`impact.service`) and is never applied in automatic mode.
- **Compliance:** `stat`, `gauge` and `table` widgets can have a direction and two thresholds (good, warning, critical), evaluated on the server. A ratio of a zero total gives no verdict.
- **Calls are shared:** all the capability keys of a run are de-duplicated, then called in parallel up to `supervisionConcurrency` (1–16, default 4). The confirmation gate is checked before any call is sent.
- **Supervision** runs every dashboard of the environment's solution. The last result stays **in memory only**, never in `localStorage` or `sessionStorage`, and is cleared when the app quits. Refreshing a widget re-runs its **source** and updates every widget fed by it.
- **Rendering:** hand-written SVG and CSS, with no chart dependency. Categorical palettes are capped at 4 hues, and the rest is grouped as *Other*.
- **Export:** a dashboard is selected explicitly. It takes its solution and the capabilities it uses with it, but not that solution's catalog.

### 6.6 Visualizers

- **SailPoint ISC identity model.** The visualizer shows lineage: source attributes → identity profile mappings → transforms and rules → identity attributes → provisioning. It can also:
  - show real identity values along the lineage;
  - scan a profile (200 to 5,000 identities);
  - export the drifts to Excel or CSV;
  - start ISC attribute synchronization for one identity, or from a scan for the identities that don't match on the attributes you pick (all of them, or a batch you tick).

  Rules it keeps:
  - All 15 of its calls come from the catalog.
  - The model is built on the server and kept in memory per environment.
  - Identity values are read for the screen only: never stored, logged or sent to the assistant.
  - It is read-only towards the tenant, except attribute synchronization: `POST /api/visualizers/isc/identities/sync` (`identityIds`, `confirmed: true`) calls `isc.identities.synchronizeAttributes` once per identity (`POST /identities/v1/{identityId}/synchronize-attributes`, experimental header), with the supervision concurrency, and returns one result per identity — a failure carries ISC's reason and tracking ID and doesn't stop the others. Only target columns count: an identity-vs-origin gap needs an identity refresh, not a sync.
  - Verify with ISC: `POST /api/visualizers/isc/identities/:id/preview` (`environmentId`, optional `profileId`) calls `isc.identityProfiles.identityPreview` (`POST /identity-profiles/v1/identity-preview`, non-persisted) with the profile's mappings that the preview accepts (accountAttribute, reference, rule), and returns per attribute a verdict — agree, disagree, iscOnly, iscError, notPreviewable, missing — with ISC's value and whether the identity already holds it.

  Its design document is [`docs/archive/isc-identity-visualizer-SPEC.md`](docs/archive/isc-identity-visualizer-SPEC.md).
- **Background schedules** (ISC and Saviynt). A weekly agenda of aggregations, workflows, searches, campaigns and job triggers, with graded overlaps and time-zone handling. It exports to Excel: the *Agenda* sheet laid out like the screen, plus a list.
  - Saviynt has no API for job triggers, so they are read through one standard SQL analytics control, *IdentityHub - Job schedules*.
  - Cron rules understood: Quartz, Unix, and ISC structured schedules.

### 6.7 Environment comparator

- It compares two environments of the same solution, read live through the catalog. It shows:
  - an inventory of every configured type: identical, different, only on the left, only on the right;
  - a field-by-field or side-by-side diff;
  - a refresh per type.

  The last comparison is kept while the app is open.
- **Progressive results:** `POST /api/comparator/inventory` with `stream: true` answers in NDJSON — `start` (the types, `pending`), one `type` event per type once it is read and compared, then `done` (or `error`). The page shows each type as it arrives; a stream cut before `done` marks the remaining types as interrupted. Types are read 3 at a time at most (bounded by the supervision concurrency); the work is network-bound, so it runs on Node's event loop, without worker threads.
- **Pairing:** objects are paired by name, then by a looser name, then by hand. References (owner, source, ids in lists…) are compared by name, so tenant-specific ids don't show up as differences.
- **Ignore formatting** (on by default) normalises JSON without reinterpreting it (section 11), and also compares JSON held inside text fields. **Environment values** name the settings that differ by design.
- **Align** can copy fields, create an object, or delete one that exists on one side only. It shows the exact request first, and asks for confirmation for production targets and for every deletion. Secrets and protected paths are never written. Each write leaves a `ComparatorSnapshot` that can be undone.
- **Configured per solution (*Object types*):** list, detail, update, create and delete calls, an optional parent, and reference lookups. The starter packs for ISC and Saviynt come from the platform kits; only the pack that matches the solution's platform is offered.
- **Errors** show the status and the platform's own message (Saviynt `msg`, ISC `messages`), including Saviynt errors returned with HTTP 200. A partial read is flagged.

### 6.8 Procedures & flow matrices

- **Procedures** are Markdown, one set per solution.
  - Tags are free text: they are normalised (spaces trimmed, case-insensitive de-duplication) and auto-completed from the tags already in use.
  - There are three editing modes: edit, side by side and preview.
  - Rendering is **always sanitised** (`marked` + `DOMPurify` in `MarkdownView`), because a procedure can arrive in an imported package.
  - Printing renders the procedure in an off-screen A4 iframe (`lib/printDocument.ts`).
- **Flow matrices** are kept per client and classification.
  - **Content:** zones nest through `parentId` (loops are refused). A connection links two different systems of the same matrix.
  - **Diagram:** laid out automatically by ELK, with the whole tree and orthogonal routing. The ELK route is reused as it is, so no link crosses a box. Labels are drawn above the nodes.
  - **Colours:** a connection's colour is derived from a hash of its protocol name, never chosen.
  - **Editing:** clicking a system or a label edits it; dragging from one system to another creates a connection.
  - **Excel export and import:** three sheets (Zones, Systems, Connections), with cross-references by name. An import replaces the whole matrix.
  - **Matrix templates** are independent of any client. A template can be built from scratch or saved from a matrix, and can be applied to a matrix. Templates have the same Excel and editing features; renaming a zone or a system updates the references to it.

### 6.9 Toolbox

- The Toolbox is an **independent area**: its data is not linked to clients, solutions or credentials. Processing happens **in the browser**, with no backend endpoint and nothing persisted. There is one exception: the *API call* source of the comparator and of data quality runs a capability through the server, with the usual confirmation gate.
- **Common input and output:** paste text or drop a file (20 MB maximum, BOM removed); copy the result or download it.
- **Tools:**
  - **Formatter** (JSON / XML): beautify, minify and auto-fix. XML keeps the order of elements, attributes and comments.
  - **Converter** (JSON / XML → CSV): nested objects become dotted columns, and nested arrays become indexed columns. The headers are the union of all keys.
  - **JSONPath tester:** standard JSONPath (`jsonpath-plus`). A permanent banner explains that this is **not** the dotted-path language the catalog uses (`server/src/lib/objectPath.ts`).
  - **Data quality:** de-duplication by Levenshtein similarity, on one column at a time (default threshold 85 %). Groups are built as connected components with union-find, so A~B~C can group A with C. The calculation runs in a Web Worker and asks for confirmation above 3,000 distinct values. Every substituted value keeps its original form.
  - **Compare:** each side is pasted, a file, or an API call. *Structured* mode compares JSON key by key; *text* mode is a side-by-side line diff with character highlights. Common leading and trailing lines are trimmed before the LCS, and above 250,000 cells the diff falls back to whole-line marking. *Ignore patterns* (regular expressions, one per line) are masked line by line on both sides before comparing: in text mode the lines keep their original text on screen, and in structured mode a value that differs only in a masked part counts as identical. An invalid pattern is skipped and named.
  - **Branding generator:** removes a logo's background and trims it, in the browser.

### 6.10 Assistant

- A chat panel is available on every screen (`Ctrl + J`). There are three providers:
  - **Claude**, through the Claude Code CLI;
  - **ChatGPT**, through the Codex CLI;
  - **OpenAI**, with an API key that is stored encrypted and never returned to the browser.
- Each message carries a summary of the configuration (never credentials) and the knowledge base. For the two CLI providers, nothing secret is passed to the CLI.
- The assistant can ask for full object definitions with an `ih-read` block (up to 10 objects, read from the database only). The server answers it and runs the model once more within the same message (`reading.service`). The object the open screen shows (solution, authentication method, client, environment, flow matrix, matrix template, or the request or sequence selected in the API catalog, kept in the URL) is sent in full with each message.
- Changes are proposed as action cards (**Propose → Apply**) and validated like the UI's own forms. Besides create, update, discover and delete, a `duplicate` action calls the object's duplicate route; a later `update` in the same batch can target the copy with `"id": "$ref:<ref>"`. A creation that looks like an existing object (same request method and path, same capability key, same name, identical widget) carries a warning on the card. These options are each off by default:
  - auto-apply;
  - deletions, shown with their dependents;
  - web documentation lookups, restricted to an allow-list of domains.

### 6.11 Settings, import/export, navigation

- **Settings** has three parts:
  - **General:** appearance (primary colour, contrast, logo) and execution (confirmation methods, item cap, rows per page, the two concurrency settings), with a reset.
  - **Assistant.**
  - **Import / Export.**

  The colours are applied at run time through CSS variables. The text drawn on the primary colour switches between light and dark to keep its contrast.
- **Import / Export** packages are JSON envelopes (`format: "identityhub-package"`, `formatVersion` 17). Packages from version 16 and older use French key names (`nom`, `environnements`…); they are converted to the English names when read. They hold configuration only, **never credentials**; environments travel as skeletons.
  - **Export:** objects are added to a cart, and their dependencies are added automatically. Selecting a solution brings its catalog and procedures.
  - **Import:** shows a preview. Each conflict is skipped, replaced or duplicated (`(import)`, `(import 2)`…). The import is applied in one transaction.
  - **Format changes:** a change that an older exe would silently misread increases `formatVersion`, so that the older exe refuses the package instead.
- **Navigation:**
  - Single-page app with a permanent sidebar in three sections: Work, Explore and Configuration.
  - Breadcrumbs, and a display menu for theme, language and zoom.
  - The search palette opens with `Ctrl K` or `/`.
  - Zoom changes the base font size, from 50 % to 200 %.
- **Tables** sort by column (`useTableSort`) on the displayed value, with a locale-aware, numeric-aware comparison. They are not sortable where order is meaningful: sequence steps and the comparator's paired values.
- **Help:** the guide is Markdown in English and French (`client/src/content/guide/`). Each section starts with `<!-- guide: id=…; route=…; tour=… -->` and a summary sentence. That sentence also feeds the home cards and the quick tour, which is offered once after the welcome screen and never forced.
- The collapsible **activity console** logs sanitised steps of every call.

## 7. API surface

All routes are under `/api` (`server/src/app.ts`):

| Area | Mounts |
|---|---|
| Core | `clients`, `solutions`, `environnements`, `auth-methods`, `settings`, `uploads`, `home`, `healthcheck` |
| Catalog | `api-catalog` (folders, requests, sequences, capabilities, runs, field detection) |
| Features | `dashboards`, `dashboard-widgets`, `procedures`, `bulk-operations`, `comparator`, `visualizers` |
| Flow matrices | `flow-matrices`, `flow-matrix-templates`, `zones`, `systemes`, `connexions` |
| Platform setup | `kits`, `packs` |
| Sharing | export / import |
| Assistant | `assistant` |

Request bodies are validated with zod at the route boundary. Write requests are recorded in `ActivityLog`.

## 8. Security

- **Credentials** are encrypted with AES-256-GCM under `MASTER_KEY` (64 hex characters). If the key is lost, the stored credentials can no longer be read.
- **Request guard** (`server/src/middleware/requestGuard.ts`) runs in front of every route (API, files, SPA):
  - The `Host` header must be `localhost`, `127.0.0.1`, `::1` or listed in `ALLOWED_HOSTS`. This blocks DNS rebinding.
  - On writes, `Origin` must be the server's own origin, and `Sec-Fetch-Site: cross-site` is refused. This blocks CSRF from forms and multipart uploads.
  - When `HOST` is not loopback, the server refuses to start without an `ACCESS_TOKEN` (at least 32 characters). The token is accepted:
    - once in `?access_token=`, which sets an `HttpOnly; SameSite=Strict` cookie and removes the token from the URL;
    - or as `Authorization: Bearer`.

    It is compared in constant time. The portable exe listens on `127.0.0.1` and needs no token.
- **Content-Security-Policy:** `default-src 'self'`. Inline scripts are allowed by `sha256` hashes, computed at start-up from the file actually served.
- **Uploads** are served with `default-src 'none'; sandbox`, `Content-Disposition: attachment` and `nosniff`, so an SVG can't run scripts.
- **Markdown** from procedures and the guide is sanitised (section 6.8).
- **Electron:**
  - Only `http`, `https` and `mailto` links open, and only in the system browser.
  - The window never navigates away from the app.
  - Permission requests are denied.
- **Dependency hygiene:** a dependency is judged by what it actually runs on the user's machine, not by the advisory's label.
  - `npm audit` is kept at 0 for `client/` and `server/`.
  - The remaining root advisories come only from build-time Electron tooling; the README gives the details.
  - The shadcn theme CSS is vendored rather than installed.

## 9. Delivery and configuration

| Variable | Default | Meaning |
|---|---|---|
| `PORT` | `3000` | HTTP port |
| `HOST` | `127.0.0.1` | Listen address. Anything other than loopback requires `ACCESS_TOKEN` |
| `ACCESS_TOKEN` | — | At least 32 characters; required off loopback |
| `ALLOWED_HOSTS` | — | Extra accepted host names, comma-separated |
| `MASTER_KEY` | — | 64 hex characters; encrypts credentials and the OpenAI key |
| `DATABASE_URL` | — (required) | SQLite file, e.g. `file:../data/app.db` |
| `UPLOAD_DIR` | `./data/uploads` | Logos and other uploads |
| `PROXY_TIMEOUT_MS` | `30000` | Timeout of an outbound call, redirects included |

- **Docker:** a single multi-stage image. Data lives in `/data`, and migrations run at start-up.
- **Portable exe** (`npm run build:exe`, Electron with the `portable` target):
  - **Data folder:** a `data/` folder next to the exe holds `app.db`, `uploads/`, `master.key` (generated at first launch) and `app-profile/` (the Electron profile, so nothing is written to `%APPDATA%`).
  - **Port:** fixed at `127.0.0.1:47823`, so the origin (and with it `localStorage`) stays stable. If the port is taken, the app falls back to a free one.
  - **Single instance:** a single-instance lock protects the SQLite file. The folder is checked for write access at start-up, with a clear message if it is read-only (for example under *Program Files*).
  - **Packaging:** `asar` is used, with the native modules unpacked, and Chromium locales are trimmed to `en-US` and `fr`. The HTTP cache is capped at 32 MB and cleared at start-up; `localStorage` is never cleared.
  - **Signing:** the exe is not code-signed, so SmartScreen may warn about it.
- **Checks before each commit:**
  - client: `npx tsc -b`, `npm run lint`, `npm test`, `npm run build`;
  - server: `npx tsc --noEmit -p .`, `npm test`.

## 10. Known limits

- **Users:** single user, with no roles. Every call is made with the environment's credentials.
- **Languages:** English and French only. Adding a language means adding a JSON locale and translating the guide.
- **Catalog:** no history of runs. The comparator compares two environments at one moment, never two moments of the same environment.
- **Date filters:** they only filter. There is no aggregation over time, and two-digit years and month names are not recognised.
- **Toolbox:** de-duplication works on one column at a time, with no composite key, and nothing is kept between sessions. Files are limited to 20 MB, with no streaming.
- **Flow matrices:** nodes can't be placed by hand, and there are no connections between clients.
- **Tokens:** cached in process memory, so a restart asks for a new one.

## 11. Design decisions

These decisions are still in force.

- **No application login.** It is a trusted local tool; only third-party secrets are protected.
- **`AuthMethod` is a reusable catalogue entry**, not embedded in each solution, so several similar solutions can share one. `token_request` is fully configurable, which also covers non-standard flows.
- **Logos are uploaded files**, not base64 in the database and not external URLs. Avatars use `object-contain` and fall back to initials.
- **Proxy passthrough:** the platform's status and body are relayed as they are.
- **Requests belong to solutions, and features depend on capabilities.** Neither the comparator nor the health check references a request id.
- **The template context has no credentials.** This is a security guarantee, not a style choice.
- **No built-in or locked capabilities.** Defaults are seeded once, and from then on the user owns them.
- **Confirmation is a setting**, because many APIs use POST just to read (for example ISC search).
- **No run history.** The same reasoning as the token cache: a local tool shouldn't store API responses that may be sensitive.
- **Bulk operations:**
  - Scenarios belong to no solution, so one row can span two platforms.
  - The run asks for the client first and the file last.
  - Columns are mapped to parameters explicitly.
  - Steps are an ordered list rather than a graph editor.
  - The CSV is read in the browser.
  - Resuming a run goes through the downloadable CSV of failures.
- **Supervision results live in memory**, because they hold client tenant data. A refresh re-runs a source, not a widget. Parallel calls are bounded and use no threads, because the time is spent waiting on the network.
- **Dates use explicit operators, never guess an ambiguous date, and use local time.**
- **JSON is normalised without being reinterpreted.** Re-printing the original tokens guarantees that only whitespace is ignored: a `parse`/`stringify` round trip would merge duplicate keys and round numbers.
- **Flow matrix:**
  - The layout is automatic only.
  - Nesting uses a self-referencing `parentId`, not path strings.
  - The ELK route is reused as computed.
  - The colour comes from the protocol.
  - An Excel import replaces the whole matrix: the workbook *is* the matrix, unlike a package, which is merged.
- **Zoom uses the base font size**, not CSS `zoom`, so popups stay anchored.
- **Motion uses shared tokens:** three durations (`--motion-fast` 120 ms for menus and overlays, `--motion-base` 180 ms for panels and page entry, `--motion-slow` 260 ms for large moves) and one curve (`ease-standard`). Transitions name the properties they animate, never `transition-all`. A page entry animates on a change of page, not on a change of tab within a section (`pageTransitionKey`), and the loading placeholder appears only after 200 ms. Everything is switched off by the system's *reduce motion* setting.
- **Motion confirms, it doesn't decorate.**
  - The active tab, section tab and segmented choice are each shown by one indicator that slides from the previous item (`Tabs.Indicator`, `useSlidingIndicator`). A section tab bar is remounted with each page, so it only reuses the previous position when the old bar was removed less than 500 ms earlier.
  - A health status that arrives or changes pops in. A dashboard value that changes after a refresh is briefly highlighted (`ih-highlight`, 1.2 s). Neither animates on first display (`useChangePulse`).
  - Editors that stay open after saving show *✓ Saved* on their button for 1.5 s after a successful update (`SaveButton`).
  - Lists of cards and rows (Home environments and workspace counters, Clients, Supervision widgets) rise in one after another, 30 ms apart and capped at the ninth item (`ih-stagger`). This plays only when an item mounts, so a refresh replays nothing.
  - A row dropped by drag and drop is briefly highlighted (`ih-highlight`). The Settings save bar slides up when it appears. The flow-matrix diagram fades in after each layout: the nodes don't glide, because the routed edges can't be interpolated.
- **Dropdowns always open downwards** and support a *contains* search (`SearchableSelect`). Grid children in dialogs can shrink (`min-w-0`), so a long label can't overflow.
- **The guide's Markdown is the single source** for help, home and the tour. The tour is built in-house, without a dependency.
- **Platform calls go only through the catalog**, so kits can install, update and de-duplicate them, and the user can see every call.
- **Console messages are an i18n key plus parameters**, because the server doesn't know the user's language.
