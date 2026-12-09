# IGA Onboarding Toolkit — Specification

> A scoping document that also records the context behind the decisions.
> Purpose: tooling for onboarding applications into an IGA platform (SailPoint, Saviynt, Usercube, Memority) during scoping workshops with the client.
> Status: v0.4 — working draft, **not built**. Last updated: 2026-08-26.

---

## 1. Purpose & context

When integrating an Identity Governance & Administration (IGA) solution, consultants must **onboard the client's applications**: connect them to the platform and manage the lifecycle of the accounts tied to identities (reconciliation, provisioning, JML).

Onboarding starts with **scoping workshops** with the client. By the end of these workshops, the interface prerequisites are known:

- whether the application is connected or not;
- whether rights are held in a directory;
- which ports and flows must be opened;
- which service account to use, and so on.

The **IGA Onboarding Toolkit** aims to support this exercise and make it consistent. It has three parts, shown in the tool as three tabs:

1. **Approach** — why onboard, what it brings, the principles, and the onboarding cycle step by step.
2. **Workshop** — the set of questions to ask and the branching logic (the decision tree). It can be played live in a session, and it pre-fills the summary sheet.
3. **Summary sheet** — a standard summary that serves as the **interface contract**. It is shown next to the workshop and can be exported.

A **configuration module** (§7) lets the team adjust the whole thing.

---

## 2. Guiding principles

- **Substance before container.** The truly reusable asset is not the tool but the **structured content**: the taxonomy of questions, the decision logic and the sheet schema. The format can change.
- **Three parts, three natures.** The approach is *stable* reference content. The workshop is the *interactive* core. The sheet is a standard *output*: versioned and validated by a person.
- **Reuse what exists first.** Before specifying a new interface, check whether an **existing connector or service account** can be reused or extended. This is the first source of savings.
- **Flexible branching, not a lock.** The tool *recommends* relevant questions from the answers given so far. The consultant stays in control and can skip or park a question. A workshop is never linear.
- **Accept incompleteness.** Many answers are "to be confirmed". The sheet has a prominent **Assumptions & open points** section.
- **Configurable by the team.** Questions, paths, options and consequences can be edited without development, and exported for re-use in the internal application (§7).
- **Consistency with the host tool.** The toolkit is meant to be **integrated into the existing internal application**. It must use **that tool's visual identity** (design system, colour tokens, typography, components) rather than a parallel palette that would fragment the experience (§9).

---

## 3. Scoping decisions

| Topic | Decision | Scope |
|---|---|---|
| v1 ambition | **Targeted hybrid**: the question set, an interactive tree that pre-fills an exportable sheet, and a sheet template | Interactivity only where it matters |
| Product scope | **Generic first**: a common, product-agnostic core | Product-specific variants later |
| Target use | **Live, in front of the client**, during the workshop | Smooth, free navigation; live summary; parking |
| "Assumptions & open points" section | **Confirmed**, given prominence | — |
| **Configuration module** | **Added**: questions, paths, options and consequences editable by the team (§7) | Driven by a JSON configuration file |
| **Approach** tab | **Added**: why, benefits, principles, steps a→f (§4) | — |
| **Product-specific generation** | **Postponed** | After real-world tests |

**Path:**

1. Foundation: question set, sheet schema and configuration.
2. Playable prototype.
3. Test on one or two real onboardings.
4. Decide on industrialisation and product specialisation.

---

## 4. Part 1 — The onboarding approach

> **Clarification.** Two timescales must not be confused:
> - the **onboarding cycle** (below, steps a→f) is the *project* timeline, from qualification to hypercare;
> - the **workshop outline** (§5) is the order of the *question blocks* asked during the qualification workshop (step a).
>
> The qualification workshop is therefore *one* step of the cycle, and it is the step the Workshop tab supports.

### 4.1 Why onboard an application into IGA

Onboarding centralises and controls the lifecycle of the accounts tied to identities, instead of leaving it scattered and handled by hand, one application at a time. It brings:

- **control of access risk**;
- **automation** (JML);
- **traceability**;
- **compliance**.

### 4.2 Benefits (greater when the application can be connected)

- **Automatic provisioning and de-provisioning:** accounts are created, changed and, above all, **disabled on time** when people leave, which reduces orphan accounts.
- **Continuous reconciliation:** detects gaps between the application's actual state and the expected state.
- **Least privilege**, applied and provable: only the access needed is granted, and this can be shown.
- **Periodic access review** (certification): recertification campaigns run by owners make a recurring obligation manageable.
- **Self-service access requests** with an approval workflow, and **automatic assignment rules** for basic access.
- **Compliance & audit:** a central audit trail makes regulatory requirements easier to answer.

