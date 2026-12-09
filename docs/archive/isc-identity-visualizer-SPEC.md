# SailPoint ISC Identity Visualizer: specification (v1)

> Status: **v1 delivered** (batches 1–6, see §10); review decisions in §11. The visual mock is
> [`mock.html`](../isc-identity-visualizer/mock.html) (open it in a browser), and it is also published as an artifact for review.
> First iteration targets **SailPoint Identity Security Cloud (ISC)** only.

## 1. Purpose

In ISC, an identity attribute value is the end of a chain:

```
source account attribute ──(1:1 · transform · rule)──► identity attribute  [identity profile]
identity attribute ──(identityAttribute · transform · generator rule)──► target account attribute
                       [Create profile · Update policy · Attribute sync]
```

Today, answering *"where is `email` provisioned?"* or *"how is `cloudLifecycleState` computed, from which
source attribute?"* means opening identity profiles, transforms (often nested), provisioning policies and
attribute sync settings one by one, across several screens and APIs.

The visualizer loads all of this from a tenant once, builds a **lineage graph** of the identity model and shows it as:

1. **Flow**: an n8n-like canvas in five lanes (sources → identity profile mappings → identity attributes →
   provisioning logic → target accounts). Selecting anything lights its full upstream and downstream lineage.
2. **Matrix**: one row per identity attribute, with columns for *computed from* (per identity profile) and
   *provisioned to* (per target source, with the mechanism).
