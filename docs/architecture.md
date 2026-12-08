# Architecture

MCRH handles product complaints for a manufacturer that runs Dynamics 365 Finance & Operations
(F&O) for products, batches and orders, and Dataverse for the complaint process. This page
describes how the parts fit together. The F&O side is a design plus an executable simulator;
see [fno-integration/](fno-integration/) for the integration design.

```mermaid
flowchart LR
  subgraph Public
    Form[Intake site<br/>Astro]
  end
  subgraph Azure["Azure Functions (.NET 10 isolated)"]
    Submit[submitComplaint<br/>HTTP, function key]
    Dispatch[dispatchIntegrationRequests<br/>timer]
    Queue[(Storage queue<br/>mcrh-integration-requests)]
    Process[processIntegrationRequest<br/>queue trigger]
    Status[getComplaintStatus<br/>HTTP, function key]
    Sim[F&O simulator<br/>/api/fno/...]
  end
  subgraph Dataverse
    Complaint[(Quality Complaint)]
    Outbox[(Integration Request<br/>= outbox)]
    Snap[(Product / Batch Snapshot)]
    Plugins[Plug-ins<br/>sync + async]
    API[Custom API<br/>mcrh_EvaluateComplaintClosure]
    Apps[Model-driven app + 2 PCFs<br/>canvas app, code app]
  end
  FnO[(Dynamics 365 F&O<br/>design only)]

  Form -->|POST /api/intake/complaints| Submit --> Complaint
  Complaint --> Plugins -->|async: write Pending row| Outbox
  Dispatch -->|claim due rows| Outbox
  Dispatch --> Queue --> Process
  Process -->|GET product, batch| Sim
  Process -->|snapshots + Complete / Failed| Snap
  Snap --- Complaint
  Apps --> API --> Complaint
  Sim -. stands in for .- FnO
```

## Components

| Component | Code | Runs in |
|---|---|---|
| Domain rules: risk, response due date, lifecycle, closure, idempotency keys | `src/Mcrh.Domain` (netstandard2.0 + net462) | Inside the plug-ins and the Functions |
| Plug-ins and the closure Custom API | `src/Mcrh.Plugins` (net462) | Dataverse sandbox |
| Tables, forms, views, apps, roles, business rules, flows | `solution/MCRHCore` | Dataverse |
| Closure Readiness PCF (field) | `src/pcf-closure-readiness` | Complaint form |
| Batch Impact PCF (dataset) | `src/pcf-batch-impact` | Batch Cluster Complaints view (web, tablet, phone) |
| Traceability Workbench (Power Apps code app) | `src/traceability-app` | Power Apps; synthetic demo mode locally |
| Intake, outbox dispatcher and worker, F&O simulator | `src/Mcrh.Functions` | Azure Functions host (locally in Docker) |
| Public intake site | `src/intake-web` | Node server (locally in Docker) |
| X++ custom service and business event | `fno-reference` | Nowhere: reference code, not compiled |