Caveat: if the application **cannot be connected**, some of these benefits (automatic provisioning, continuous reconciliation) are out of reach. The target is then a semi-automatic mode: a request followed by a supported manual action, or a file.

### 4.3 Core principles

- **Least privilege:** grant only what is strictly needed; prefer roles or access bundles over case-by-case permissions.
- **Periodic access review:** every onboarded application enters the scope of recertification campaigns.
- **Traceability & separation of duties:** record who requested, approved and provisioned; separate sensitive roles.

### 4.4 The onboarding cycle — steps a→f

- **a. Technical and functional qualification workshop** for the application. This is the Workshop tab: nature, rights, connectivity, service accounts, exchanges, JML, governance.
- **b. Integration start:** the client provides the prerequisites, and the **permission model** is defined for access requests and **automatic assignment rules**.
- **c. Integration in the development environment:** **factory tests**.
- **d. Acceptance:** functional acceptance testing and **adjustments**.
- **e. Deployment preparation:** go-live and **service opening**.
- **f. Hypercare** after go-live: close support and stabilisation.

---

## 5. Part 2 — Question set & decision tree

The questions are grouped in blocks, which form the outline of the qualification workshop (step a). Each block lists **key questions**, then the **branching logic and its consequences**. This logic feeds the sheet's *client prerequisites* and *workshops to schedule*.

### 5.1 Pivot axis: how rights are managed today

This is the main switch. Ask it early, because it decides the connection mode.

Key questions:

- How are accounts and rights created or granted in this application today?
- If management is manual (through a request), **what does the task owner actually do next**? Add an AD group? Create a database record? Fill in an application form?

| "Who / how" answer | Target connection mode |
|---|---|
| A group is added in the directory (AD / Entra / LDAP) | **Directory** connector |
| A direct action in the database | **Database** connector |
| An API or web-service call | **API / web-service** connector (REST / SOAP) |
| Handled through a ticket / service desk | **Ticketing** connector |
| No way to connect | **File extract / import** (S3, folder, manual import) |

### 5.2 Nature of the application

- SaaS or on-premise? Connectable (API, DB, LDAP, SCIM, file) or not?
- A market product? Is there a **standard connector**? Are **APIs** exposed?

Branching:

- **Not connectable** → manual or semi-automatic mode → file (see 5.1).
- **SaaS** → in principle, no inbound flow to open. Look for a standard connector first; otherwise, ask about the APIs.
  > **Caveat.** "SaaS = no flow" only holds if the IGA access point is publicly reachable. Check two cases: an on-premise IGA that must reach out to the SaaS (egress), and **allow-listing of the IGA's egress IP** on the SaaS side.
- **APIs exist** → the client provides **documentation and a contact**. **Otherwise**, engage the vendor to develop or expose APIs.

### 5.3 Rights management & model

- Are rights held in a **directory** (AD / LDAP) or in the application itself?
- Is there an **RBAC / application role** model? At what granularity (accounts, groups, roles, fine-grained permissions)?
- **Are permissions assigned manually, automatically (by rules), or both?**
- **Is a role model or assignment rule set already defined?**

> **Consequence.** As soon as some **automatic** assignment (or an RBAC model) is targeted **without an existing role model**, **schedule a modelling workshop**. In it, the role model and the **automatic assignment rules** are built with the client; access requests and provisioning will use them. This workshop becomes a prerequisite of cycle step b. The manual mode doesn't avoid the topic: you must then document the action performed and the bundles of rights that can be requested.

### 5.4 Sources & reconciliation

- Is the application **authoritative** for some data?
- What is the export frequency and **format**?
- What is the **correlation key** between identity and account?

### 5.5 Connectivity & technical prerequisites

> The connector type **follows from** the earlier blocks. This block **details the prerequisites** of each resolved mode.

**a) Directory (AD / Entra / LDAP)**
- Is the connector already in place?
  - *Yes* → **extend the permissions of the existing service account**.
  - *No* → full interface: port, possibly a provisioning component, service account, machine certificate.
- Client prerequisites: group-management rights in AD for the service account, and the **list of target AD groups with their Distinguished Names**.

**b) On-premise**
- Open a flow between the IGA and the client's network (VPN, appliance, SaviyntConnect, VPC peering…).
- The client provides: target IP, protocol (API: HTTPS/443), service account, certificates, and **proof of point-to-point connectivity**.

**c) Web services**
- Service account and API.
- SOAP → **WSDL**.
- REST → authorisation **endpoints** with their method (Basic / OAuth2 / JWT), plus read and write endpoints.

**d) Database**
- Flow to the database.
- URL, port, name, **DBMS type** (driver to import), certificate, service account.

