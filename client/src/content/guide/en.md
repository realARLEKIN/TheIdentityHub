# User guide — Identity Hub

Identity Hub brings together, in a single local tool, the configuration of your identity platforms (IAM/IGA), the execution of their APIs and the supervision of your clients. This guide describes each menu; the **guided tour** walks through them in a minute and can be restarted from the home page or from this page.

> No account, no remote server: your data stays on your computer, in the `data/` folder next to the executable.

## Home
<!-- guide: id=home; route=/; tour=nav-home -->
The starting point, built around the client you work on.

- **Banner**: run supervision or compare environments in one click; the help guide and the guided tour sit on the right.
- **Client panel**: pick your client (recent ones first), then see its environments with their last health check: **Check all** (or the pulse icon on one environment) runs a health check, the play button opens supervision.
- **Jump back in**: your pinned shortcuts (change them with “Customize”) followed by the Toolbox tools you open most often.
- **Setup to finish**: shown only when an installed platform kit is missing parts, with a link to the packs.
- **Your workspace**: the number of clients, solutions, requests, dashboards… Each figure opens its menu.

## Clients and environments
<!-- guide: id=clients; route=/clients; tour=nav-clients -->
Your clients, their environments (one tenant per platform) and their credentials, encrypted on your computer.

- **Client cards**: each card lists the client’s environments (health from the last check) with two shortcuts on hover: **run supervision** and, when the solution is tied to a visualizer, **open the identity model** — loaded straight away (orange dot: calls to add to the catalog first).
- **Creating a client** opens its page directly; “Edit” changes its name, logo and description.
- **New environment**: pick the solution, the classification (production, test…), the tenant name, then enter the credentials. Tick **demo tenant** if the solution offers it (`-demo` URLs).
- **Create and test** checks authentication before saving: nothing is created if it fails, and a success offers to run a health check in Supervision.
- **Check all** tests the connection of every environment; the details appear in the console.
- **Run supervision**, at the end of each active row, opens Supervision on that environment and runs it straight away.
- **Deactivate or delete** an environment from its page: unticking “Environment active” sets it aside without losing anything, **Delete** erases it for good along with its credentials.
- **Flow matrices**: map zones, systems and connections, and the diagram draws itself. Zones can be nested (a VLAN inside a datacenter), links route around systems and take their protocol's colour. Click a system or a connection to edit it; drag from one system to another to create one. Excel import/export, and “Define as template” to reuse an architecture.

## Supervision
<!-- guide: id=supervision; route=/supervision; tour=nav-supervision -->
Pick a client and an environment, run: every dashboard of its solution executes at once.

- Widgets are grouped by family: figures, charts, tables.
- A **compliance level** colours a tile green, amber or red according to its thresholds.
- Click a tile to see its rows in detail.
- Each source is called only once, even when several widgets use it.
- **The last supervision is kept**: go to another menu and come back, the results are still there and nothing is re-run. The time it ran is shown above them. They are cleared when you quit the application, and never written to disk.
- **No dashboard yet** for the environment's solution: the page says so before anything runs and offers to **install the solution's pack** (ready-made dashboards) or define a dashboard.
- A tile's **refresh** icon re-runs its source only: every widget using it updates, everything else stays put. Handy to follow one change without re-running everything.

## Specifications
<!-- guide: id=specifications; route=/specifications; tour=nav-specifications -->
Write the specification of an integration from its key data, then send the document to the client.