3. **Explanation panel**: plain-language answers for the selection ("How it is computed", "Where it is
   provisioned", "Fed by", "Feeds"), with the raw transform JSON.
4. **Search**: across attribute names, transform and rule names, and transform definitions. Search
   also understands *where…provisioned* and *how…computed* questions.

It is read-only. It never writes to the tenant.

## 2. Questions it must answer (acceptance scenarios)

| # | Question | Where the answer appears |
|---|---|---|
| Q1 | Where is identity attribute **X** provisioned? | Panel → *Where it is provisioned*: target source, account attribute, via (transform/rule or direct), mechanisms C/U/S |
| Q2 | How is identity attribute **X** computed, from which source attribute(s)? | Panel → *How it is computed*, **per identity profile**, as a tree down to source account attributes |
| Q3 | What feeds target account attribute **Y** on source **Z**? | Select the target row → *Fed by* tree back to source attributes |
| Q4 | What depends on source attribute **S**? (impact analysis before changing a source schema) | Select the source row → identity attributes and target accounts reached |
| Q5 | Which transforms use **"@acme.com"** / a given lookup value? | Search matches inside transform definitions |
| Q6 | Which identity attributes are never populated / never provisioned? | Panel *Checks* + Matrix empty cells |
| Q7 | Which values make a round trip (generated on a target, then read back as a source)? | ↻ badge + check in the panel |

## 3. Scope

**In v1**
- One environment (tenant) at a time, picked like in Supervision.
- Objects: sources (+ account schema), identity profiles (attribute mappings), identity attribute catalog,
  transforms (recursively resolved), provisioning policies of every source (**all usage types**: Create,
  Update, Enable, Disable, Delete, Change password, Unlock…), attribute sync configuration of every source,
  **rules with their source code** (connector rules directly, cloud rules through the SP-Config export).
- Views: Flow, Matrix, API calls (readiness). Search. Explanation panel. Filters: identity profile (default
  **All**), one layer per usage type + Attribute sync.
- Source account attributes are shown **only when something uses them**.

**Out of v1**, as candidates for later iterations
- Lifecycle states (account actions per LCS), roles / access profiles / entitlements, correlation config,
  workflows, before-provisioning rules' effects.
- Other platforms (Saviynt…): the graph model (§6) is platform-neutral, but parsers are ISC-specific.
- Editing anything on the tenant.

## 4. Where it lives in Identity Hub

- **Route** `/visualizers/isc-identity`, under a new **Visualizers** sidebar section (decided; room for later
  platform visualizers). Breadcrumb *Visualizers › SailPoint ISC identity model*.
- **Entry points**: the sidebar, plus a *Visualize identity model* action on an environment row of a client
  (only for environments whose solution implements the required capabilities).
- **Rendering**: React Flow (`@xyflow/react`, already used by flow matrices) for the canvas. *Built in batch 4:* the
  layout is computed directly (`pages/visualizers/isc/layout.ts`) instead of with `elkjs`: the five lanes are fixed and row heights
  known, and logic nodes sit at the mean height of what they connect. This avoids loading the 1.4 MB layout engine.
- **i18n**: every string in `fr.json` and `en.json`.
- **Theme / zoom / branding**: inherits the app's tokens; colors per object kind come from semantic tokens,
  not hard-coded.

## 5. Data: API calls declared in the API catalog

The visualizer **never calls ISC directly**. It consumes **capabilities**, exactly like dashboards. Each capability is
implemented by a request or a sequence of the **SailPoint ISC** solution in the API catalog, so the calls
are visible, editable and testable in the catalog, and they use the solution's authentication method.

### 5.1 Capabilities

| Capability key | Kind | Implemented by | ISC endpoint | Notes |
|---|---|---|---|---|
| `isc.sources.list` | collection | request | `GET /v3/sources` | paginated `offset_limit` (limit 250). Fields: `id, name, type, connectorName, authoritative, owner.name` |
| `isc.sources.schemas` | collection | request, run per source (`sourceId`) | `GET /v3/sources/{sourceId}/schemas` | keep the `account` schema only. Fields: `sourceId, sourceName, schemaName, attributes[].name, attributes[].type, attributes[].isMulti` |
| `isc.identityProfiles.list` | collection | request | `GET /v3/identity-profiles` | Fields: `id, name, priority, authoritativeSource.id/name, identityAttributeConfig.attributeTransforms[]` (raw, parsed server-side) |
| `isc.identityAttributes.list` | collection | request | `GET /v2024/identity-attributes` (also `beta`) | Fields: `name, displayName, standard, type, multi, searchable, system`. Version header handling per the solution's catalog |
| `isc.transforms.list` | collection | request | `GET /v3/transforms` | paginated. Fields: `id, name, type, internal, attributes` (raw) |
| `isc.provisioningPolicies.list` | collection | request, run per source (`sourceId`) | `GET /v3/sources/{sourceId}/provisioning-policies` | Fields: `sourceId, sourceName, usageType, name, fields[]` (raw) |
| `isc.attributeSync.get` | item | request, run per source (`sourceId`) | `GET /beta/sources/{sourceId}/attribute-sync-config` | Fields: `source.id/name, attributes[].name (identity attr), .target (account attr), .enabled` |
| `isc.connectorRules.list` | collection | request | `GET /beta/connector-rules` | Fields: `id, name, type, sourceCode.script` |
| `isc.spConfig.exportStart` | item | request | `POST /beta/sp-config/export` | body `{ "includeTypes": ["RULE"], "description": "Identity Hub visualizer" }`. Returns the job `jobId`. **Read-only despite POST**: the catalog request sets *confirmation* to *never* (existing per-request override) |
| `isc.spConfig.exportStatus` | item | request | `GET /beta/sp-config/export/{id}` | Fields: `jobId, status` (`NOT_STARTED`, `IN_PROGRESS`, `COMPLETE`, `FAILED`…) |
| `isc.spConfig.exportDownload` | item | request | `GET /beta/sp-config/export/{id}/download` | `objects[]` raw: each `{ self: { name, type }, object: { name, type, sourceCode: { script } } }` |

> Per-source calls are **requests with a `sourceId` parameter** (built in batch 1, instead of the sequences
> first planned): the visualizer replays them for every source, with the *supervision concurrency* setting, and
> keeps per-source failures (source name + reason) instead of failing the whole capability. Each one can also be run
> on its own in the catalog by entering a source id. A tenant with 80 sources means about 3 × 80 calls.

Fields marked *raw* are declared as `object` in the contract (`raw` field, like `sources.get`). Parsing happens
server-side in the visualizer service, not in extraction mappings: the structures are recursive.

### 5.2 Seeding the calls ("ISC starter pack", built in batch 1)

The calls must exist **before** the first use and be visible in the catalog:

- The pack is defined in code (`server/src/services/visualizers/isc/starterPack.ts`): 11 capabilities and the
  requests implementing them. `POST /api/visualizers/isc/install { solutionId }` adds to **any** solution, whatever its
  name, what it lacks:
  - a capability whose key already exists is reused, never modified;
  - a capability the solution already implements (with a request or a sequence, even hand-made) is left as is;
  - new requests go to the *Identity model (visualizer)* root folder of that solution's catalog, and a name already
    taken gets a `(2)` suffix.
- The **API calls** tab lists each capability, its call (with the API version), what it is used for, whether the
  environment's solution implements it (with a link to the request in the catalog), and the result of the last load. The
  **Add the N missing calls** button runs the installation. The assistant can also create calls through its *propose → apply* actions.
- Capabilities are **not** auto-created at startup: the catalog belongs to the user (same rule as
  `capabilities.seed.ts`).

### 5.3 Endpoint versions

ISC exposes several versions (`v3`, `beta`, `v2024`/`v2025` with `X-SailPoint-Experimental` on some).
The pack uses the most stable path known at implementation time. The catalog stays the single place to
adjust a path, a version or a header without touching code. **To verify against
developer.sailpoint.com during implementation**: the identity attributes path (beta vs v2024/v2025) and whether
attribute sync has left beta.

### 5.4 Rules and their source code (in v1)

Identity profile mappings and provisioning fields reference rules **by name**
(`{"type":"rule","attributes":{"name":"…"}}`). v1 loads their **source code**:

- **Connector rules**: `isc.connectorRules.list` returns them with `sourceCode.script`.
- **Cloud rules** (IdentityAttribute, AttributeGenerator, Correlation…): only exposed by the SP-Config export,
  an **asynchronous job**. The visualizer service orchestrates three catalog capabilities, so the calls stay
  visible and editable in the catalog:
  1. `isc.spConfig.exportStart`, which returns a `jobId`;
  2. `isc.spConfig.exportStatus` with `{id}`, polled every 2 s (timeout 120 s, adjustable) until `COMPLETE`;
     `FAILED` or a timeout becomes a warning, not an error;
  3. `isc.spConfig.exportDownload` with `{id}`, keeping the objects of type `RULE`.
  The export only returns client-developed rules (not SailPoint built-in or templated ones). Those stay
  name-only, marked *built-in*.
- **Permissions**: the export needs the `sp:config:read` scope on the client credentials (or ORG_ADMIN). Without
  it, the three capabilities show *Error* in the API calls view, and rules fall back to name + usages.
- **Finding the inputs** of a rule from its BeanShell source (static analysis, best effort):

  | Pattern in the source | Input found |
  |---|---|
  | `link.getAttribute("X")` (IdentityAttribute rule) | account attribute `X` of the source the profile mapping points to |
  | `identity.getAttribute("X")`, `identity.getStringAttribute("X")` | identity attribute `X` |
  | `idn.getAccountAttribute("Source", "X")`, `idn.getRawAccountAttribute(...)` | account attribute `X` of `Source` |
  | `$X` in an `AttributeGenerator` field `template` | identity attribute `X` |
  | constants like `"inactive"` returned | listed as possible output values in the panel |

  Inputs found this way are drawn as **dotted** links ("read from rule source"). A call with a computed
  attribute name (variable instead of a string literal) cannot be resolved, so the rule gets a
  `RULE_DYNAMIC_INPUTS` check ("some inputs could not be read").
- The panel shows the source with the matched calls highlighted (see mock).
- *Built in batch 3:* `rulesExport.service.ts` (start / poll / download, run in parallel with the other calls,
  never blocking), `ruleSource.ts` (comment- and string-aware analysis, constants resolved, the position of every recognized
  call kept for highlighting) with its tests, and two more checks: `RULE_DYNAMIC_INPUTS` (an attribute name
  computed in the code) and `RULE_SOURCE_UNAVAILABLE` (a rule missing from a successful export, typically one provided by SailPoint).
  `link` reads in an IdentityAttribute rule are attributed to the **authoritative source of each identity profile** that
  calls the rule.
- Rule sources are configuration, held in memory like the rest of the model. They are never sent anywhere,
  and never to the assistant unless the user asks for that rule.

## 6. Lineage model (server)

A new service `server/src/services/visualizers/isc/` turns the capability outputs into a **platform-neutral
graph**. *(Built in batch 2: `model.ts`, tests in `model.test.ts` with the `__fixtures__/acme.ts` tenant, run with `npm --prefix server test`; `npm --prefix server run dev:fake-isc` serves that tenant on port 4010 for manual testing.)*

Implementation notes: ports are written `<nodeId>|<attribute>`; a named transform gets **one node per usage** (the identity attribute or target field it produces), so a generic transform reused with different implicit inputs never mixes lineages. It is a pure, unit-tested function `buildIdentityModel(raw) → IdentityModel`.

```ts
type NodeKind = "source" | "identity" | "target" | "transform" | "rule";
type Port = string;            // "<nodeId>.<attribute>" for attribute rows, "<nodeId>" for logic nodes

interface IdentityModel {
  nodes: Array<{
    id: string; kind: NodeKind; title: string; subtitle?: string;
    rows?: Array<{ name: string; type?: string; mechanisms?: ("C" | "U" | "S")[]; roundTrip?: Port; used: boolean }>;
    logic?: { type: string; explain: string; definition: unknown; nested?: string[] };  // transform/rule nodes
  }>;
  edges: Array<{
    from: Port; to: Port;
    profileId?: string;                    // identity mapping edges belong to an identity profile
    mechanism?: ("C" | "U" | "S")[];       // provisioning edges
    usageType?: string;                    // raw provisioning policy usage type
  }>;
  profiles: Array<{ id: string; name: string; authoritativeSourceId: string; priority: number }>;
  checks: Array<{ code: "UNMAPPED_ATTRIBUTE" | "NEVER_PROVISIONED" | "ROUND_TRIP" | "UNRESOLVED_TRANSFORM" | "UNKNOWN_SOURCE_ATTRIBUTE"; ports: Port[]; detail: string }>;
  stats: { calls: number; objects: number; fetchedAt: string; durationMs: number };
  warnings: string[];                      // partial failures (one source's policies failed, etc.)
}
```

### 6.1 Identity side: identity profiles

For each profile, `identityAttributeConfig.attributeTransforms[]` gives `{ identityAttributeName, transformDefinition }`:

| `transformDefinition.type` | Graph |
|---|---|
| `accountAttribute` | edge `source.attr → identity.attr` (1:1), tagged with the profile |
| `reference` | logic node for the referenced transform (`attributes.id` = transform name/id). The implicit input is `attributes.sourceName/attributeName` → edge into the transform |
| `rule` | rule node `attributes.name`. Inputs come from its source (§5.4) as dotted links. If the source is unavailable, the node has no input edge and shows "inputs not visible" |
| any other inline type | treated as an anonymous inline transform node |

### 6.2 Transform resolution (recursive)

`walk(definition)` collects **inputs** and nested references:

- `accountAttribute` → source port (`sourceName` / `sourceId` resolved against `isc.sources.list`).
- `identityAttribute` → identity port (used in provisioning-side transforms).
- `reference` → resolve by id or name in `isc.transforms.list`, recurse, and record it under `nested`. v1 **collapses** a
  reference chain into the top-level node, shows "uses: …" chips, and lets the user expand it.
- Containers: `firstValid.values[]`, `concat.values[]`, `conditional` (`expression`, `positiveCondition`,
  `negativeCondition`), `lookup.table` (+ `input`), `dateCompare` (`firstDate`, `secondDate`), `dateMath`,
  `dateFormat`, `lower`, `upper`, `trim`, `replace`, `replaceAll`, `split`, `substring`, `leftPad`, `rightPad`,
  `e164phone`, `decomposeDiacriticalMarks`, `base64Encode/Decode`, `getReferenceIdentityAttribute`, `uuid`,
  `randomAlphaNumeric`, `static` (incl. Velocity `$var` references to sibling variables): walk every object
  value and `input`.
- `rule` inside a transform → rule node input.
- Unknown types: walk generically (any nested object with a `type` key), and add a `UNRESOLVED_TRANSFORM` check
  if a reference can't be found.
- `explain` is generated from the top-level type ("First non-empty of …", "Concatenation of …", "Lookup on …
  (n entries, default …)"…), so the panel can show one sentence before the JSON.

### 6.3 Provisioning side

For every source and every policy from `isc.provisioningPolicies.list`:

- Every `usageType` is a mechanism and a layer: CREATE **C**, UPDATE **U**, ENABLE **E**, DISABLE **D**, DELETE
  **X**, CHANGE_PASSWORD **P**, UNLOCK **K**, and the less common ones grouped under **Other** with their raw name in the
  panel. All layers are **on by default**. Attribute sync is the extra layer **S**.
- Each `fields[]` entry is one **target row** `targetSource.fieldName`:
  - `transform.type = identityAttribute` → direct edge `identity.attr → target.field`;
  - `transform.type = rule` (generators such as *Create Unique LDAP Attribute*, custom AttributeGenerator) → rule node.
    Inputs come from the rule source (§5.4) and from the generator's `template` (`$firstname`…);
  - `transform.type = reference` or an inline transform → transform node with inputs from §6.2;
  - `static` → row marked *static* (value shown, unless the field type is `secret` or the name looks like a
    password, which is **masked**);
  - `attributes.cloudRequired`, `isRequired`, `multi` are shown in the panel.
- From `isc.attributeSync.get`, each **enabled** `{ name: identityAttr, target: accountAttr }` gives an edge with
  mechanism **S**. Disabled entries are kept as a muted row ("sync disabled").
- One account attribute can be written by several policies with **different logic** (e.g. `distinguishedName`
  built by department at Create and Enable, moved to a Disabled OU at Disable). Each policy gets its own link, and the
  panel lists them by usage type.
- Edges with the same `from`/`to` are merged, and their mechanisms are unioned (e.g. `CS`).

### 6.4 Round trips and checks

- **Round trip**: a target row `X.attr` that is also an input of an identity mapping (`accountAttribute` on
  `X.attr`). Both rows get ↻ and a `ROUND_TRIP` check (classic: AD `mail` generated at creation, then read back for
  `email`).
- `UNMAPPED_ATTRIBUTE`: a non-system identity attribute that no profile maps.
- `NEVER_PROVISIONED`: an identity attribute that reaches no target (informational, off by default).
- `UNKNOWN_SOURCE_ATTRIBUTE`: a mapping that reads an attribute absent from that source's account schema
  (typo or schema drift). This is one of the most useful checks for consultants.

### 6.5 Endpoint and caching

- `POST /api/visualizers/isc/model { environnementId }` runs the capabilities (with the existing
  concurrency and back-off). It returns `IdentityModel` and per-capability status (`ok`, `missing`, `error` +
  message), so a partial model still renders with warnings.
- The result is held **in memory per environment while the app runs**, like the last supervision (no
  persistence, no tenant data at rest). *Reload* re-runs the calls.
- Nothing from the tenant is written to SQLite. The activity log records the run (route + environment name).

## 7. Interface (see mock)

### 7.1 Header
Breadcrumb · environment chip (client · classification · tenant) with a picker · *Loaded hh:mm · n API calls ·
n objects* · **Reload**. A partial load shows a yellow strip: *"Attribute sync could not be read for 2 sources: open
details"*.

### 7.2 Toolbar
- **Search** (`/` shortcut): live results grouped by *Identity attributes, Source account attributes, Target
  account attributes, Transforms, Rules*. A match can be on the name or **inside a definition** ("matched in
  definition"). The question forms *where … provisioned / sent* and *how … computed / from / built* add an
  **Answer** line at the top that opens the lineage and scrolls the panel to the matching section. While the user is typing, matches are
  highlighted on the canvas. ↑/↓/Enter/Esc for keyboard use.
- **Identity profile**: **All** by default, or one profile. With one profile, mapping links of the others are hidden,
  and sources only used by them disappear.
- **Layers**: one toggle per usage type present on the tenant (Create, Update, Enable, Disable, …) plus Attribute
  sync, all on by default.
- **View**: Flow · Matrix · API calls.

### 7.3 Flow view
- Lanes: *Sources · account attributes* | *Identity profile mappings* | *Identity attributes* | *Provisioning
  logic* | *Target accounts*.
- Attribute-bearing nodes (sources, identity attributes, targets) list attributes as rows with ports. Logic
  nodes (transforms, rules) are compact, with a type label. Color by kind, plus a letter icon (S/T/R/I/A) so color is never
  the only cue.
- Edge styles: mapping (neutral), Create (green), Update (amber), Enable (cyan), Disable (red), others (grey),
  Sync (blue, dashed). Links read from a rule source are dotted. A merged edge takes the style of its most "live"
  mechanism (Sync > Update > Enable > Disable > Create).
- **Selection** (click / Enter): lineage up and down stays lit, everything else fades to about 10–30%.
  Clicking again or *Clear* resets it. Selecting from search or the matrix scrolls the canvas only as much as needed.
- **Only source attributes that something uses are shown** (decided). The account schemas are still loaded: they
  feed the `UNKNOWN_SOURCE_ATTRIBUTE` drift check.
- React Flow gives zoom, pan, a minimap and *fit view*. On large tenants, the canvas starts with *fit view* and
  collapsed logic chains, so it stays readable with all profiles and all layers on.

### 7.4 Explanation panel
- Empty selection: tenant summary (counts), **common questions** shortcuts, and **Checks** (§6.4).
- Identity attribute: *How it is computed* (one block per profile, as a tree down to source attributes, with each
  transform's one-line `explain`) and *Where it is provisioned* (table: target attribute · via · C/U/S).
- Target attribute: *Fed by* tree, mechanisms, round-trip note.
- Source attribute: identity attributes fed, target accounts reached (impact).
- Transform / rule: type, explanation, inputs, outputs, nested references, **JSON definition** with copy
  button. For rules: the **source code**, with the calls that gave the inputs highlighted.
- Every chip in the panel is clickable and moves the selection.
- *Ask the assistant* button (v1.1): sends the selected lineage (not the whole tenant) to the assistant as
  context.

### 7.5 Matrix view
- Rows: identity attributes (filtered by the search text). Columns: *Computed from* per profile (1:1
  `Source.attr`, or transform/rule name + its inputs), then one column per target source, listing account
  attributes with C/U/S badges and *via …*.
- Sticky header and first column. Clicking a cell opens the Flow on it. **Export CSV** of the matrix (also handy
  for design documents).

### 7.6 API calls view
Readiness of the 11 capabilities for the environment's solution (Ready / Missing / Error with message), the call
behind each, and **Add the missing calls** (imports the starter pack into that solution).

## 8. Security and privacy

- Read-only GETs only, through the existing executor: same credentials handling, same confirmation rules
  (GETs never need confirmation).
- No tenant data persisted: in-memory model per environment, cleared on quit.
- Static provisioning values on secret/password fields are masked server-side before reaching the client.
- The model contains configuration, not identity data (no identities or accounts are fetched).

## 9. Performance targets

- The SP-Config export usually takes a few seconds. It runs **in parallel** with the other calls and never blocks the
  first render: rules show by name first, then their inputs appear when the export lands.
- Tenant of 80 sources / 400 transforms / 3 profiles: model built in under 30 s with concurrency 4, and the canvas stays
  interactive (React Flow virtualization; only nodes of visible layers are rendered).
- `buildIdentityModel` handles 5,000 edges in under 200 ms (pure function, unit-tested with fixtures).

## 10. Delivery plan (batches) — all delivered

Delivery notes:
- Measured on a synthetic tenant (`__fixtures__/big.ts`: 80 sources, 400 transforms, 3 profiles, 150 identity
  attributes, ~3,800 lineage links): model built in about 70 ms, which a test enforces (under 200 ms). Flow layout about 40 ms, matrix render about 0.4 s in the
  browser. Lineage queries use a cached adjacency index.
- Transform explanations are emitted by the server as i18n keys + parameters (`visualizer.isc.explain.*`), like every
  other server message: shown in French or English.
- Guide sections (FR/EN, guided-tour step on the menu entry) and README section added.

1. **Starter pack + readiness**: package JSON (requests, sequences, capabilities). API calls view. Server
   runs the capabilities and returns raw outputs with per-capability status.
2. **Model builder**: `buildIdentityModel` + transform walker + all usage types + checks, with fixtures from a real
   anonymized tenant and unit tests per transform type and per scenario Q1–Q7.
3. **Rules**: SP-Config export orchestration (start / poll / download), connector rules, BeanShell input
   detection with unit tests on real rule samples, dotted links, source in the panel.
4. **Flow view**: React Flow canvas, lanes, selection lineage, profile and layer filters, explanation panel.
5. **Search + Matrix**: index, question intents, matrix and CSV export.
6. **Polish**: checks panel, large-tenant defaults, i18n review, guide page section, README.

## 11. Review decisions

| # | Question | Decision |
|---|---|---|
| 1 | Placement | New **Visualizers** sidebar section |
| 2 | Default identity profile | **All** profiles |
| 3 | Other provisioning usage types | **Included in v1**, one layer each, all on by default |
| 4 | Rule bodies | **Loaded in v1** through the SP-Config export (+ connector rules) |
| 5 | API version of the identity attributes list | No decision needed from you (see below) |
| 6 | Unused source attributes | **Not shown** |

**About question 5.** SailPoint publishes the same API in several versions: `beta`, `v3`, and dated
versions (`v2024`, `v2025`). The list of identity attributes exists as `GET /beta/identity-attributes` and as
`GET /v2024/identity-attributes` (dated versions sometimes require the `X-SailPoint-Experimental: true` header). They
return the same data. The starter pack will use the **dated version** (SailPoint's current direction, `beta`
being phased out over time) with the header when needed. Since it is a normal catalog request, switching to
`beta` later is a one-field edit in the catalog, with no code change.
