<p align="center">
  <img src="client/src/assets/app-logo.png" alt="" width="96">
</p>

<h1 align="center">Identity Hub</h1>

<p align="center">
  <b>One local workbench for identity-governance consultants.</b><br>
  Configure SailPoint ISC, Saviynt and any REST platform, run their APIs, and supervise every client tenant —<br>
  without scripts, and without your data leaving your computer.
</p>

<p align="center">
  <a href="#quick-start">Quick start</a> ·
  <a href="#features">Features</a> ·
  <a href="SPECIFICATION.md">Specification</a> ·
  <a href="GUIDE-BETA.md">Beta guide (FR)</a> ·
  <a href="../../issues">Issues</a>
</p>

<p align="center">
  <img src="docs/screenshots/home.png" alt="Identity Hub home page: the active client's environments with their health, shortcuts and workspace counts" width="900">
</p>

---

> **No account, no remote server.** The application runs on your machine; credentials are encrypted at rest with a key stored next to your data.

> 🧪 **Beta testers** — start with the [**beta guide**](GUIDE-BETA.md) (in French): install, first steps, and how to file a request. Requests go through the repository's [Issues](../../issues) tab.

## Why

Supporting several clients on several identity platforms usually means juggling Postman collections, ad-hoc scripts, spreadsheets and scattered notes. Identity Hub replaces that with one consistent workspace:

| Instead of… | Identity Hub gives you… |
|---|---|
| a Postman collection per platform and per client | **one API catalog per platform**, reused by every client environment |
| scripts to replay a CSV against an API | **bulk operations** with simulation, a pilot run and a circuit breaker |
| logging into each tenant to check it | **dashboards** that check health and compliance in one click |
| exporting two tenants to diff them by hand | an **environment comparator** that can also align them |
| runbooks and network diagrams in a shared drive | **procedures** and **flow matrices** next to the environments |

## Quick start