**e) Ticketing / service desk**
- A sample ticket and the information to fill in.

**f) File**
- S3 bucket, folder drop or manual import.

### 5.6 Service account

Does one exist? What are its privileges? How is its secret rotated, which vault holds it, and who owns it?

### 5.7 Lifecycle (JML)

- Joiner / mover / leaver triggers, lead times and workflow.
- **Orphan / uncorrelated** accounts.
- Account **status** (useful outside AD or manual management).
- **Last login date**, for a **dormancy** policy (disable after X weeks).

### 5.8 Provisioning

- Direction: read / reconciliation / full provisioning.
- Synchronous, batch or file.
- **Operations**: create, update, enable, disable, delete.

### 5.9 Governance

Application owner, **review campaigns**, criticality / classification.

---

## 6. Part 3 — Summary sheet / interface contract

The sheet has standard fields pre-filled by the workshop. It is a contractual document, validated by a person. Its sections:

- **Identity & governance.**
- **Integration mode:** connected or not, the resolved mode, and any connector or account reused.
- **Architecture & flows:** source, target, IP, port, direction, encryption, components, proof of connectivity.
- **Service account & secrets.**
- **Data & exchanges:** reconciliation, correlation key, provisioning direction and operations.
- **Lifecycle (JML).**
- **Client prerequisites** — an actionable checklist, and the main output.
- **Workshops to schedule**, including the role and rule modelling workshop.
- **Assumptions & open points** (confirmed, prominent).
- **Validation:** author, date, version, client signature.

---

## 7. Configuration module

Goal: **let the team configure application onboarding without development**: the **questions**, the **paths** (branching), the **options** and the **consequences** (prerequisites and workshops triggered).

### 7.1 A configuration-driven model

The question set is no longer hard-coded. The tool reads a single **JSON configuration** object that describes everything. Editing the configuration reshapes the workshop, the tree and the consequences.

Configuration structure:

- **`blocks`** — the workshop blocks: `id`, number, phase, title, a *pivot* flag, description.
- **`questions`** — for each question:
  - `id`, the block it belongs to, label and help text;
  - **type**: `single`, `multi`, `yesno` or `text`;
  - **options** (value → label);
  - **`showIf`** branching: show the question only if another question has a given value or values;
  - a `derive` flag: the answer resolves the *connection mode*.
- **`modes`** — the table of connection modes (key → label), for the label shown in the sheet.
- **`rules`** — the **consequences**. Each rule has a text (a prerequisite or a workshop) and a list of **conditions** (`question = values`), combined with AND. When all its conditions are met, the rule fires and its text is added to the sheet's checklist.
- **`demarche`** — the content of the Approach tab (why, benefits, principles, steps a→f), which can also be edited.

### 7.2 What can be edited, and how

In the **Configuration** tab you can:

- add, edit or delete **blocks** and **questions**;
- define **options**;
- set the **path**: a question conditioned by an answer;
- write **consequence rules**: conditions → a prerequisite or workshop.

A **raw JSON** mode is the escape hatch, and also the exchange format.

### 7.3 Portability

The configuration **exports and imports as JSON**, separately from the answers of any workshop. It is the pivot format meant to be **re-used in the internal application** (Identity Hub). The standalone HTML page is the runnable reference of the model, and the JSON is its data contract.

---

## 8. Points of attention

- **"SaaS = no flow"** depends on where the IGA runs and on IP allow-listing on the SaaS side.
- **How rights are managed today is the pivot**: ask it early.
- **Reuse before creating**: check for a reusable connector or service account before specifying a full interface.
- **Project cycle ≠ workshop outline**: steps a→f (project) are not the question blocks (qualification workshop). The workshop is only step a.
- **Automatic assignment means a modelling workshop**: aiming for assignment rules without a defined role model creates an upstream dependency (step b) that is easy to underestimate.
- **Generic first**: named components (IIQ/ISC, SaviyntConnect…) are product examples, treated as variation points.

---

## 9. Application design

The look is a deliverable in its own right. The tool is used **live in front of the client**, so it must feel like a serious technical instrument, stay readable and smooth, and avoid the "AI-generated" look: every card rounded and shadowed, everything at the same visual weight, decoration for its own sake.

> **Priority — integration into the host tool.** This module is not a standalone application; it goes into the existing internal application. The rule above everything else is to **follow the host tool's visual identity**: its colour tokens, typography, components and spacing rules.
>
> The choices below (petrol/slate palette, IBM Plex, etc.) describe the **standalone reference version**. Once integrated, they **give way to the host's identity** and serve only as a fallback and documentation. Map the roles (background, surface, accent, state semantics) onto the application's tokens rather than adding a parallel palette. See §9.7.

