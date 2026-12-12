# Business case and design decisions

> **Synthetic scenario.** The manufacturer, legal entities (`BE01` and `NL01`), products, and batches
> referenced in this repository are fictional. No real company or client data is used.

## Business problem

A mid-size manufacturer operating across multiple legal entities (modelled here as `BE01` and
`NL01`) runs Dynamics 365 Finance & Operations (F&O) for products, production batches, and orders,
while managing customer product complaints in Dataverse.

Three operational gaps drive the solution design:

- **ERP context without tight coupling.** Quality staff need product attributes, batch quality
  status, and production references linked to each complaint with the last retrieval time. Looking
  that data up manually is slow, while calling F&O synchronously during a form save would tie
  complaint intake to ERP availability and throttling.
- **Batch-level visibility across legal entities.** When several customers report issues on the
  same production batch, quality teams must spot the cluster quickly. Identical item and batch
  numbers can exist in different legal entities with different quality statuses (for example,
  `PUMP-MX400 / BATCH-260421` in `BE01` vs. `NL01`), so grouping must stay scoped by legal entity.
- **Controlled closure.** Complaints must not be closed while mandatory quality work is incomplete.
  Closure has to be blocked server-side when an investigation is open, a mandatory task is
  unfinished, a critical corrective action is unverified, a root cause is missing, or a high- or
  critical-risk complaint lacks an approved customer resolution.

## Personas and security roles

MCRH maps five personas to five security roles in [solution/README.md](../solution/README.md).
Plug-ins perform platform-owned writes (creating the initial investigation and mandatory tasks,
writing outbox rows, updating the closure cache) and read closure facts as `SYSTEM`, so user roles
only grant privileges for actions each role performs directly. Column security profiles restrict
reporter email (`mcrh_reporteremail`) and integration diagnostics (`mcrh_lasterror`,
`mcrh_technicaldetail`), and those columns are kept out of views and quick find.

| Persona | Security role | Responsibilities | Access scope |
|---|---|---|---|
| Quality representative | **MCRH Quality Representative** | Logs complaints, tracks customer contact, proposes and records customer resolutions | Create, update, assign, and share own complaints and customer resolutions; read complaints and related records in own business unit; read ERP snapshots |
| Plant investigator / quality engineer | **MCRH Investigator** | Runs manufacturing investigations, completes containment, traceability, and root-cause tasks, records corrective actions | Create and update own investigations, tasks, and corrective actions; update complaints and read related records in own business unit; read snapshots, integration requests, and events |
| Quality manager | **MCRH Quality Manager** | Oversees complaints across plants, approves customer resolutions, reviews closure blockers, and closes complaints | Organisation-wide create, read, update, assign, and share on complaints and work tables; delete within own business unit; read integration tables |
| Integration operator | **MCRH Integration Operator** | Monitors failed or stalled ERP enrichment requests, diagnoses errors, and cleans up integration rows | Organisation-wide create, read, update, and delete on integration and snapshot tables; read and update complaints; read investigations |
| Integration service (automated) | **MCRH Azure Integration Application User** | Entra ID application user for Azure Functions: writes intake complaints, claims outbox rows, writes snapshots and failure records | Create, read, and update complaints, integration failures, and product/batch snapshots; read and update integration requests; no access to investigations, tasks, corrective actions, resolutions, technical audits, or integration events |

## Requirements

### Functional requirements