- **Read an existing tenant** to rebuild the specification of a client who already runs SailPoint ISC or Saviynt EIC, or **fill it in step by step** from a standard model.
- **Architecture** is drawn from the client's flow matrix. Edit a system or a flow here or on the matrix: it is the same data. A virtual appliance cluster is a zone: list its appliances and their addresses, and their shared flows stay on one line.
- **Interface contracts** describes each connected system in the same parts (eight for SailPoint ISC, eleven for Saviynt), from its settings and HTTP requests to its access profiles. **Read from the tenant** fills one per source. Secrets are only counted, and a value that looks like a password or key is hidden and becomes a question. Check a contract before you send it.
- **Accessing the IGA** says how people sign in to the platform, which values the two teams exchange for single sign-on, the sign-in rules and the platform roles. **Read from the tenant** gives the number of people per role, never their names. Click a line to change it.
- **Branding** shows, brand by brand, the logo, colours, name and messages people see, in light and dark mode. Click a line to change it or to add a logo file.
- **Certifications** shows, campaign by campaign, who reviews which access, when, and what follows a refusal. **Reporting** lists the reports sent by email, those taken when needed, and how long events are kept. Click a line to change it.
- **Identity model** says where each attribute comes from, for each identity type, and lists the lifecycle states.
- **Lifecycle events** draws what happens when someone joins, moves, changes or leaves. Add steps by click or drag and drop, click one to edit it, and give an identity type its own flow when it differs. **Read from the tenant** fills the events from an existing setup and replaces only what you tick. It brings only what the tenant contains: states with the dates or values that lead to them, accounts, roles and workflows, disabled ones included. What the tenant does not say stays a question.
- **Business processes** describes what people start themselves: name change, contract extension, access request… Read from a tenant, they are the workflows started by a launcher, a form or another system, and the access request settings. The usual ones the tenant lacks are marked *Not on the tenant*: describe them, or remove them.
- **Notifications** says who is told what, and when: emails sent by workflows, and the standard messages that were changed, turned off or copied to someone. The others are counted in one sentence; open the list to describe one. Words in brackets are filled in for each message.
- **Background schedules** lists what runs on its own and when: aggregations, workflows, searches and campaigns. **Read from the tenant** fills it in, disabled ones included. Schedules you added yourself stay.
- Click a status to write what is still unknown and who can answer. Open points are listed at the end of the document.
- **Document** shows the result and downloads it as a Word file.

## Procedures
<!-- guide: id=procedures; route=/procedures; tour=nav-procedures -->
Your operating procedures in Markdown, organised by solution and tags, printable to PDF.

- Three modes: edit, side by side, preview.
- Tags you already use are suggested as you type.
- “Print” produces a complete document: choose “Microsoft Print to PDF”.
- “Duplicate” creates a variant from an existing procedure.

## Bulk operations
<!-- guide: id=bulk; route=/bulk-operations; tour=nav-bulk -->
Replay a chain of calls for every row of a CSV file: create hundreds of accounts, revoke a list of accesses, open tickets. One menu, two tabs: **Run** and **Scenarios**.

- **Run**: pick the client — only the scenarios its environments can serve are offered. The tenant is selected for you when there is only one. The screen then shows the steps that will fire, and asks for the file.
- **Without a file**: a scenario that reads no column — say, a first step that lists the accounts to process itself — runs straight away, once. The file section is then marked “(optional)”. The preview and the guard-rails, which work row by row, need a file.
- **Your file never leaves the page**: it is read in the browser, and only the retained rows are sent at launch. They are released once processing ends.
- **Headers are checked before any call**: a required parameter with nothing feeding it blocks the launch, and the screen names it.
- **Preview**: every row resolved into the real call, without sending anything. Use it before any batch.
- **Guard-rails** (collapsed): a pilot run on the first N rows, and a circuit breaker after X consecutive failures.
- The **side panel** follows the batch live and lists every failed row with its reason; the failures CSV can be dropped back in once the cause is fixed.
- **Files to upload**: when a step expects a file, attach them at launch. A CSV column names them (one file per row), or a fixed value (the same one for all). A referenced but missing file blocks the launch.
- **Scenarios**: the chain of steps, drag and drop. A step targets a request, a sequence or a **capability**, from **any solution** — one scenario can read on one platform and write on another. Give a value from the response an alias (`teamId`) so a later step can reuse it.