### 9.1 Standalone approach

- **A single self-contained HTML file**, with no backend and no build. It opens with a double-click and **works offline**, which is essential at client sites with restricted networks. Only the fonts load online, falling back to the system stack.
- **No data is sent anywhere**: everything stays in the browser. The configuration and the state of a workshop are kept locally (`localStorage`) and can be **exported and imported as JSON**.
- **Portable:** the logic is driven by the `CONFIG` object (§7), designed as a data contract that can be re-used in the internal application.

### 9.2 Visual identity (standalone version — gives way to the host identity, see 9.7)

- **"Technical instrument" treatment:** sober, precise and professional, with no large hero or flourishes.
- **Petrol / slate palette:**
  - neutrals with a slight colour bias (not default greys);
  - a **single accent** (petrol / teal);
  - **semantic colours distinct from the accent** to encode state: answered, to confirm (amber), missing; prerequisite vs workshop.
- **No template look:** question cards use **thin rules** rather than heavy shadows, keeping elevation for the sheet (the document). The typographic hierarchy is strong. Radii and spacing are tight, so it feels like a tool rather than a landing page.
- **Structure carries meaning:**
  - blocks are numbered;
  - a *pivot* marker (a thin accent rule) highlights the decisive block;
  - the a→f cycle is drawn as a truly sequential timeline, because its order carries information.

### 9.3 Typography (standalone version — see 9.7)

- **IBM Plex Sans** for the interface and headings.
- **IBM Plex Mono** for technical data (question ids, ports, DNs, endpoints), for small-caps spaced labels, and for the sheet's values.
- A defined type scale, applied consistently, with a declared system fallback.

### 9.4 Information design & ergonomics

- **A tool you operate, not a document you read:** the **summary (the sheet) sits next to the detail** and builds up in real time.
- **State is shown by shape:** completeness dots per block on the rail (empty, partial, complete, to confirm), a parked question turning amber, count badges.
- **Free, non-linear navigation:** the rail jumps from block to block.
- **In-place updates, no full re-render:** choosing an answer doesn't rebuild the page. Conditional questions **appear and disappear** where they belong, which removes visual jumps and keeps focus and scroll position.
- **Input affordances:** a focus halo (`focus-within`) on the active question, and visible keyboard focus.

### 9.5 Animation — smooth and restrained

- **One shared easing curve** (a custom `ease-out`) for consistency.
- Only useful motion:
  - **soft appearance and disappearance of conditional questions**;
  - tab transitions;
  - an animated **progress bar**;
  - discreet hover and click micro-interactions (options press in slightly).
- **No over-animation:** too much motion is one of the signs of an AI-generated look. Smoothness wins over abundance.
- **`prefers-reduced-motion` is respected:** every transition and animation is disabled for those users.

### 9.6 Theme & accessibility

- **Light and dark themes**, handled at the colour-token level, with three settings: system, forced light and forced dark.
- Contrast holds in both themes, keyboard focus is visible, and click targets are comfortable.

### 9.7 Integration into the host tool & visual consistency

Integration comes before the standalone identity. When the toolkit is brought into the internal application:

- **Use the host's identity, not a separate palette.** Re-use the existing design system: tokens, type scale, components, radii and spacing. No colour or font from the prototype should survive integration if the host provides an equivalent.
- **Map roles, not values.** The prototype exposes clear roles to connect to the host's tokens:
  - background, surface and secondary surface;
  - borders;
  - main and muted text;
  - a **single accent**;
  - **state semantics**: answered, to confirm (amber), missing; prerequisite vs workshop.

  The prototype is already written with **CSS variables** (`--bg`, `--surface`, `--accent`, `--warn`…), so these only need to be fed with the host's tokens.
- **Keep the functional invariants, not the pixels.** What must be preserved is the ergonomics (§9.4) and the behaviour: in-place updates, conditional paths, parking and state semantics. The standalone's exact look is not.
- **Overall consistency.** The user must not feel an "app inside the app": same headers, buttons, states and density as the rest of the tool.
- **Typography and icons** follow the host's. IBM Plex is only a fallback if the application imposes no font.

In short: the standalone version is the **reference for behaviour and structure**. At integration, the host tool's visual identity **replaces** its styling.

---

## 10. Next steps

1. Try the question set and the rules on one or two real onboardings, using the tool.
2. Amend questions, paths and consequences directly in the Configuration tab.
3. Bring the JSON configuration into the internal application.
4. **Style the integration with the host tool's design tokens** (§9.7), replacing the standalone palette.
5. Decide later on **product-specific generation** (SailPoint / Saviynt / Usercube / Memority).