MCRH stores complaints in a custom table (`mcrh_qualitycomplaint`) rather than the Dynamics 365
Customer Service Case (`incident`) table. Because `incident` is a restricted table requiring
Customer Service licences and does not model manufacturing data (legal entity, batch, serial, ERP
snapshots, structured investigations, and closure blockers), a custom table keeps plant quality
users on Power Apps licensing at the cost of built-in SLAs, queues, entitlements, and omnichannel.
See [business-case.md](business-case.md#why-a-custom-table-instead-of-the-case-table) for the full
trade-off and how the design changes when Customer Service is already deployed.

## Complaint intake

1. The intake site validates the form in the browser and again in its server endpoint, then
   forwards the request to `submitComplaint` with a function key. The browser never sees the
   Functions URL or the key.
2. `submitComplaint` validates the body against the OpenAPI contract
   ([integration/openapi.json](../integration/openapi.json)), assigns a complaint reference
   (`QC-yyyyMMdd-XXXXXXXX`) and creates the complaint in Dataverse with an upsert on the
   alternate key `mcrh_source + mcrh_idempotencykey` and `If-None-Match: *`. A second submission
   with the same `Idempotency-Key`, typically a retry after a lost response, gets `202` with the
   original reference (and `x-mcrh-idempotent-replay: true`) instead of a second complaint.
   Field limits match the Dataverse columns, and keys are restricted to characters Dataverse
   accepts in alternate-key URLs.
3. The public response contains only the reference, the correlation ID and the time. Errors are
   returned as sanitised problem details; reporter data and Dataverse IDs never leave the server.

## Plug-in pipeline

All steps are on `mcrh_qualitycomplaint`. Each plug-in checks its own message, stage and mode
(`RequirePipeline`) so a wrong registration fails loudly instead of silently doing the wrong thing.

| Stage | Mode | Plug-in | What it does |
|---|---|---|---|
| PreValidation (10), Update | Sync | `ValidateComplaintTransition` | Rejects lifecycle transitions that are not allowed, and ClosureReview → Closed while closure blockers exist |
| PreOperation (20), Create | Sync | `EnrichComplaintCreate` | Normalises identifiers, calculates risk and the response due date, sets defaults |
| PreOperation (20), Update | Sync | `EnrichComplaintUpdate` | Normalises changed identifiers and text; recalculates risk, and restarts the due date only if the risk changes |
| PostOperation (40), Create | Sync | `InitializeInvestigation` | Creates the investigation (level based on risk) and three mandatory tasks: containment, traceability, root cause |
| PostOperation (40), Create/Update | Async | `PublishComplaintIntegrationRequest` | Writes a Pending integration request (the outbox row) |
| Custom API (main operation) | Sync | `EvaluateComplaintClosure` | Evaluates closure blockers and warnings and caches the result on the complaint |

The plug-ins make no HTTP calls. The only way out of Dataverse is the outbox row, which the
Functions pick up. Writes the system owns (investigation and tasks, the outbox row, the cached
closure result) and the facts the closure rules read run as SYSTEM, so the outcome does not
depend on the caller's security role; the caller's own update still needs the caller's privileges.

Risk is the perceived severity mapped Minor/Moderate/Major/Severe → Low/Medium/High/Critical,
raised one level when a customer impact is given. Response targets are 5 days, 3 days, 24 hours
and 4 hours.

## Integration: the outbox

The Integration Request table (`mcrh_integrationrequest`) is an outbox. The async plug-in writes
a row with the key `mcrh-enrich-product-batch-<SHA-256>` of the complaint, its legal entity,
item, batch and serial and, on Update, the async operation id (`Mcrh.Domain.Idempotency`). The key
is the table's alternate key, so a platform retry of the same job does not create a second row,
while changing the batch and changing it back does start a new request.

```mermaid
stateDiagram-v2
  [*] --> Pending: plug-in writes row
  Pending --> InProgress: dispatcher claims (attempt + 1)
  InProgress --> Complete: snapshots written and linked
  InProgress --> Pending: 429 / transient error, next attempt = now + backoff
  InProgress --> Failed: 404 / contract error / unexpected error, or attempt 5 failed
  InProgress --> InProgress: claim older than stale limit, reclaimed (worker died)
  InProgress --> Failed: reclaim would exceed the attempt limit
```

- **Dispatcher** (`dispatchIntegrationRequests`, schedule from `MCRH_DISPATCH_SCHEDULE`): selects
  rows that are Pending and due, or InProgress with a claim older than `MCRH_STALE_CLAIM_SECONDS`.
  It claims each row with `If-Match` on the row's ETag, so two dispatchers cannot claim the same
  row, and puts one message per claimed row on the queue.
- **Worker** (`processIntegrationRequest`): calls the F&O API over HTTP for the product and, if
  the complaint has one, the batch. On success it upserts the Product and Batch Snapshot rows by
  their alternate keys, links them to the complaint, and sets the request and the complaint's
  integration state to Complete, in one `$batch` changeset.
- **Retry:** backoff is `MCRH_RETRY_BASE_SECONDS × 2^(attempt − 1)`, at most 15 minutes and never
  shorter than the `Retry-After` header. After `MCRH_INTEGRATION_MAX_ATTEMPTS` (default 5) the
  request fails. Every failed attempt is also written as an Integration Failure row with the
  category, HTTP status and a safe message.
- **Only the current attempt may write.** Before completing or failing a request the worker
  re-reads it and continues only if it is still InProgress at the worker's attempt number; the
  write itself uses `If-Match` on the ETag it read. A late or duplicate queue message for an older
  attempt changes nothing.
- **Failures do not throw** in the worker; retrying is the dispatcher's job. Unexpected errors
  fail the request with category Unknown rather than retrying a bug forever. If Dataverse itself
  cannot be updated, the worker throws, the queue retries the message, and the stale-claim rule
  is the last safety net; a row that has used all its attempts is failed at claim time.

Locally, `InMemoryDataverseClient` plays Dataverse. Creating a complaint also writes the outbox
row, using the same key function as the plug-in. It does not run the other plug-in logic (risk,
investigation, closure); those are covered by the plug-in unit tests.

## F&O simulator

The simulator is a set of Function endpoints under `/api/fno/` that answer from synthetic
fixtures ([integration/simulator-fixtures](../integration/simulator-fixtures)): 15 products,
20 batches and serial traceability graphs in two legal entities, BE01 and NL01. The same batch
number exists in both on purpose (`PUMP-MX400 / BATCH-260421`), so legal-entity scoping is tested.

The worker reaches it through `IFnoClient`. `HttpFnoClient` speaks the simulator's REST shape;
a real F&O custom service is called differently (POST to `/api/services/<group>/<service>/<operation>`
with an Entra ID token), so connecting to F&O means a second `IFnoClient` implementation, not just
a different URL. See [fno-integration/xpp-notes.md](fno-integration/xpp-notes.md). Failure behaviour can be forced with the
`x-mcrh-simulation-mode` header (development only), and the fixture `throttledOnce` makes the
first lookup of `BE01 / SENSOR-S200` per correlation ID return `429` with `Retry-After: 2`, which
the end-to-end test uses. Commands (quality investigation, replacement order) and simulated
business events are idempotent through an Azure Table, keyed on the `Idempotency-Key` header for
commands and on the event id for events.

## Closing a complaint

The Custom API `mcrh_EvaluateComplaintClosure` loads the complaint and its related rows and runs
`ClosureEvaluator`:

| Blockers (closing is refused) | Warnings (closing is allowed) |
|---|---|
| `INVESTIGATION_INCOMPLETE`: no completed investigation, or one is still open | `CUSTOMER_COMMUNICATION_STALE`: last customer contact older than 7 days |
| `MANDATORY_TASK_OPEN`: a mandatory task is open | `RELATED_BATCH_THRESHOLD_EXCEEDED`: more than 3 open complaints on the same legal entity, item and batch |
| `CRITICAL_ACTION_UNVERIFIED`: a critical corrective action is neither verified nor cancelled | `ERP_SNAPSHOT_STALE`: a product or batch snapshot is older than 24 hours |
| `ROOT_CAUSE_MISSING`: root cause category or summary is empty | |
| `RESOLUTION_NOT_APPROVED`: high/critical risk without an approved customer resolution | |

Cancelled investigations, tasks and actions never block closure, but at least one completed
investigation is required.

The Closure Readiness PCF shows the cached result and can refresh it by calling the Custom API.
`ValidateComplaintTransition` runs the same evaluation on ClosureReview → Closed, so the rule
holds even when a form, a flow or an API call skips the control.

## Security

- Every Functions endpoint needs a function key. The public form talks only to the intake site,
  whose server holds the key. In Docker the keys come from `docker/functions-secrets/host.json`
  and are local-only placeholders, and all ports are published on localhost only.
- Against Dataverse, the Functions authenticate as an application user (app registration with a
  client secret, or a managed identity) with the "MCRH Azure Integration Application User" role.
- Five security roles in the solution separate quality representatives, investigators, quality
  managers and integration operators. Integration diagnostics columns are behind column security
  profiles.
- Logs carry correlation IDs and categories, not request bodies or reporter data.

## Configuration

| Setting | Default | Purpose |
|---|---|---|
| `MCRH_DISPATCH_SCHEDULE` | none, required | NCRONTAB schedule of the dispatcher (Docker: every 5 s) |
| `MCRH_RETRY_BASE_SECONDS` | 30 | Base of the exponential backoff (Docker: 2) |
| `MCRH_INTEGRATION_MAX_ATTEMPTS` | 5 | Attempts before a request fails |
| `MCRH_STALE_CLAIM_SECONDS` | 300 | When an InProgress claim is considered abandoned |
| `MCRH_FNO_BASE_URL`, `MCRH_FNO_FUNCTION_KEY` | `http://localhost:7071` | Where the worker calls the F&O API |
| `MCRH_DATAVERSE_URL`, `MCRH_TENANT_ID`, `MCRH_CLIENT_ID`, `MCRH_CLIENT_SECRET` | empty | Real Dataverse. All empty plus `AZURE_FUNCTIONS_ENVIRONMENT=Development` selects the in-memory client; a partial set fails at startup |
| `MCRH_ALLOW_SIMULATION_MODES` | false | Allows the `x-mcrh-simulation-mode` header |