## Toolbox
<!-- guide: id=toolbox; route=/toolbox; tour=nav-toolbox -->
Standalone tools for your data: format, convert to CSV, test a JSON path, deduplicate, compare two contents.

- **JSON / XML formatter**: pretty-print, validate, auto-fix JSON.
- **JSON / XML → CSV**: flattens objects and arrays, Excel compatible.
- **JSONPath tester**: evaluates your expressions live.
- **Data quality**: groups similar values (typos, letter case) so you can fix them.
- **Comparator**: compares two contents — pasted, imported or fetched by an API call — key by key for JSON, or **line by line, side by side**. Line by line aligns both versions, hatches what exists on one side only and highlights just the characters that changed. **Ignore formatting** (on by default) disregards a JSON's indentation and spacing, without ever hiding a real difference; **Differences only** folds identical lines, unfolded with one click.
- Your data never leaves your computer; a star pins your favourite tools.

## Active client
<!-- guide: id=activeClient; tour=active-client -->
Pick the client you are working on once, at the top of the screen: Home, Supervision, Bulk operations and the visualizers then show only its environments.

- Switching client clears the environment selected on a screen, so nothing runs against another client's tenant by mistake.
- Opening a client (its card, or the search) makes it the active client; its three most recent ones come first in the list.
- **All clients** lifts the filter. The environment comparator stays open to every client through **Other client…**, and suggests the pairs of the active client on the same solution.

## Global search
<!-- guide: id=search; tour=header-search -->
Find a client, environment, screen, solution, request, procedure or tool from any screen: press `Ctrl K` (or `/`) or click the search box.

- Results are **grouped** (Clients, Environments, Pages, Actions, then configuration content); those starting with what you typed come first.
- Environments read as *Solution · class*, with the tenant, the client and the last health status underneath.
- **Act without opening**: the highlighted result shows its actions — *Run supervision* and *Check* on an environment, *Make active* on a client. `Tab` moves through them, `Enter` runs the chosen one (or opens the result).
- With an empty box, the palette lists your **recent** items and the actions, such as checking every environment of the active client.

## Activity console
<!-- guide: id=console; tour=console -->
The log of what the application does: health checks, API executions, field detections.

Expand it at the bottom of the screen. A badge flags unread errors. Credentials and tokens never appear in it.

## Authentication methods
<!-- guide: id=authMethods; route=/admin/auth-methods -->
Describe once how a platform authenticates, then reuse that method for several solutions.

A tab of the **Solutions** menu.

- **Token request** (OAuth2-style or JSON login): the request, token extraction and injected header are fully configurable.
- **Basic**: username and password.
- **Custom**: free headers (API key…).

Fields marked as secret are never shown in clear again.

## Solutions
<!-- guide: id=solutions; route=/admin/solutions -->
A solution is a type of platform (SailPoint ISC, Saviynt…): its URLs and its authentication method.

URLs are templates: `{tenant}` is replaced by the environment's tenant, and `{demo}` by `-demo` for a demo tenant.

## API catalog
<!-- guide: id=apiCatalog; route=/admin/api-catalog; tour=nav-api-catalog -->
Your library of requests and sequences, runnable on any environment of the solution.

- **Pick the solution** at the top right: the picker searches every solution and shows how many requests each has.
- **Empty catalog**: when the solution has a platform kit (SailPoint ISC, Saviynt), the page offers to **set it up** — it lists the features it unlocks and previews its folders in the tree. Without a kit, browse the packs; you can also import a Postman collection or start from a blank request.
- **New** (next to the filter) creates a request or a folder, or imports a Postman collection.