| You want to… | Do this |
|---|---|
| **Try it on Windows** | Download `IdentityHub-Portable-<version>.exe`, put it in a writable folder and double-click it — see the [beta guide](GUIDE-BETA.md). |
| **Run it on a server** | `docker build -t identity-hub .` then run it as shown in [Docker](#docker). |
| **Develop** | `npm run setup` (installs everything and creates the encryption key) then `npm run dev` — see [Getting started](#getting-started-development). |

On first launch, a welcome screen lets you pick your language and theme, and a **platform kit** sets up SailPoint ISC or Saviynt in one click.

## Features

### Clients & environments

Every client, its tenants per platform and their health, with credentials encrypted at rest.

<details>
<summary>Details</summary>

- Client cards list each client's environments with their last health check and shortcuts to **run supervision** or **open the identity visualizer** of their solution.
- Clients with their environments (one tenant per platform), classification (production, test…) and encrypted credentials.
- **Create and test**: authentication is checked before anything is saved; a successful test offers to run a health check straight away.
- Health checks per environment, with results in a collapsible **activity console**.
- Demo tenants (`-demo` URLs) supported per solution.
- An environment can be **deactivated** (set aside, nothing lost) or **deleted** for good along with its credentials.

</details>

### Platforms: solutions & authentication methods

Describe how a platform authenticates once — or set up SailPoint ISC / Saviynt in one click with a platform kit.

<details>
<summary>Details</summary>

- **Authentication methods** described declaratively: token exchange (OAuth2-style or JSON login), Basic, or custom headers — secrets never shown back in clear.
- **Solutions** (platform types) with URL templates (`{tenant}`, `{demo}`).
- **Platform kits** (SailPoint ISC, Saviynt EIC): one action sets a platform up — its authentication method (ISC OAuth client credentials, Saviynt login), its solution, and every API call the identity model, the comparator and the background schedules agenda use, in their catalog folders, with the comparator's object types. Offered on the first-launch screen (optional), on the home page and on the Solutions page. Re-running a kit only adds what is missing; on an existing solution, **Update** also rewrites the calls the packs placed to their current definition (paths, headers, paging) while keeping your align switches (except for a type the pack now marks as supported instead of to verify: align is switched on, as on a new install), and never touches your own calls. The kit card flags pack calls still on old API paths, and your own calls that use them. Clients' environments are still added as usual.
- **Packs marketplace** (Solutions › Packs): the built-in kits, plus packs from a registry — a public git repository whose `index.json` address is set on the page. The server downloads the index and each pack over https (5 MB, 15 s limits), checks the pack's sha256 against the index and validates it with the import schemas; **Install** / **Update** then opens the import preview with the pack loaded, so every object and conflict is reviewed before anything is written, and the installed version is recorded to flag newer ones. A pack is a manifest (key, name, x.y.z version, publisher, description, platform, tags) around an ordinary export package, and never contains clients, environments or credentials. To author one, export with **Save as a marketplace pack**.
  Registry layout: `packs/<key>/pack.json` files, and an `index.json` generated by `npm run packs:index -- <registry folder>` (in `server/`; it validates every pack and fails on the first invalid one — run it in the registry's CI).
- **Shared calls, no duplicates**: calls used by several features (ISC lists of sources, transforms and workflows) are installed once in a *Shared calls* folder. A kit run also merges duplicates left by separate pack installs: the call in use is kept, unused copies a pack placed are removed — never your own calls, nor one a sequence, bulk operation or procedure refers to. Removing the comparator pack keeps the calls the visualizer still needs.

</details>

### API catalog — a built-in "mini Postman"

Reusable API requests per platform, with paging, extraction, sequences, capabilities and Postman import.

<details>
<summary>Details</summary>

- Requests organised in nested folders (drag-and-drop), with parameters, body, pagination (offset / limit in the query or in the JSON body, next-page link or token) and **field extraction** — including lists of objects (`conditions[].attribute`).
- **Empty catalog, guided start**: a solution with a platform kit offers to set it up (features it unlocks, folders previewed in the tree); otherwise browse packs, import Postman or start blank. One **New** menu creates requests and folders or imports Postman; the solution picker shows each solution's request count.
- **Postman collection import** (v2.0/v2.1): pick the folders and requests to bring over; `{{variables}}` become declared parameters, no token, authentication header or clear-text password is ever imported, form-data bodies become multipart bodies (file fields become File parameters supplied at run time — also in bulk operations, one file per CSV row), a warning panel says what cannot be imported exactly and why, and saved example responses suggest capability contracts.
- **Sequences** chaining a list call with a per-item detail call.
- **Capabilities**: named output contracts (e.g. `sources.list`) that dashboards consume, whatever the platform. Field detection samples a real response (names and types only, never values).
- **Rate limits**: when a tenant answers `429 Too Many Requests`, every catalog call (single requests, sequences, dashboards, comparator, bulk operations) waits and retries the page up to 3 times (1 s, 3 s, 8 s) before reporting the error.
- Confirmation before sensitive HTTP methods; duplication of requests, sequences and capabilities.

</details>

### Bulk operations

Replay a chain of API calls for every row of a CSV — across platforms, with simulation and safeguards.

<details>
<summary>Details</summary>

- Replay a chain of catalog calls **for each row of a CSV**: create hundreds of accounts, revoke a list of accesses, open tickets.
- A scenario belongs to **no single solution**: each step carries its own, so one row can **read on one platform and write on another**, feeding the second call with a value extracted from the first.
- A **Wait** step pauses the row for 1 to 300 seconds before the next step, for platforms that apply a change asynchronously (skipped in simulation; cancelling a run stops the wait at once).
- **Workflow editor**: a scenario is drawn as a flow from *Start* to *End*, top to bottom, laid out automatically. Drag a step from the palette onto a **+** (or pick one and click a **+**), drag a step to move it with its branches, or use the up/down buttons; the selected step is edited in the side panel.
- **Flow steps** besides calls and Wait: **Condition** (is empty, is not empty, equals, not equals, contains, matches a regex, greater/less than — text compares ignore case, numbers compare as numbers) sends the row down a *True* or *False* branch, each with its own calls, and both rejoin below; **For each** splits a value on a separator and runs its inner steps once per item; **Set value** stores a value built from `{column}` and earlier outputs; **Stop row** ends the row as *skipped* or *failed*. Steps nest up to 5 levels and every output name is unique across the scenario. The assistant builds and edits these flows too.
- **Where rows went**: during and after a run, the flow is shown again with per-step counts (passed, failed, True/False split). Click a step to list only the failures at that step or under it; each failure names the step path where the row broke. Rows ended by *Stop row (skipped)* are counted apart.
- Guided run: **client → scenario → environments → what will happen → file**. Only the scenarios that client's environments can serve are offered, the tenant is picked for you when there is only one, and the steps are shown before the file is asked for.
- The **file never leaves the page**: it is read in the browser, only the retained rows are sent at launch, and they are released when the batch ends.
- **Blocked before it starts** if a required parameter is fed by neither a column nor an earlier step's output — the missing headers are named.
- **Simulate mode** resolves every row into the exact call without sending anything; plus a single confirmation naming the methods, the row count and every tenant targeted, a pilot run on the first rows, and a circuit breaker after repeated failures.
- **Live progress** in a side panel: rows done, failures, calls sent and calls saved by memoisation, elapsed time; every failure is listed as it happens with its row number, the step that broke, the solution that refused and why.
- **Failed rows download as a CSV** you can re-upload to finish the job — nothing is stored by the application.
- Steps can target a **capability**, so the same scenario runs on any platform that implements it; repeated **read-only** lookups are called **once per distinct value** (rows sharing a value join the call already in flight, per tenant), and a `429` slows the batch down instead of failing it.
- One menu, two tabs: **Scenarios** (the default) lists every scenario full width, each with **Edit** and **Run**; **Run** starts with that scenario picked, or offers the scenarios as cards. The editor takes the whole width, with **All scenarios** to go back (it asks first when changes are unsaved, as does switching to the Run tab) and **Run** once saved. The flow has **zoom in**, **zoom out** and **fit to view** buttons at the bottom left, in the editor and in the run review. In the flow, **Backspace** or **Delete** removes the selected step (with **Undo** in the notice) and **Esc** clears the selection. Scenarios travel in export packages, pulling the solutions and catalog their steps need.

</details>

### Visualizers — SailPoint ISC identity model

See how each ISC identity attribute is computed and where it is provisioned, with real values and drift scans.

<details>
<summary>Details</summary>

- **How each identity attribute is computed, from which sources, and where it is provisioned**, read from a SailPoint ISC tenant and drawn as an n8n-like flow in five lanes: source account attributes → identity profile mappings (1:1, transforms, rules) → identity attributes → provisioning logic → target accounts.
- **Tied to a solution**: a solution is explicitly tied to a visualizer (Configuration › Solutions). Its environments get a shortcut on the client cards and page — opening the visualizer and loading the model at once, or its API calls tab when calls are missing — and the visualizer lists only them.
- **Through the API catalog only**: an **API calls** tab lists the 15 calls the visualizer uses (sources and schemas, identity profiles, identity attributes, transforms, provisioning policies, attribute sync, connector rules, SP-Config export of cloud rules, plus identity search, accounts, attribute synchronization and identity preview for the Identities tab, called on demand only), shows which ones the solution implements, and adds the missing ones in one click — editable afterwards like any request. Per-source calls are replayed for every source, with per-source failures reported instead of failing the load.
- **Lineage model** built server-side: transforms resolved recursively (nested references, one node per usage so a generic transform never mixes lineages), every provisioning usage type (Create, Update, Enable, Disable, Delete…) plus attribute sync, generator templates, and **rule source code** analysed to find what each rule reads (`link.getAttribute`, `identity.getAttribute`, `idn.getAccountAttribute`), drawn as dotted links.
- **One screen**: the visualizer fills the window and the page never scrolls — only the side panels, the matrix table, the identity list and the attribute grid scroll on their own. Side panels fold to a thin strip (remembered), their sections are collapsible (expand / collapse all), and a **Filters** button shared by Flow and Matrix hides sources or targets (each list with *All* / *None* and a shown count), keeps only attributes with a check, hides attributes no profile computes or never provisioned, and can draw transforms and rules as plain links; filters are remembered per environment.
- **Focus**: while something is selected, other elements are dimmed, or hidden altogether so only the lineage remains, reframed at a readable zoom (`H` to switch, `Esc` to clear). The selected lineage is **animated**: dots travel at the same speed along every link from the source towards the targets (one dot per stretch of link, so few on short links), column after column (▶ / ⏸ in the focus bar, remembered; off by default when the system asks for reduced motion).
- **Explanation panel**: “How it is computed” per identity profile, “Where it is provisioned”, what feeds a target attribute, what depends on a source attribute, transform JSON and highlighted rule source — every cited element clickable.
- **Search** across names and definitions, with “where is X provisioned” / “how is X computed” answered directly (English and French). **Matrix** of origins and destinations (compact or comfortable rows), exportable to CSV, with the model summary and its checks beside it — **Show in the matrix** narrows the table to the attributes a check concerns.
- **Checks**: never-populated or never-provisioned attributes, round trips, schema drift, unresolved transforms, rules with unreadable inputs or no exportable source.
- **Identities tab — real data along the lineage**: search the identities of a profile (name, email, employee number; *To review* shows only those with a mismatch or drift) and, for each identity attribute, line up the origin value on the source account, the identity value and the value of every target account fed by it (Create / Update policies, attribute sync). Transforms are recomputed: lowercase, uppercase, trim, lookup table, concatenation, first valid, replace, substring, pad, split, simple static templates, references, conditional (`eq`), base64 encode / decode, **iso3166** (country code or English / native name to alpha2, alpha3 or numeric), **e164phone** (libphonenumber, `defaultRegion` US by default, invalid number → empty), **getReferenceIdentityAttribute** (the manager's or a named identity's attribute; those identities are read in batches with the identity search, only when the profile uses it), **normalizeNames** (capitals per name part, particles in lower case, Roman numerals, Mc…; names starting with Mac are not compared, ISC's rule for them being undocumented), and dates — **dateFormat** (SimpleDateFormat patterns and the named ISO8601, LDAP, PEOPLE_SOFT, EPOCH_TIME_JAVA, EPOCH_TIME_WIN32 formats), **dateMath** (`now`, `+`/`-`, rounding) and **dateCompare** (`now` included), all in UTC; two dates naming the same instant match however they are written. Rules, generators, random values and complex Velocity are shown as *computed, not compared*. Each value gets a status — **Match**, **Mismatch** (synced or updated field that differs), **Drift since creation** (create-only field the identity has moved away from), *computed, not compared*, *empty or no account* — with a value chain explaining it and the characters that differ. **How it is computed** traces the transform step by step (nested steps and references followed) with the value each step gives for this identity; a step that cannot be recomputed is marked and the others still show their values, so a long chain (lookup → concat → first valid) stays readable even when one step blocks the comparison. The trace is built for the identity being viewed only, not during a profile scan. **Verify with ISC** asks ISC itself to compute the identity's attributes with its profile mappings (identity preview, nothing is saved; needs the `idn:identity-profile:manage` scope) and sets ISC's value beside each attribute: it **agrees** with the recomputation here, **differs** (ISC's value is the right one), was computed by **ISC only** (rules and what is not recomputed here), or ISC reports an **error**; each one also says whether the identity already holds that value or its next refresh will change it. **Raw accounts** lists every account attribute, those used by the model first. **Show on Flow** writes the identity's values onto the Flow canvas.
- **Profile scan**: the same comparisons over the first 200 to 5,000 identities of a profile (accounts read in batches), as a match rate per attribute and per target; each cell lists the identities to review, one click opening them. A **Target sources** filter keeps only the columns of the sources you pick (and the identity-vs-origin column), remembered per environment. The last scan, the profile, the selected identity and the tab stay in memory for the session: leaving for another menu or tab and coming back finds them as they were (a reload of the app starts afresh).
- **Export of drifts** (Excel or CSV) from a profile scan, a single scan cell or one identity: one row per identity × attribute × (origin | target) with the origin, identity, target and expected values, the mechanism, the account, the status and its reason, in the interface language. *Drifts only* (mismatches and drifts since creation) or *everything compared*; the target-source filter applies. The Excel file adds a Summary sheet (context, filters, match rate per attribute × target) and a By target sheet ready for a pivot table. Values are optional and read again from the tenant for the file only — the screen keeps showing counts and names, and Identity Hub stores nothing. Files stop at 100,000 rows, and say so.
- **Attribute synchronization** (writes to the tenant): **Synchronize attributes** on an identity, or from a profile scan — pick the attributes with drifts on a target (all are ticked, or only the cell's attribute from *Synchronize these identities*), then keep every identity that doesn't match on them (bulk) or untick some (batch). The confirmation dialog lists the identities, flags production tenants and attributes no attribute-sync config feeds, and reminds that ISC re-applies every attribute configured for sync on the identity's accounts — not only the ones picked — and that an identity-vs-origin gap needs an identity refresh instead. One call per identity (the ISC API has no batch), run in parallel within the supervision concurrency; each identity gets its result, with ISC's reason and tracking ID when it fails. ISC runs the sync in the background: reload the identity or rescan to see the effect. A scan lists at most 200 identities per target cell.
- Identity values are read live for the screen only: never stored, logged or sent to the assistant.
- **Console**: every call to the tenant — model load, identity search, lineage, profile scan, export — is logged in the console, one line per call (request used, items read, number of calls, duration, error), then a summary; no values or filters are logged.
- Read-only towards the tenant apart from attribute synchronization, which always waits for your confirmation; the model is kept in memory per environment while the app runs, nothing tenant-side is stored.

</details>

### Visualizers — Background schedules (SailPoint ISC, Saviynt)

A weekly agenda of everything that runs on a tenant, with overlaps flagged and an Excel export.

<details>
<summary>Details</summary>

- **What runs when**: an agenda of a week (Explore › Background schedules) for one environment — source account and entitlement aggregations, scheduled workflows, scheduled searches and certification campaigns on ISC; job triggers on Saviynt. Week navigation, a load strip (run minutes per hour), category filters, a search, a list view and the API payload each schedule comes from.
- **Through the API catalog only**: the calls are part of the SailPoint ISC and Saviynt kits (installed, updated and de-duplicated with them) and can also be added from the page, with readiness per call. They go in a *Background schedules (visualizer)* folder; the sources and workflows lists, used by other features too, go in *Shared calls*. ISC: `/org-config/v1`, `/sources/v1/{id}/schedules`, `/workflows/v1`, `/scheduled-searches/v1`, `/campaign-templates/v1` and `/campaign-templates/v1/{id}/schedule` (templates flagged `scheduled` only). Failures are reported per call and per object, with the platform's own reason (and ISC's `trackingId`, for SailPoint support); a per-object call that answers 5xx is retried once, a second later. Each failing source shows its connector, with a count of failures per connector, so a type of source that never answers stands out.
- **Saviynt: one standardized SQL control**: Saviynt has no API to read job triggers, so the page gives a SQL query to save once as a runtime analytics control named *IdentityHub - Job schedules*. It reads Quartz 1.x (`qrtz_triggers`, `qrtz_cron_triggers`) for job group (the category, grouped regardless of case: ControlCenter = CONTROLCENTER), job, trigger, state, cron and time zone, plus the average and longest run of the last 30 days from `ecmimportjob`; the visualizer reads it with `POST /ECM/api/v5/fetchRuntimeControlsDataV2`, 500 rows per page. If the control is missing, the read error says so and the SQL is shown again.
- **Time zones**: ISC is shown in the tenant's time zone (`/org-config/v1`, UTC if it can't be read, flagged). Workflows, searches and campaigns keep their own zone and are converted. Saviynt is shown in UTC.
- **Rules understood**: Quartz cron (6–7 fields, `L`, `L-n`, `?`, steps, names), Unix cron (5 fields, macros), ISC structured schedules (daily, weekly, monthly, annually, calendar, expiration) and workflow schedules (cron or daily/weekly/monthly/yearly attributes). A rule that can't be read is listed with the reason instead of being dropped.
- **Overlaps**: runs are placed with their known (Saviynt history) or estimated length. Overlaps are graded: *high* — a run longer than its interval, or two runs on the same object (same ISC source, same Saviynt job, which waits for the other); *medium* — two tasks of the same kind at the same time; *low* — other simultaneous runs (hidden by default). Overlapping blocks share the day's width in up to 4 lanes, with a "+N" chip for the rest. Jobs running every hour or more often become thin bands at the left of the day. An Overlaps tab lists them with the times they collide.
- **Excel export** (for clients): the week shown, with only the schedules the filters keep, as a workbook. The *Agenda* sheet is laid out like the screen — a column per day, split into lanes where runs overlap, one coloured block per run on 15-minute rows (taller when its name needs it), ⚠ on runs in a high or medium overlap, jobs running every hour or more often summed up on the first rows, a legend — and prints landscape on the page width; it reads as a typical week: days are named (Monday to Sunday) without dates, and the header keeps only the time zone and the generation date. *Schedules* lists them (when, platform schedule, time zone, run time, runs and busy minutes this week, next run) and *Overlaps* the overlaps between them. No dependency: the built-in .xlsx writer now supports colours, borders, merged cells, row heights and print setup.

</details>

### Environment comparator

Put two tenants face to face, see every difference, and align them where the API allows.

<details>
<summary>Details</summary>

- **Two environments of the same solution, face to face** (left / right, swappable, production tagged), read live through the API catalog: nothing tenant-side is stored.
- **Results as they arrive**: each object type appears as soon as both sides are read and compared (up to 3 types at a time), so you can browse, filter and open the first ones while the slower types are still loading (*Reading and comparing…*). The comparison keeps running if you switch to another menu, and the screen picks up its progress when you come back. Excel export waits until every type is in.
- **Refresh one object type** (*Refresh* next to its name, with the time it was read) without re-running the whole comparison. The last comparison — pair, tab, inventory, selected type, manual pairings, opened objects — stays as it was when you leave the comparator for another menu and come back; it is kept in memory only, so closing or reloading the application clears it.
- **Inventory** of every configured object type at once: identical, different, only left, only right, with the fields that differ. Differences are shown by default. Objects pair by name, then by a looser name (case, spaces, punctuation), then by hand; likely renames are suggested. **Export to Excel**: a summary sheet plus one sheet per object type.
- **Compare any two objects**, even with different names, field by field or side by side. Like `git diff -b`, *Ignore formatting* (on by default) ignores spaces, tabs, indentation, blank lines and key order, and compares JSON held in text fields (e.g. Saviynt `ConnectionJSON`) as JSON. *Ignore list order* compares lists as sets. Per type, configured fields are ignored (dates, ids, counters), ids are resolved to names, and secrets are masked and never compared.
- **Environment values**: some settings differ between environments by design (a development tenant calls `api-dev.domain.com` where production calls `api.domain.com`). In the *Environment values* tab, give each such value a name and its value on each side (e.g. `apiHost`). When comparing, it is shown as `{{apiHost}}` on both sides and is no longer a difference, wherever it appears (URLs, hosts, names, list items); when aligning, a copied value is translated into the target's; `{{name}}` in a type's added write fields takes the target's value (e.g. the Saviynt `username` of an organization write). Values are stored per environment, need at least 3 characters, and the longest is replaced first.
- **Align** where the API allows it: copy chosen fields one way, create an object missing on one side, or **delete** an object that exists on one side only. You see the exact request first; production targets and every deletion ask for confirmation; secrets, protected fields and name references are refused. The target object is saved before every write, so a change can be **undone** from *Recent changes*: an update is written back, a deleted object is created again (secrets excepted), a created object is deleted (when the type has the calls to do so). If the tenant does not answer a write (timeout), the change stays in *Recent changes*: it may have been applied, so refresh to check.
- **Configurable per solution** (*Object types* tab): list / detail / update / create / delete calls, an optional parent (objects listed parent by parent, e.g. lifecycle states under identity profiles), references matched by name on the target, lists written as add / remove (Saviynt `updatetype`), match and id fields, ignored (`**.key` at any depth, `list[].key` in every item of a list), resolved, secret and protected paths, update mode (JSON Patch, full object with writable fields, changed fields only), write status (supported / to verify / no API) and an align switch. Every call is an ordinary API catalog request.
- **Starter packs**:
  - SailPoint ISC (SailPoint's Identity Security API, versioned per resource: `/sources/v1`, `/transforms/v1`, `/workflows/v1`… instead of the former `/v3`, `/beta` and `/v2024` prefixes; identity model calls too): sources (JSON Patch), transforms (PUT of the attributes) and workflows (writes to verify), each with create and delete (sources: deleting one removes its accounts; transforms in use and enabled workflows are refused by ISC).
    Also identity attributes (PUT, by name), identity profiles, lifecycle states, governance groups, access profiles, roles and custom forms (JSON Patch), and launchers (PUT), each with create and delete. Lifecycle states are read identity profile by identity profile and matched as “profile › state”; a created state goes under the target's profile of the same name. Roles are read 50 per page and launchers 100 per page through their `next` marker (the most ISC returns at once). The identity profile and identity attribute lists are the identity model's calls, shared rather than duplicated.
    References to other objects (owner, source, entitlements, access profiles, roles, governance groups, a launcher's workflow, and id lists such as `accessProfileIds` or `sourceIds`) are compared by name, so ids that differ from one tenant to another are not a difference. Before an update or a creation, each one is re-pointed to the object of the same name on the target (identities and entitlements are found with a `name eq` filter; an entitlement name shared by several sources is settled by its source). If a referenced object is missing on the target, the write is refused and names it: align or create it first. Segments, clusters and rules have no lookup and stay compare-only where they appear.
  - Saviynt EIC, checked against Saviynt's official OpenAPI specification: connections (compare only — saving one requires its password), security systems and endpoints (create and update, only the fields the API accepts; writes supported, so *Can align* by default — **Update** on an existing solution switches align on for them). Technical rules (v23.11+) and user update rules (v24.5+), from the *Policies* folder of Saviynt's API reference: list (one call without paging: Saviynt refuses `offset` / `limit` with HTTP 400, so only its default page of 100 rules per type is read, and a longer list is flagged as a partial read), create, update (the whole rule, with the target's `ruleId`) and delete (Saviynt only deletes an INACTIVE rule). Rule writes are still to verify on your version (align is preselected; turn it off per type if in doubt). Run **Update from pack** on a solution where an older pack was installed.
    From the Postman reference: **analytics** (fetchControlListES, compare only), read 500 per call with offset and max in the request body until every control is read. **Organizations**: list, create, update and delete; endpoints, roles, entitlements and owners are written as add / remove, members and rules are not compared, and every write sends `username` = the target's `{{saviyntUser}}` environment value. Roles are not in the pack for now; datasets and password policies have no list API in Saviynt and are not compared. **Update from pack** removes them from a solution where an earlier pack installed them.
  - Align is preselected for every type that has an update call (connections stay compare-only); turn it off per type in *Object types*. Updating a pack keeps each type's switch.
  - Only the pack matching the solution's platform is offered (detected from the solution's visualizer, name, URLs, auth method, then its catalog calls); the other one is refused. Types a wrong pack installed are flagged, skipped by the inventory, and removable in one click with the calls that pack added.
  - **Update from pack** re-applies the latest pack settings to the calls and types it installed (your align switches are kept, calls you wrote yourself are never touched).
- **Failures say why**: the status and the platform's own message (Saviynt `msg`, ISC `messages`), including Saviynt business errors returned with HTTP 200; a list cut to its first page, or details unreadable for some objects, is flagged as a partial read.

</details>

### Dashboards & supervision

Turn API responses into dashboards that check a tenant's health and compliance in one click.

<details>
<summary>Details</summary>

- Widgets — tile, gauge, pie, bar chart, table — built on capabilities, with filters (text, number, **date expressions** like `today - 30d`, criteria on list items), value mappings with a per-value **severity** (good / neutral / warning / serious / critical) and **compliance thresholds** (good / warning / critical).
- Dashboards per solution, previewed on a reference environment.
- **Supervision**: pick a client and an environment, and every dashboard of its solution runs at once, with shared API calls. Launch it in one click from the client's environment list. When the solution has no dashboard yet, it says so up front and offers to install the solution's pack or define a dashboard.
- The **last supervision is kept** while the application is open — leave the page and come back without re-running anything, with the time it ran shown above the results. It lives in memory only and is cleared when you quit.
- **Refresh one widget**: re-runs only that widget's source, and updates every widget fed by it.

</details>

### Procedures & flow matrices

Keep runbooks and network flow diagrams next to the environments they describe.

<details>
<summary>Details</summary>

- Markdown **procedures** per solution, with tags, side-by-side preview and PDF printing.
- **Flow matrices** mapping zones (nestable to any depth), systems and connections, with an automatically laid-out diagram — links routed orthogonally around the boxes so nothing overlaps, connections coloured by protocol, click a system or a connection to edit it, drag from one system to another to create one — plus Excel import/export and reusable **matrix templates**, which offer exactly the same editing, drawing and Excel round-trip.

</details>

### Specifications

Write the specification of an identity governance integration from its key data, and get the document to send to the client. Eleven sections are covered, for SailPoint ISC and Saviynt EIC: **Architecture**, **Interface contracts**, **Accessing the IGA**, **Branding**, **Identity model**, **Lifecycle events**, **Business processes**, **Notifications**, **Certifications**, **Reporting** and **Background schedules**.

<details>
<summary>Details</summary>

- **Two ways to start**: *read an existing tenant* (sources and their addresses, virtual appliances, identity profiles, attributes and transforms put into words, lifecycle states, accounts created, attribute sync, automatic roles, workflows and their steps, background schedules), or *fill it in step by step* from a standard model. Reading writes nothing to the tenant and goes through the API catalog.
- **Architecture** draws its diagram from the client's own **flow matrix**: systems, name or IP, zones, protocol and port are edited here or on the matrix, it is the same data. Sources on a SaaS connector are placed in a *Cloud Applications* zone and drawn from the ISC tenant itself, the others, with the virtual appliance clusters that reach them, in a *Company's IS* zone: no system of a new draft is left without a zone.
- A **virtual appliance cluster is a zone** of the matrix, inside its network zone: its appliances are the systems of that zone, each with its own address, and the flows start from them. A flow every appliance has is one line, with each appliance and its address as the source and the cluster as its zone, and one arrow in the diagram; the matrix keeps one connection per appliance. A specification that still shows its cluster as a single system offers **Turn into a zone**, which moves its flows and their status to the appliances.
- **Interface contracts**: one contract per source, always with the same eight parts (eleven for Saviynt, see below): base information, settings, account attributes, correlation, create account, synced attributes, access profiles and applications, rules and other settings. A part that does not apply says so in one line, and each part has its own status and question. For Web Services connectors, every **HTTP request** is listed with its method, path, headers, body, response mapping, paging and success codes. Reading the tenant again keeps an unchanged part as confirmed, and keeps what was known for a part it could not read. Systems can also be added by hand.
- What a contract takes from a source's settings is a **closed list** (addresses without their credentials, sign-in type, timeout, domains and search scopes, driver, account query, file format). Any other setting is only named, outside the document, and secrets are only counted. In an HTTP request, placeholders such as `$application.accesstoken$` are shown; a value typed in a sensitive field, or that looks like a key, is hidden and asked about; a request defined by a cURL command is not read. A secret typed in a field that gives no hint of it can still show: review a contract before sending it.
- Contracts need `idn:sources:read` (correlation, native change detection) and `sp:search:read` (access profiles and their applications, from the search index).
- **Accessing the IGA**: how people sign in to the platform (drawn when there is single sign-on), the values the two teams exchange to set it up, the sign-in rules (session, wrong passwords, company network, countries) and the platform roles, standard and custom. It describes one environment.
- **Branding**: the logo, colours (light and dark mode), product name, sign-in message and email sender of each brand, with a drawing of what people see. A colour on which white text is hard to read is flagged. Logos are downloaded from the tenant without credentials, only from the tenant itself or from SailPoint hosting; when that fails, add the PNG file by hand.
- Read from a tenant, it takes the SAML settings of both sides, the sign-in profiles, and each role with the **number** of people who have it: never their names, nor the certificate, only its expiry date. The provider is recognised by its address, or shown as that address. Who should have a role, who renews the certificate and who still signs in without single sign-on are questions. Standard roles nobody has are covered by one sentence. Reading again updates the number of people and keeps who each role is given to.
- It needs `sp:auth-org:read`, `sp:auth-profile:read` and, for the roles, `idn:user-level:manage` and `idn:user-level:read` with an API client that belongs to an administrator (ORG_ADMIN). SailPoint documents no read-only scope for the list of roles; the app only reads it.
- **Identity model**: one column per identity type, with the rule and an example per attribute. A simple copy reads as its source and attribute (`Active Directory: sAMAccountName`). For calculated attributes, the exact source attributes are kept for the build, like how it is done in ISC, outside the document. The **lifecycle states** say from when each one applies and what happens to accounts and access. Read from a tenant, their start and their order come from the transform that calculates the state (date comparisons, conditions, lookups and `#if` scripts). If it is a custom rule or can't be read with certainty, the start is left as a question and the tenant's own order (`priority`) is used. Names are never interpreted; arrows change the order.
- **Lifecycle events**: joiner, mover, attribute sync and leaver, each drawn in a built-in flow editor with four columns (HR source, identity platform, target applications, people). Add steps from the palette by click or drag and drop, edit them in the side panel, undo; the layout and the arrows arrange themselves. Identity types share one flow per event, or get their own.
- The table of what happens in each application, and the document, are generated from the flows: the shared flow is drawn once, then only what differs per identity type.
- An existing specification can **read its lifecycle events from the tenant** later: a review shows what was found, and nothing is replaced unless ticked. A tenant reading contains no standard step: only states, account actions, roles, attribute sync and workflows that exist. Arrival or departure comes from a state's dates relative to the active state, and is a question otherwise. Workflows are placed by their trigger, with the names and actions of their steps as a note (never their settings), and disabled ones are marked. What the tenant ties to no event is listed in the review.
- **Business processes**: what people start themselves, one sub-section per process, with what it starts from, who can start it, who approves, its flow (same editor as the lifecycle events) and its forms. The standard model has six: name change, email change, contractor becomes employee, employee becomes contractor, contract extension and access request.
- Read from a tenant, a process is a **workflow started by a launcher, a form or another system**, under its own name, with its steps, the conditions between them and the fields of its forms; disabled ones are marked. **Access request** comes from the tenant's settings: who can request for whom, what can be requested and who approves it, reminders, time limit. What the tenant does not say (who is given a launcher, who approves, which identity types are concerned) is a question. The usual processes it has no workflow for are marked *Not on the tenant* and left empty. Reading again replaces what was read, and keeps the answers and the processes added by hand.
- Business processes need `sp:launcher-admin:read`, `sp:forms:read`, `idn:access-profile:read`, `idn:workgroup:read`, `idn:access-request-config:read` and `sp:generic-approval-config:read`.
- **Notifications**: one sub-section per notification, with when it is sent, who receives it, how, by what, and its text. Read from a tenant, they are the emails sent by **workflows** (disabled ones marked) and the SailPoint **templates** that were changed, turned off or copied to someone. The others keep the standard text: they are counted in one sentence, and any of them can be described. Variables and `#if` conditions read as words in brackets; the exact text is kept for the build, outside the document. When a template's own SailPoint description says who receives it and when, it is used as is, in English.
- The recipient of a workflow email is followed back through its *Get Identity* steps to the person concerned or their manager. Anything else is a question, and so is an email sent after a condition, a wait or a loop. A value in a message that looks like a password or a key is hidden and asked about.
- Notifications need `idn:notification-templates:read`, `idn:notification-template-defaults:read`, `idn:notification-preferences:read` and `idn:branding:read` (branding, sender address), with an API client that belongs to an administrator (ORG_ADMIN).
- **Certifications**: one sub-section per campaign, scheduled or not, with what is reviewed, who decides, when, who starts it, the time to decide, what happens without a decision, comments and emails, then what follows a refusal in each application. SailPoint ISC only prepares a scheduled campaign: who starts it is a question.
- **Reporting**: the reports sent by email (saved searches people subscribe to, separation of duties policies) with when, to whom and their columns, those someone downloads when needed, and how long events are kept. A report that is turned off is marked. SailPoint shows a saved search to its creator only, so those of other people may be missing: the review says so.
- Certifications and reporting need `idn:campaign-template:read`, `sp:scheduled-search:manage` (SailPoint documents no read-only scope for scheduled searches; the app only reads them), `sp:saved-search:read` and `idn:sod-policy:read`, with an API client that belongs to an administrator (ORG_ADMIN).
- **Background schedules** lists what runs without anyone starting it, and when: aggregations, scheduled workflows and searches, certification campaigns. It uses the same reading as the *Background schedules* page. Disabled ones are marked, the exact cron is kept for the build outside the document, and a time zone the tenant does not give is asked, never assumed. Reading again replaces the schedules read before, keeps those added by hand, and leaves an unchanged one as confirmed.
- Every item is **To confirm**, **Read from tenant** or **Confirmed**. What is left open, with its question and who can answer, is listed at the end of the document.
- **Document** in English or French, previewed on screen and downloaded as a **Word file** with its diagram.
- The architecture keeps only host names, addresses, ports and protocols from a source's connection settings: passwords and tokens never leave the server, and the code of custom rules is not copied, only their name.
- The **internal address of an appliance** comes from its status (`GET /managed-clients/v1/{id}/status`, scope `idn:managed-client-status:read`). **Read from the tenant** also fills in the missing ones of an existing matrix, without touching those already written.
- An appliance is **named by its description** in ISC, then its name, or its host name when ISC only gave it a default `VA-<id>`. Reading the tenant again renames the appliances that still have their ISC name.
- Reading sign-in settings and platform roles, branding, business processes, notifications, saved searches, separation of duties policies, the contracts' correlation and access profiles, virtual appliances and their addresses, lifecycle states, roles and workflows needs calls that an ISC kit installed earlier gets with **Update**. Without them, the rest is still read.
- **Saviynt EIC**: five sections are read from the tenant, through its API and the analytics control of the *Background schedules* page: architecture, interface contracts, identity model, lifecycle events and background schedules. The other six start from the standard model, everything to confirm.
  - A contract is a **connection** with its security systems and endpoints. Settings follow the same closed list; secrets are counted, never read, and hidden when typed in a JSON setting or a request. A public HTTPS address is a cloud application; for an internal one, the draft asks how Saviynt reaches it.
  - **Technical and user update rules** make the lifecycle events. A rule is placed when it is a birthright rule or its condition is clear (status, changed attribute). The others stay in *Rules read on the tenant*, below the flows, with a question: choose the event and the step moves into its flow. That choice survives another reading. Disabled rules are marked.
  - Saviynt returns at most 100 rules per type: a longer list is flagged. The format of user update rule actions is not documented, so they are shown as they come.
  - A Saviynt contract has **three more parts**. *Account operations*: enable, disable, lock, remove, add and remove access, change password, as the connection defines them, for every connector (attributes, SQL, command or HTTP request). *Access requests*: for each endpoint, whether it is requestable, its access query and its account name rule. *Request form*: its dynamic attributes, with type, required, values, default and the account column they fill. The correlation rule comes from the endpoints too. An operation the connection leaves empty is "Not configured"; one it does not mention, or a field the tenant does not return, becomes a question.
  - **Create account** and **Synced attributes** go down to each value: a nested object gives `ADDRESS.LASTNAME`, and for a REST connection the attributes are read from the JSON body (`httpParams`) of its calls, with the name of the call when there are several. JSON that Saviynt accepts although it is not strictly valid is read too; when it cannot be, its text is shown as is. `${null!=user.x?user.x:''}` reads as the plain attribute. The **status threshold** configuration (status column, active values, account threshold…) is part of the settings, whether it has its own attribute or sits in the import JSON.
  - The request form needs one call of its own (`fetchDynamicAttribute`): run **Update** on the Saviynt kit in *Configuration › Solutions*, then read the tenant again.
- One specification per client. Specifications and flow matrices are not part of export packages.

</details>

### Toolbox (100 % local)

Format, convert, query, de-duplicate and compare data — all in the browser.

<details>
<summary>Details</summary>

- JSON / XML formatter and auto-fix, JSON / XML → CSV converter, JSONPath tester, data-quality deduplication, and an environment **comparator** for a capability's output.
- **Compare** two pasted texts, files or API responses, key by key or line by line. *Ignore patterns* takes regular expressions, one per line (e.g. `https://[^/]+/`), whose matches are masked on both sides before comparing, so a dev vs prod host no longer hides the real differences. With **Same object** on, the API call is picked once and each side only sets its environment and variables — the quickest way to compare one object across two environments. When an API call or a file import completes the pair, the sources fold away to leave the room to the comparison; *Show sources* brings them back, as they were.
- **Branding generator**: drop, paste or open a logo (the page opens on an empty drop zone) — it comes back ready to download, background removed and trimmed to the logo, and every step stays adjustable (Undo restores the full image, Keep the background) to get its main colours (up to 3, background left out) as HEX, RGB or CSS variables; pick any other colour with a zoom loupe that follows the cursor (picked colours are remembered on this computer); remove a plain background (tolerance and soft edge, everywhere or only connected to the edges; maximum settings everywhere by default); crop freely, to a preset ratio or PowerPoint-style (`Shift` keeps proportions, `Ctrl` crops the opposite side too), or trim to the content; download the logo (PNG with transparency, WebP, JPG, ½× to 2×) and the palette (`.css` variables or a plain `.txt` list). The whole tool fits on one screen; the image never leaves the browser.

</details>

### Assistant (Claude, ChatGPT or OpenAI)

A chat panel that proposes configuration changes you review and apply.

<details>
<summary>Details</summary>

- A **chat panel** available on every screen (floating button at the bottom right, or `Ctrl + J`) to speed up configuration: create an authentication method, a catalog request with its pagination and extraction, a bulk scenario, a procedure; explain an API error; suggest the next step.
- **Three model providers**, chosen in Configuration → Assistant; everything else (context, knowledge, actions, journal) works the same with each:
  - **Claude**, no API key needed: see below.
  - **ChatGPT**, no API key needed: through OpenAI's [Codex CLI](https://github.com/openai/codex) signed in with a ChatGPT account (`codex login` → *Sign in with ChatGPT*), so each message uses the Codex allowance included in the ChatGPT plan (Plus, Pro, Team…) at no extra cost. Codex is locked down to a language model: read-only sandbox, an empty working folder of its own, shell and every other tool switched off, none of the user's Codex settings, no AGENTS.md, nothing written to its history, and the assistant's system prompt replaces Codex's own instructions. With web access on it can search the web; the allowed domains are given to it as an instruction (Codex does not enforce them). Status shows whether it is signed in with ChatGPT or, billed per use, with an API key.
  - **OpenAI**, with an API key — personal, project or organization — billed per use on that OpenAI account (a ChatGPT Plus / Pro subscription does not include API access). The key is encrypted with the computer's master key and never sent back to the browser or logged. The model is picked from the ones the key can access (`GET /models`). The base URL can point to Azure OpenAI, a company gateway or any OpenAI-compatible endpoint. The *Responses* API (default) supports web search limited to the allowed domains; *Chat Completions* is for compatible endpoints that only offer it, without web search. Conversations are sent with `store: false`.
- **Claude, no API key needed**: the assistant goes through the [Claude Code](https://code.claude.com/docs) CLI installed on the computer and uses the account it is signed in with (`claude auth login`, personal Claude Pro / Max subscription). An `ANTHROPIC_API_KEY` set later is picked up by the CLI with no change to the application. The CLI cannot read files or run commands, and nothing is written to Claude Code's history.
- **Apply without validation** (off by default, Configuration → Assistant): the assistant's action blocks are applied as soon as it answers, through the same path as the **Apply** button (same validation and activity log), and the card shows *Applied automatically*. A block is left for you to validate, whole, when it has validation errors, creates an environment (credentials to type in) or runs a discovery whose call requires confirmation. A discovery applied this way also adds its new top-level fields to the contract; sub-fields stay tickable in the card.
- **Deletions** (off by default, Configuration → Assistant): the assistant can propose to delete an object *with its dependencies*. The card shows the plan computed by the application before anything happens — what is deleted with it (a solution takes its environments, requests, sequences, folders, dashboards, widgets, procedures and comparator types; a client its environments, flow matrices and specification; a request the sequences that use it), what is only unlinked and kept (a capability's implementations, a folder's content) and what will point to a missing object (widgets, bulk scenarios). **Delete** runs it through the application's own delete routes. A deletion always waits for your click, even in automatic mode. When the option is off and you ask for a deletion, the assistant says so and points you to the setting.
- **Field discovery**: the assistant can also propose a *discovery* on a capability — the card shows which request will be sampled on which environment, and **Run** makes that one real call (same safeguards as the Capabilities screen's field detection; only field names and types come back, never values). The card then lists the fields the API returns that the contract lacks, and the contract fields missing from the sample; **Add to the contract** adds the ticked ones as optional and completes the request's extraction mapping. The result is reported back to the assistant, which can suggest the next step.
- **Online documentation**: the assistant can check vendor documentation itself (WebSearch, plus WebFetch restricted to an allow-list of domains — SailPoint, Saviynt and Microsoft docs by default) to verify an API path or payload before proposing a change, and cites the pages it used. The searches and pages read are shown live in the chat. Tenant data is never put in a search. Toggle and domain list in **Configuration → Assistant**.
- It is fed, at every message, with what makes it *yours*: a summary of the **current configuration** (solutions, authentication-method templates, catalog, capabilities, dashboards, procedures, clients — never credentials), the **knowledge base** (notes you write, or answers you keep with **Remember**), your standing **instructions**, the **activity log** (what you recently created, changed or ran — route and object name only) and the **screen you are on**.
- **Propose → Apply**: when you ask it to create or change something, the assistant ends its answer with an action block, shown as a card — what will be created or modified (with a field-by-field diff for updates), validation errors before anything is sent, and an **Apply** button. Every object type is covered: clients, environments, solutions, authentication methods, capabilities, catalog folders, requests and sequences, widgets and dashboards, procedures, bulk scenarios, flow matrices (zones, systems, connections), matrix templates and knowledge notes. A batch can chain objects created in the same block (`$ref`). An update keeps every field it doesn't send (a widget's value mappings and their severity included), and a property the schema doesn't know is rejected with an error rather than silently dropped.
- **Working method**: the assistant first looks for what already exists (it completes an existing dashboard rather than creating another, reuses capabilities and requests), searches the web only for an API detail the catalog doesn't answer, and keeps its changes minimal. Requests, sequences and capabilities that the identity model, the environment comparator or the background schedules read are flagged in its context; a change to what they return (path, method, parameters, paging, extraction, contract) is listed on the card under *Key features rely on this object* — with the widgets, sequences and bulk scenarios that use it — and always waits for your click, even in automatic mode. To change such an object safely the assistant can **duplicate** it and edit the copy in the same batch. Before changing anything it can **read** the full definition of the objects it needs (the app answers within the same message), and it always sees the object open on your screen, including the request or sequence selected in the API catalog. A creation that looks like something you already have (same request path, capability key, name or widget) is flagged on the card so you can reuse it instead. Applying replays each action on the application's own API (same validation, uniqueness checks and activity log as the forms), in order, stopping at the first error; **Resume** retries without re-creating what already succeeded, and **Ask for a fix** sends the errors back to the assistant. Nothing is deleted or executed, and environment credentials are typed into the card itself — never written by, nor sent to, the assistant. Can be switched off in the settings.
- **Configuration → Assistant**: provider choice; for Claude and ChatGPT (Codex), CLI and sign-in status with setup steps, model choice and CLI path; for OpenAI, API key, model, base URL, API style and their status; the knowledge base and the activity log (viewable and clearable). The Claude provider is not available in the Docker image, which ships without the Claude CLI; the OpenAI API-key provider is (and the ChatGPT one only if the Codex CLI is added).

</details>

### Sharing & personalisation

Share configurations without secrets, pick your active client, search everything with Ctrl K.

<details>
<summary>Details</summary>

- **Import / Export** configurations as a JSON package (never credentials): a cart of objects with automatic dependencies, and conflict resolution on import (skip / overwrite / duplicate). Packages and packs exported before the move to English field names (format 16 and older) still import: their keys are converted on read.
- **Active client**: pick the client you work on once, in the top bar (its three most recent first, or **All clients**). Home shows its environments, and Supervision, Bulk operations and the visualizers list only its environments; switching client clears the environment selected on a screen. Opening a client, or a link to one of its environments, makes it active. The environment comparator suggests the active client's pairs on the same solution (production on the right) and reaches every client through **Other client…**.
- **Navigation** in three sections: everyday work at the top (Home, Clients, Supervision, Bulk operations, Environment comparator, Procedures), **Explore** (visualizers and Toolbox), and **Configuration** (Solutions, API catalog, Dashboards, matrix templates), folded by default and opened automatically on its screens. Related screens are tabs of one menu: **Solutions** › Authentication methods, **API catalog** › Capabilities, **Settings** › Assistant and Import / Export. Supervision links to the dashboard editor, and the editor's preview opens in Supervision. Empty screens say what is missing and offer the action that fixes it.
- One **Settings** menu: General (appearance: primary colour — which also tints the sidebar and the Home banner —, contrast, logo; execution behaviour), Assistant and Import / Export. General shows one row per setting with an index and a *Find a setting* filter, a live colour preview, and a save bar listing pending changes (Save / Discard); **Reset to defaults** also restores the parallelism settings. A single **Display** menu at the bottom of the sidebar sets the light / dark / system theme, a personal **style** (Midnight or Aurora), the **French and English** interface, and the application **zoom** (`Ctrl + wheel`, `Ctrl +/-`, `Ctrl 0`).
- **Search palette** (`Ctrl K` or `/`): results grouped as clients, environments (*Solution · class*, with tenant, client and last health), pages, actions and configuration content; the highlighted result carries its own actions (run supervision, check health, make a client active, reached with `Tab`); recent items and actions when the box is empty.
- **Home page** centred on the active client (its environments and health, one-click health checks, quick supervision / comparison, pinned shortcuts and most-used tools, a nudge for incomplete platform kits and workspace counts), a built-in **help guide**, a **guided tour** and a first-launch welcome screen.

</details>

## Tech stack

| Layer | Technologies |
|---|---|
| Frontend | React 19, TypeScript, Vite, Tailwind CSS, Base UI (shadcn/ui), TanStack Query, React Router, i18next, React Flow + elkjs |
| Backend | Node.js, Express, Prisma, SQLite, Zod |
| Delivery | Docker image, or a portable Windows `.exe` (Electron) |

## Getting started (development)

You need **Node.js 20+** (22.15+ recommended behind a corporate proxy). Then, from the project folder:

```bash
npm run setup
```

```bash
npm run dev
```

Open http://localhost:5173. That's it.

`npm run setup` does the whole first installation, and is safe to run again (after a `git pull`, for example):

1. creates `server/.env` from `.env.example`, with a new encryption key (`MASTER_KEY`), unless the file already exists; an existing key is never replaced;
2. installs the dependencies of the root, the server and the client;
3. creates the database, or applies pending migrations.

`npm run dev` runs the API (port 3000) and the web client (port 5173) with hot reload; Ctrl+C stops both. To run the app as it ships instead, built and served by the API on a single port (http://localhost:3000), use `npm start`.

> **Back up `server/.env`.** Its `MASTER_KEY` encrypts the saved credentials: without it they can no longer be read.

Every other setting in `server/.env` is optional, with a working default: port, listening address, access token (needed only to expose the app to a network), allowed host names, upload folder and API timeout. Each one is described in [`.env.example`](.env.example).

### Behind a corporate proxy

If `npm run setup` stops with `unable to get local issuer certificate` (often while Prisma downloads its engines), a proxy, VPN or antivirus is intercepting HTTPS with a certificate from your company's own authority, which Node doesn't trust.

- With **Node.js 22.15 or later**, `npm run setup` already makes Node trust the certificates installed on your system (`--use-system-ca`), where IT usually puts the company authority. Upgrading Node is often the whole fix.
- Otherwise, ask IT for the company CA certificate (a `.pem` file) and point Node and npm at it before running setup:

```bash
export NODE_EXTRA_CA_CERTS=/path/to/company-ca.pem   # Windows (PowerShell): $env:NODE_EXTRA_CA_CERTS="C:\path\to\company-ca.pem"
```

```bash
npm config set cafile /path/to/company-ca.pem
```

Don't turn TLS checks off (`strict-ssl=false`, `NODE_TLS_REJECT_UNAUTHORIZED=0`): that would accept any certificate, not just your company's.

### Tests and a fake ISC tenant

```bash
npm --prefix server test                 # server: API executor, access guard, migrations, visualizers, comparator…
npm --prefix client test                 # client: Postman collection import
npm --prefix server run dev:fake-isc     # fake SailPoint ISC tenant on http://127.0.0.1:4010
```

The fake tenant serves the test fixture (`FAKE_ISC_TENANT=big` for a synthetic 80-source tenant). Point a solution's API URL at it, with a token-request authentication method on `/oauth/token` (any credentials), to try the visualizer without a real tenant.

### Dependency audit

`npm audit` reports **0 vulnerabilities** for `server/` and `client/`. At the root (Electron packaging only), 11 moderate and 1 high advisories remain, all from one cause: `electron-builder` (latest 26.x) still depends on old `minimatch` / `glob@7` / `rimraf@2` (also the source of the `inflight`, `glob`, `rimraf` and `boolean` deprecation warnings) and on `tar@7` (the high one, fixed only in `tar@8`). They run only on the machine that builds the `.exe`, against glob patterns from our own build configuration and archives it downloads itself, and are not shipped in the application. Forcing newer versions through `overrides` would break `@electron/asar`, which relies on the `minimatch` v3 API — they will go away with an `electron-builder` release that updates them.

## Delivery

### Docker

```bash
docker build -t identity-hub .
docker run -p 3000:3000 -v identity-hub-data:/data \
  -e MASTER_KEY=<64-hex-key> -e ACCESS_TOKEN=<random-token-of-32+-chars> identity-hub
```

Then open `http://<host>:3000/?access_token=<token>` once: the token is stored in an HttpOnly cookie and removed from the URL. API clients can send `Authorization: Bearer <token>` instead. Because the container listens on all interfaces, the server **refuses to start without `ACCESS_TOKEN`**. Set `ALLOWED_HOSTS` (comma-separated host names) to also restrict which host names are accepted.

Database migrations run automatically at container start; data lives in the `/data` volume.

### Portable Windows executable

```bash
npm run build:exe
```

Or double-click `build-exe.cmd` at the root. The script refuses straight away if the app is still
open (a running exe is locked, and the build would only fail at the very end), reports the file
and its size, and with `--smoke` starts the exe to check it actually serves its page before
closing it again:

```bash
npm run build:exe -- --smoke
```

`npm run dist` remains the raw electron-builder command the script wraps. Either produces
`release/IdentityHub-Portable-<version>.exe` — no installation and no admin rights required. The database, encryption key and uploads are stored in a `data/` folder **next to the executable**, so the app can travel on a USB stick. Place the exe in a writable folder (Desktop, Documents…), not in *Program Files*.

### Releases

Pushing a `vX.Y.Z` tag runs the *Release* GitHub Action: it builds the portable executable on Windows and publishes it, with the notes from `CHANGELOG-latest.md`, as a Release of the public repository `realARLEKIN/identityhub`. Only the executable is published there, never the source code.

## Documentation

| Document | What it holds |
|---|---|
| [`SPECIFICATION.md`](SPECIFICATION.md) | The specification: principles, architecture, data model, module rules, security, design decisions |
| [`GUIDE-BETA.md`](GUIDE-BETA.md) | Beta-tester guide (French): install, first steps, filing a request |
| [`client/src/content/guide/`](client/src/content/guide/) | The help guide shown in the app (English and French) |
| [`CLAUDE.md`](CLAUDE.md) | Contributor conventions |
| [`docs/proposals/`](docs/proposals/) | Specified but not built yet |
| [`docs/archive/`](docs/archive/) | Design documents of delivered features |

## Project structure

```
client/     React single-page application (pages, components, i18n, user guide)
server/     Express API, Prisma schema and migrations, services
electron/   Portable desktop bootstrap (embedded server, data folder, splash)
build/      Application icon and splash screen for packaging
scripts/    Build helpers (client copy, brand assets)
docs/       Mock-ups, README screenshots, delivered design documents (archive/) and proposals (proposals/)
```

## License

Proprietary. Copyright © 2026 Adrien COSSON. All rights reserved. No use, copy, modification or distribution without prior written permission: see [LICENSE](LICENSE).

## Security notes

- Credentials are encrypted with AES-256-GCM using `MASTER_KEY`; they are never exported in packages nor written to logs or the activity console.
- There is no login: the server listens on `127.0.0.1` by default and only answers requests whose `Host` is local (or listed in `ALLOWED_HOSTS`); write requests from another origin are rejected. This blocks DNS-rebinding and cross-site request attacks from web pages opened while the app runs.
- Exposing the server to a network (`HOST` other than loopback, as in Docker) requires an `ACCESS_TOKEN`.
- When a third-party API redirects to another origin, authentication headers are dropped before following the redirect.
- The app is served under a strict Content-Security-Policy, and uploaded files are served sandboxed and as attachments, so an SVG logo cannot run scripts in the application's origin.
- In the desktop app, links open in your system browser only for `http`, `https` and `mailto`; the window never navigates away from the application, and browser permission requests (camera, microphone, location, notifications) are denied.
- Never commit `.env`, `data/`, `*.db` or `*.key` files — they are excluded by `.gitignore`.
