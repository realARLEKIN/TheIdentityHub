# User guide — Identity Hub

Identity Hub brings together, in a single local tool, the configuration of your identity platforms (IAM/IGA), the execution of their APIs and the supervision of your customers. This guide describes each menu; the **guided tour** walks through them in a minute and can be restarted from the home page or from this page.

> No account, no remote server: your data stays on your computer, in the `data/` folder next to the executable.

## Home
<!-- guide: id=home; route=/; tour=nav-home -->
The starting point: a count of your objects, your shortcuts and the guided tour.

- **At a glance**: the number of customers, environments, requests, dashboards… Each card opens its menu.
- **Shortcuts**: pin the menus and tools you use most with “Customize”.
- **Most used tools**: the Toolbox tools you open most often.

## Customers and environments
<!-- guide: id=clients; route=/clients; tour=nav-clients -->
Your customers, their environments (one tenant per platform) and their credentials, encrypted on your computer.

- **Creating a customer** opens its page directly; “Edit” changes its name, logo and description.
- **New environment**: pick the solution, the classification (production, test…), the tenant name, then enter the credentials. Tick **demo tenant** if the solution offers it (`-demo` URLs).
- **Create and test** checks authentication before saving: nothing is created if it fails, and a success offers to run a health check in Supervision.
- **Check all** tests the connection of every environment; the details appear in the console.
- **Flow matrices**: map zones, systems and connections, and the diagram draws itself. Excel import/export, and “Define as template” to reuse an architecture.

## Supervision
<!-- guide: id=supervision; route=/supervision; tour=nav-supervision -->
Pick a customer and an environment, run: every dashboard of its solution executes at once.

- Widgets are grouped by family: figures, charts, tables.
- A **compliance level** colours a tile green, amber or red according to its thresholds.
- Click a tile to see its rows in detail.
- Each source is called only once, even when several widgets use it.

## Procedures
<!-- guide: id=procedures; route=/procedures; tour=nav-procedures -->
Your operating procedures in Markdown, organised by solution and tags, printable to PDF.

- Three modes: edit, side by side, preview.
- Tags you already use are suggested as you type.
- “Print” produces a complete document: choose “Microsoft Print to PDF”.
- “Duplicate” creates a variant from an existing procedure.

## CSV runner
<!-- guide: id=csv-runner; route=/csv-runner; tour=nav-csv-runner -->
Replay a chain of calls for every row of a CSV file: create hundreds of accounts, revoke a list of accesses, attach identities to roles.

- **Your file never leaves the page**: it is read in the browser, and only the selected rows are sent when the run starts. They are released once processing ends.
- **Headers are checked before any call**: if a required parameter is fed by nothing, the screen names it and the launch stays blocked.
- **Preview**: every row resolved into the real call, without sending anything. Use it before any batch.
- **Pilot run** (the first N rows) and **circuit breaker** (stop after X consecutive failures) to limit the damage.
- The **side panel** follows the batch live and lists every failed row with its reason; the failures CSV can be dropped back in once the cause is fixed.
- The flows themselves are designed under **Administration → CSV flows**.

## Toolbox
<!-- guide: id=toolbox; route=/toolbox; tour=nav-toolbox -->
Standalone tools for your data: format, convert to CSV, test a JSON path, deduplicate, compare two environments.

- **JSON / XML formatter**: pretty-print, validate, auto-fix JSON.
- **JSON / XML → CSV**: flattens objects and arrays, Excel compatible.
- **JSONPath tester**: evaluates your expressions live.
- **Data quality**: groups similar values (typos, letter case) so you can fix them.
- **Comparator**: compares a capability's output between two environments.
- Your data never leaves your computer; a star pins your favourite tools.

## Global search
<!-- guide: id=search; tour=header-search -->
Find a customer, solution, environment, request, procedure or tool from any screen.

Type a few letters: results starting with what you typed come first. Move with the keyboard and press Enter.

## Activity console
<!-- guide: id=console; tour=console -->
The log of what the application does: health checks, API executions, field detections.

Expand it at the bottom of the screen. A badge flags unread errors. Credentials and tokens never appear in it.

## Authentication methods
<!-- guide: id=authMethods; route=/admin/auth-methods -->
Describe once how a platform authenticates, then reuse that method for several solutions.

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

- **Requests**: method, path, parameters, body, pagination and **extraction** (the fields to keep, including `list[].field` inside a list of objects).
- **Sequences**: chain a list, then one request per item (list → detail).
- **Capability**: bind a request to an output contract; “+” creates it without leaving the screen.
- Drag-and-drop ordering, duplication, confirmation before sensitive calls.

## Capabilities
<!-- guide: id=capabilities; route=/admin/api-capabilities -->
A named output contract (for example `sources.list`) that dashboards and tools consume, whatever the platform.

- **Detect fields** runs a request and suggests the fields it finds: names and types only, never values.
- A list of objects is described item by item: `conditions[].attribute`.

## CSV flows
<!-- guide: id=csv-flows; route=/admin/csv-flows; tour=nav-csv-flows -->
The chain of calls the CSV runner replays for every row of a file, attached to a solution.

- **A step** targets a request, a sequence or a **capability** — the latter makes the flow portable across platforms.
- **Inputs**: each parameter is fed by a column of the file, an earlier step's output, or a fixed value. The column name is the one in your file, not the parameter's.
- **Outputs**: give a value from the response an alias (`teamId`) so a later step can reuse it, on the same row.
- **On error**: stop the row (default) or carry on with the next steps.
- Drag steps to reorder them; the **overview** shows the chain and what travels from one step to the next.

## Dashboards
<!-- guide: id=dashboards; route=/admin/dashboards; tour=nav-dashboards -->
Build widgets (tile, gauge, pie, bars, table), then assemble them into dashboards per solution.

- **Criteria**: filter rows before computing (`equals`, `contains`, greater than…). A **criterion on a list** tests the fields of one same item.
- **Date criteria**: `today - 30d`, `now - 12h`, `today - 1mo`. The “?” button details the conventions.
- **Mappings**: turn `1` / `0` into “OK” / “Failed” with a colour.
- **Compliance**: a direction (lower is better, or the opposite) and two thresholds.
- Preview on a reference environment before publishing to Supervision.

## Matrix templates
<!-- guide: id=matrixTemplates; route=/admin/flow-matrix-templates -->
Reusable reference architectures to start a customer's flow matrix.

Create them here, or from an existing matrix with “Define as template”. Applying a template replaces the matrix content.

## Import / Export
<!-- guide: id=importExport; route=/admin/import-export; tour=nav-import-export -->
Share your configurations as a JSON package — never the credentials.

- **Export**: add objects to the cart (type, filter, header checkbox to select all); their dependencies follow automatically.
- **Import**: a preview flags conflicts; for each one, choose to skip, overwrite or duplicate.

## Branding and execution
<!-- guide: id=branding; route=/admin/branding -->
Adjust the look (colour, contrast, logo) and the behaviour (confirmation before execution).

- **Branding**: five suggested colours or your own, three contrast levels, logo.
- **Execution**: the HTTP methods that ask for confirmation before the call.
- Light / dark theme and language are set at the bottom of the sidebar.

## Duplicating an object
<!-- guide: id=duplicate -->
The “Duplicate” button creates a copy ready to edit: widget, dashboard, request, sequence, capability, procedure, matrix template.

The copy uses the **saved** version: save your changes first. A copied request or sequence implements no capability, and a copied widget is added to no dashboard.

## Help guide
<!-- guide: id=guide; route=/guide; tour=nav-guide -->
This guide, always available at the bottom of the sidebar, and the guided tour to restart whenever you like.