- **Requests**: method, path, parameters, body, pagination and **extraction** (the fields to keep, including `list[].field` inside a list of objects).
- **Sequences**: chain a list, then one request per item (list → detail).
- **Capability**: bind a request to an output contract; “+” creates it without leaving the screen.
- **Folders and subfolders**: arrange requests and folders by drag-and-drop, at any depth. Dropping on the middle of a folder puts the item inside it; a folder cannot go into one of its own subfolders. Deleting a folder deletes nothing else: its content moves up one level.
- **Import a Postman collection** (v2.0 / v2.1): drop the `.json`, tick the folders and requests to bring over, and they arrive organised as in Postman. The file is not uploaded; no token, authentication header or variable value is imported (the solution provides authentication); each `{{variable}}` becomes a parameter filled in at run time. A parameter or header **disabled** in Postman becomes an **optional filter** (not sent when left empty); an `offset` / `limit` pair prefills **pagination**. A **form-data** body becomes a *Form-data (multipart)* body; a file field becomes a **File** parameter, chosen at run time. Before importing, a **yellow panel** lists what will not be imported exactly as is and why; “Show only these” filters the tree to those requests.
- **After the import**, attach the requests to capabilities: the collection's example responses suggest a contract (field names and types, detected in the browser). A sensitive value written in clear text (password, token) becomes a parameter, never imported.
- **Upload a file**: declare a *File* parameter and use it alone as the value of a *Form-data* body field (`document` = `{doc}`). The file is chosen at run time; it is never saved.
- Duplication, confirmation before sensitive calls.

## Capabilities
<!-- guide: id=capabilities; route=/admin/api-capabilities -->
A named output contract (for example `sources.list`) that dashboards and tools consume, whatever the platform.

A tab of the **API catalog** menu.

- **Detect fields** runs a request and suggests the fields it finds: names and types only, never values.
- A list of objects is described item by item: `conditions[].attribute`.

## SailPoint ISC identity model
<!-- guide: id=iscIdentity; route=/visualizers/isc-identity; tour=nav-isc-identity -->
How each identity attribute is computed, from which sources, and where it is provisioned — read straight from a SailPoint ISC tenant.

- **Tie**: in Configuration › Solutions, set the visualizer “ISC identity model” on your SailPoint ISC solution. Its environments then offer the shortcut from the client cards and page, and the visualizer lists only them.
- **Prepare**: pick the environment, then the **API calls** tab. The visualizer reads the tenant only through the API catalog; **Add the missing calls** creates them in the solution (“Identity model (visualizer)” folder), editable afterwards like any request. Calls you already had are kept.
- **Load the model** reads sources, schemas, identity profiles, identity attributes, transforms, provisioning policies (every usage type), attribute sync and rules. Cloud rule source comes from an SP-Config export (`sp:config:read` scope). Nothing is written to the tenant or to disk: the model stays in memory until you quit.
- **Flow**: five lanes, from the source account attribute to the target account. Click an attribute, a transform or a rule: its lineage stays lit and the panel explains how it is computed (per identity profile) and where it is provisioned. Filters: identity profile, and one layer per usage type (create, update, enable, disable…, attribute sync).
- **Focus**: while something is selected, a bar at the top of the canvas offers **Dim others** (default) or **Hide others** — only the lineage stays, reframed at a readable zoom. Press `H` to switch, `Esc` to clear; the choice is remembered.
- **Search** (press `/`): attribute names, transforms, rules, and even inside definitions (“@acme.com”). Questions such as “where is email provisioned” or “how is department computed” jump straight to the answer.
- **Matrix**: one row per identity attribute, where it comes from and where it goes; click to open it in the flow, **Export to CSV** for design documents.
- **Checks**: attributes never populated, round trips (written to a target, then read back), attribute missing from its source schema, transform not found, rule whose inputs cannot all be read.

## Dashboards
<!-- guide: id=dashboards; route=/admin/dashboards; tour=nav-dashboards -->
Build widgets (tile, gauge, pie, bars, table), then assemble them into dashboards per solution.