| ID | Requirement | How the solution meets it | Component / doc |
|---|---|---|---|
| FR-01 | Accept complaints from customers on a public form without exposing backend endpoints or secrets | Astro intake site validates input in the browser and its server endpoint, then forwards requests to `submitComplaint` with a server-held function key | [src/intake-web](../src/intake-web), [src/Mcrh.Functions](../src/Mcrh.Functions) |
| FR-02 | Normalise identifiers, calculate risk, and set response due dates on every complaint | Sync PreOperation plug-ins normalise keys/text, map perceived severity and customer impact to Low/Medium/High/Critical risk, and set due targets (5 days, 3 days, 24 hours, 4 hours) | [src/Mcrh.Domain](../src/Mcrh.Domain), [src/Mcrh.Plugins](../src/Mcrh.Plugins) |
| FR-03 | Enforce valid complaint lifecycle transitions | Sync PreValidation plug-in (`ValidateComplaintTransition`) blocks invalid transitions across the complaint lifecycle (Draft through Closure Review to Closed or Cancelled) | [src/Mcrh.Domain](../src/Mcrh.Domain), [src/Mcrh.Plugins](../src/Mcrh.Plugins) |
| FR-04 | Create a standard investigation structure automatically when a complaint is created | Sync PostOperation plug-in (`InitializeInvestigation`) creates a Manufacturing Investigation (level based on risk) with three mandatory tasks: containment, traceability, and root cause | [src/Mcrh.Plugins](../src/Mcrh.Plugins), [solution/README.md](../solution/README.md) |
| FR-05 | Enrich complaints asynchronously with the latest retrieved ERP product and batch facts | Async PostOperation plug-in writes a pending `Integration Request` outbox row; dispatcher and queue worker call the F&O API, upsert `Product Snapshot` and `Batch Snapshot`, and link them to the complaint | [architecture.md](architecture.md), [src/Mcrh.Functions](../src/Mcrh.Functions) |
| FR-06 | Surface repeat complaints on the same batch for triage | Batch Impact dataset PCF groups complaints by legal entity, item, and batch with risk counts; `ClosureEvaluator` emits a warning when more than three non-cancelled complaints share a batch | [src/pcf-batch-impact](../src/pcf-batch-impact), [src/Mcrh.Domain](../src/Mcrh.Domain) |
| FR-07 | Refuse closure while mandatory quality work or approvals remain open | Custom API `mcrh_EvaluateComplaintClosure` evaluates five blockers and three warnings; Closure Readiness PCF displays them inline, and `ValidateComplaintTransition` runs the same check server-side on Closure Review → Closed | [src/pcf-closure-readiness](../src/pcf-closure-readiness), [src/Mcrh.Plugins](../src/Mcrh.Plugins) |
| FR-08 | Enforce conditional data entry and lock closed or cancelled complaints | Seven Dataverse business rules require fields conditionally (for example findings on completion, verifier on verification); an eighth rule locks 30 complaint columns when Closed or Cancelled while leaving Lifecycle editable so users can recover from a refused close | [solution/README.md](../solution/README.md) |
| FR-09 | Support shop-floor capture and serial traceability views | Tablet canvas app (`MCRH Mobile Quality Capture`) lists and records complaints; the local Traceability Workbench shows a complaint → batch → serial → order graph from fixtures. Its Power Apps wrapper reads complaint headers only | [solution/README.md](../solution/README.md), [src/traceability-app](../src/traceability-app) |

### Non-functional requirements

| ID | Requirement | How the solution meets it | Component / doc |
|---|---|---|---|
| NFR-01 | Idempotent intake and outbox processing | Intake upserts on alternate key `mcrh_source + mcrh_idempotencykey` with `If-None-Match: *` so retries return `202` with the original reference. Outbox rows use a SHA-256 alternate key; dispatcher claims use ETag `If-Match`; workers re-verify state and attempt number and guard status and link writes with the request ETag | [architecture.md](architecture.md), [integration/openapi.json](../integration/openapi.json) |
| NFR-02 | ERP outage and throttling tolerance | Plug-ins make no outbound HTTP calls. Outbox rows queue in Dataverse and retry `429` and transient failures with exponential backoff (respecting `Retry-After`, up to 5 attempts); abandoned claims are reclaimed after `MCRH_STALE_CLAIM_SECONDS`; permanent errors end in `Failed` without endless retries | [architecture.md](architecture.md), [fno-integration/choosing-an-integration-pattern.md](fno-integration/choosing-an-integration-pattern.md) |
| NFR-03 | Legal-entity scoping | Alternate keys on `Product Snapshot` (`mcrh_legalentity + mcrh_itemnumber`) and `Batch Snapshot` (`mcrh_legalentity + mcrh_itemnumber + mcrh_batchnumber`), Batch Impact grouping, F&O API routes, and reference X++ `changecompany` calls all require legal entity; fixtures verify identical batch numbers across `BE01` and `NL01` | [solution/README.md](../solution/README.md), [fno-integration/xpp-notes.md](fno-integration/xpp-notes.md) |
| NFR-04 | Auditability and operational visibility | ERP snapshots record retrieval timestamps; every failed integration attempt creates an `Integration Failure` row with error category and HTTP status; logs record correlation IDs without reporter data; two Dataverse cloud flows record demo `Technical Audit` and `Integration Event` rows | [architecture.md](architecture.md), [solution/README.md](../solution/README.md) |
| NFR-05 | Least privilege and data protection | Five scoped security roles; `SYSTEM` execution in plug-ins avoids granting end users extra table privileges; column security profiles restrict reporter email and integration diagnostic details; public intake responses omit Dataverse IDs and reporter details | [solution/README.md](../solution/README.md), [architecture.md](architecture.md) |