- **Criteria**: filter rows before computing (`equals`, `contains`, greater than…). A **criterion on a list** tests the fields of one same item.
- **Date criteria**: `today - 30d`, `now - 12h`, `today - 1mo`. The “?” button details the conventions.
- **Mappings**: turn `1` / `0` into “OK” / “Failed” with a **severity** — Good, Neutral, Warning, Serious or Critical — that colours the slice or tile. Pick a mapped field as **severity field** to also tint the rows of the detail view.
- **Compliance**: a direction (lower is better, or the opposite) and two thresholds.
- Preview on a reference environment before publishing to Supervision.

## Matrix templates
<!-- guide: id=matrixTemplates; route=/admin/flow-matrix-templates -->
Reusable reference architectures to start a client's flow matrix.

Create them here, or from an existing matrix with “Define as template”. Applying a template replaces the matrix content.

A template is edited just like a matrix: nested zones, click to edit a system or a connection, drag to draw a connection, Excel import/export.

## Packs
<!-- guide: id=packs; route=/admin/packs -->
Ready-made configurations to install in one go: authentication method, solution, API calls, dashboards, procedures.

A tab of the **Solutions** menu.

- **Built-in**: the SailPoint ISC and Saviynt EIC kits.
- **Registry**: packs published in a public repository. Paste the address of its *index.json*; the server downloads each pack, checks its fingerprint against the index and validates it before you see it.
- **Install** or **Update** opens the import preview with the pack loaded: you see every object and choose what to do with each conflict before anything is written. The installed version is noted, and a newer one is flagged.
- To publish your own: **Import / Export › Export**, turn on **Save as a marketplace pack**, then add the file to the registry. A pack never contains clients, environments or credentials.

## Import / Export
<!-- guide: id=importExport; route=/admin/import-export -->
Share your configurations as a JSON package — never the credentials.

A tab of the **Settings** menu.

- **Export**: add objects to the cart (type, filter, header checkbox to select all); their dependencies follow automatically.
- **Import**: a preview flags conflicts; for each one, choose to skip, overwrite or duplicate.

## Settings
<!-- guide: id=branding; route=/admin/settings; tour=nav-settings -->
How the application looks and behaves, the assistant, and the import / export of configurations: one menu, three tabs.

- **Appearance**: five suggested colours or your own (it also tints the sidebar and the Home banner), three contrast levels, logo.
- **Execution**: the HTTP methods that ask for confirmation, the cap on fetched items, rows per page, supervision and bulk-operation parallelism.
- One row per setting, with an **index on the left**: type in *Find a setting* to narrow the list, click an entry to jump to it. The ⓘ next to a setting explains it in full.
- Changes wait in a **save bar** that lists them: **Save** or **Discard**. The colour shows in a **live preview**, the contrast applies straight away and reverts if you discard or leave. The logo is saved as soon as it is uploaded.
- **Reset to defaults** (last section) restores the colour, contrast, logo and execution settings; the assistant and the pack registry are not affected.
- Light / dark theme, **style**, language and **zoom** are set in the **Display** menu at the bottom of the sidebar. Styles are a personal choice on this computer: **Midnight** follows the primary colour, **Aurora** (teal to violet, animated banner) brings its own colour. Zoom also responds to `Ctrl + wheel`, `Ctrl +`, `Ctrl -`, and `Ctrl 0` to return to 100%.

## Duplicating an object
<!-- guide: id=duplicate -->
The “Duplicate” button creates a copy ready to edit: widget, dashboard, request, sequence, capability, procedure, matrix template, authentication method, Solution.

The copy uses the **saved** version: save your changes first. A copied request or sequence implements no capability, and a copied widget is added to no dashboard.

**Duplicating a Solution** copies everything that describes it: URLs, logo, API catalog (folders, requests, sequences), widgets, dashboards and procedures. Choose the copy's authentication method:
- **use the same one**: both Solutions share it, so editing it affects both;
- **duplicate it**: the copy gets its own method, editable without touching the original.

Client environments, and their credentials, are never copied.

## Help guide
<!-- guide: id=guide; route=/guide; tour=nav-guide -->
This guide, always available at the bottom of the sidebar, and the guided tour to restart whenever you like.