## Fit-gap analysis

Standard platform features and configuration cover workspace UI, access control, and single-table
field rules. Custom code is used only where Dataverse configuration cannot evaluate cross-table
rules, isolate external HTTP calls, or render domain-specific visualisations.

| Need | Approach | Platform / solution components | Why custom code was justified |
|---|---|---|---|
| Complaint workspace, forms, views, charts, search | Standard platform | Model-driven app (`Quality Operations`), 11 custom tables, system views, 4 charts, dashboard, Dataverse search | No custom code needed |
| Conditional required fields and closed-record locking | Configuration | 8 business rules; small form script (`quality-complaint-form.js`) to show or hide the Integration tab | Minor form script only because business rules cannot toggle tab visibility |
| Tablet intake on the shop floor | Standard low-code | Canvas app (`MCRH Mobile Quality Capture`) | No custom code needed |
| Access control, field masking, uniqueness | Configuration | 5 security roles, column security profiles, alternate keys | No custom code needed |
| Demo audit records | Configuration | 2 Dataverse-only cloud flows (`mcrh_DemoComplaintAudit`, `mcrh_DemoOverdueActionAudit`) | No custom code needed |
| Public intake with duplicate protection | Custom code | Astro intake site, `submitComplaint` Azure Function | Public reporters have no Dataverse accounts; Functions keys and URLs must stay server-side; alternate-key upsert with `If-None-Match: *` prevents duplicate complaints on retry |
| Risk scoring, response targets, normalisation, investigation setup | Custom code | Sync PreOperation and PostOperation plug-ins + shared `Mcrh.Domain` library | Must run transactionally for every entry point (web, model-driven app, canvas app, API), create system-owned child records as `SYSTEM`, and share identical rules with Azure Functions |
| Lifecycle guard and closure gate | Custom code | `mcrh_EvaluateComplaintClosure` Custom API + PreValidation plug-in (`ValidateComplaintTransition`) | Business rules operate on a single table and cannot inspect four child tables (investigations, tasks, actions, resolutions) or reject transitions across APIs and flows |
| Decoupled ERP enrichment with retries | Custom code | Async PostOperation plug-in (outbox) + Azure Functions dispatcher, queue, worker, F&O simulator | Dataverse plug-ins have a two-minute sandbox timeout and cannot safely manage HTTP backoff and retries; outbox + Functions isolates form saves from ERP outages and `429` throttling |
| Inline closure checklist and batch cluster triage | Custom code | Closure Readiness field PCF, Batch Impact dataset PCF | Standard forms cannot invoke a Custom API on demand to render structured blockers/warnings; standard views cannot group and rank complaints by `(legal entity, item, batch)` with risk bars |
| Serial traceability graph | Custom code | Traceability Workbench (local fixtures) | Standard Dataverse views are flat tables and cannot render a multi-hop complaint → batch → serial → order graph |

## Why a custom table instead of the Case table

In Dynamics 365 projects, customer complaints are frequently built on the Dynamics 365 Customer
Service **Case** (`incident`) table. MCRH uses a custom table (`mcrh_qualitycomplaint`) instead.
This is a deliberate architectural trade-off rather than a universal default.

**Why a custom table was chosen here**

- **Licensing boundary (restricted table).** `incident` is a restricted Dataverse table: users who
  create or update Case rows need a Dynamics 365 Customer Service licence. In a manufacturing
  organisation, plant quality engineers, investigators, and operations staff typically do not use
  Customer Service. Using a custom table allows those users to work on complaints under Power Apps
  licensing rather than requiring Customer Service licences across plant teams.
- **Manufacturing data model fit.** A manufacturing complaint in MCRH carries domain fields and
  relationships that Case does not model: legal entity, item, batch, serial number, shared
  ERP snapshots, structured investigations, mandatory tasks, corrective actions with criticality
  and verification, customer resolutions, and a server-enforced closure gate. Even if built on
  `incident`, the solution would still require heavy custom columns, custom child tables, plug-ins,
  and forms.

**What this choice gives up**

Choosing a custom table means giving up built-in Customer Service features:

- **SLAs and SLA KPIs:** MCRH replaces native SLAs with a plug-in-computed response due date
  (5 days, 3 days, 24 hours, or 4 hours) that has no business-hours calendars, holiday schedules,
  pause/resume states, or warning/escalation actions.
- **Queues and unified routing:** there is no built-in queue management, skill-based routing, or
  agent capacity tracking.
- **Entitlements, Customer Service workspace, knowledge articles, and omnichannel:** multi-session
  support workspaces, knowledge base deflection, and native email/chat/voice routing are not
  available out of the box.

**If the customer already runs Dynamics 365 Customer Service**

Where Customer Service is already deployed, the decision shifts in one of two ways:

1. **Related-record split (separate support and plant teams).** Keep **Case** for customer-facing
   intake, omnichannel communication, queues, and native SLAs, and link a `Quality Complaint`
   record when an issue requires manufacturing investigation, batch triage, and ERP enrichment.
   Support agents remain in Customer Service while plant investigators work on the custom tables.
2. **Case-centric extension (all handlers already hold Customer Service licences).** Use **Case**
   with a complaint category/type, attach the custom manufacturing child tables (investigations,
   tasks, corrective actions, ERP snapshots) and closure plug-ins to `incident`, and use native
   Customer Service SLAs in place of the plug-in response due date.

## Assumptions and out of scope

- **No real Dynamics 365 F&O environment.** All ERP interactions run against the Azure Functions
  simulator using synthetic fixtures (`BE01` and `NL01`, 15 products, 20 batches).
- **X++ and dual-write are unexecuted designs.** The X++ custom service and business event in
  [fno-reference/](../fno-reference) were never compiled or deployed, and
  [dual-write-design.md](fno-integration/dual-write-design.md) was never configured in an
  environment.
- **Partial end-to-end ERP automation.** The Functions queue worker runs product and batch
  enrichment end to end. Serial traceability reads, F&O commands (quality investigation,
  replacement order), and simulated business events exist as simulator endpoints and X++ reference
  designs, but are not yet driven by Dataverse outbox items or event handlers.
- **No SLA calendars, queues, or email/approval flows.** Four flows using Office 365 Outlook and
  Approvals were removed so the solution depends on Dataverse only
  ([solution/README.md](../solution/README.md)).
- **No return orders or replacement pricing.** The reference F&O replacement handler creates a
  sales order with one line for the replacement item; returns (RMA) and pricing rules are not
  modelled, and the serial traceability graph leaves sales returns out
  ([fno-reference](../fno-reference)).
- **Local Docker vs. Dataverse execution.** In local Docker mode, `InMemoryDataverseClient` writes
  outbox rows for integration testing but does not run Dataverse plug-ins; plug-in behaviour is
  verified through unit tests and smoke tests after solution import.
- **Import verification scope.** The solution was imported and smoke-tested over its original
  Developer environment install rather than a clean environment, and the two solution environment
  variables are placeholders not yet read by components.
