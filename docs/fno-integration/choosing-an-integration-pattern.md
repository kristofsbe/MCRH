# Choosing an integration pattern between F&O and Dataverse

> **Status.** MCRH has no Dynamics 365 Finance & Operations (F&O) environment. The app runs
> against a simulator of an F&O service, hosted in its own Azure Functions app. Nothing in
> this document was configured or measured in a real environment: dual-write is a design,
> the X++ in [`fno-reference/`](../../fno-reference/) is reference code that was never
> compiled, and the product behaviour and limits quoted here come from Microsoft Learn (linked
> where they are used, read in December 2026). Limits change, so check the linked page
> before relying on a number.

There are four realistic ways to connect a Dataverse app to F&O. This document describes
each briefly, compares them, and then walks through what MCRH needs from F&O and which
pattern fits each need.

## What MCRH needs from F&O

| # | Need | Direction | Shape |
|---|---|---|---|
| 1 | Product data for the item on a complaint | F&O → Dataverse | Read one record |
| 2 | Batch data for the batch on a complaint (production order, date, quality status) | F&O → Dataverse | Read one record |
| 3 | Traceability of a serial number (batch, production order, sales order, customer) | F&O → Dataverse | Read a small graph |
| 4 | Create a quality investigation for a complaint | Dataverse → F&O | Command |
| 5 | Create a replacement order for a complaint | Dataverse → F&O | Command |
| 6 | Learn that a batch status or an F&O document changed | F&O → Dataverse | Notification |

Complaint volume is low compared with ERP transaction volume, and only a small part of the
product and batch master is ever complained about. Both facts matter for the choices below.

## The four patterns

### Dual-write

Dual-write keeps a Dataverse table and an F&O data entity in step, row for row. Microsoft
describes it as "tightly coupled, near-real-time, and bidirectional" and the data flow as
synchronous ([Dual-write overview][dw-overview]). Its properties follow from that:

- The data is **copied**. Each mapped row exists in both systems.
- A live write runs as part of the user's transaction in the source app. A transaction that
  does not finish within two minutes is rolled back on both sides, and one transaction from
  F&O to Dataverse may contain at most 1,000 records ([live synchronization limits][dw-live]).
- It is still not a distributed transaction; Microsoft lists cases where one side keeps a
  record the other side rolled back ([system requirements][dw-req]).
- It links exactly one F&O environment to one Dataverse environment, in the same tenant and
  Azure datacenter, and it does not support cross-company data sharing ([system requirements][dw-req]).
- Dataverse gets a company table (`cdm_company`) and company-specific tables are striped by
  it ([Company concept in Dataverse][dw-company]).
- A map can be paused; changes queue for at most one day or 1 GB ([Pause dual-write][dw-pause]).

It fits **shared master data that both sides own or use heavily**: customers, vendors,
products, reference data.

### Virtual entities (virtual tables)

An F&O data entity that is enabled for OData can be shown in Dataverse as a virtual table.
Dataverse stores no rows; every read and write is a call to F&O at that moment
([Virtual entities overview][ve-overview]).

- The data is **not copied**. There is nothing to synchronise and nothing to reconcile.
- Full create, read, update and delete is supported, and the F&O business logic on the
  entity runs ([Virtual entities overview][ve-overview]).
- Calls run in F&O as the F&O user that matches the calling Dataverse user, so each user
  needs F&O security roles. Server-side code is affected too: Microsoft warns that the
  Dataverse SYSTEM user does not have access to all F&O entities, so a plug-in has to run
  as a user or application user that does ([Virtual entities overview][ve-overview]).
- Microsoft expects less than 30 ms of overhead per call when both environments are in the
  same Azure region ([Virtual entities overview][ve-overview]).
- General virtual table limits apply: no auditing, no Dataverse search, no charts or
  dashboards, no offline caching, no calculated or rollup columns, and no filtering or
  sorting on a lookup to a virtual table ([Limitations of virtual tables][ve-limits]).
- If F&O is down, the virtual table is down.

It fits **showing live F&O data inside a model-driven app** when the data is looked at,
not processed, and when its history does not have to be kept in Dataverse.

### Business events (and data events)

A business event is a small notification that F&O sends when a business process reaches a
defined point, for example "purchase order confirmed". A developer adds new ones in X++.

- Endpoints include Azure Service Bus queue or topic, Event Grid, Event Hubs, HTTPS,
  Power Automate and Dataverse ([Manage business event endpoints][be-endpoints]).
- An event is sent only if the surrounding F&O transaction commits ([developer documentation][be-dev]).
- Delivery is asynchronous and **not ordered**. The payload carries a control number so the
  receiver can detect duplicates ([Business events overview][be-overview]).
- Events are activated per legal entity, or for all of them ([Business events overview][be-overview]).
- They are not a data export. Microsoft: "They aren't intended to carry large payloads to
  fulfill data export scenarios" ([Business events overview][be-overview]).
- **Data events** are the table-level variant: create, update and delete events on any
  OData-enabled data entity, with no X++. They need the Power Platform integration, and
  Microsoft gives a supported load of 5,000 events per five minutes and 50,000 per hour for
  the whole environment ([Data events][be-data]).

They fit **F&O telling another system that something happened**, after which that system
decides what to do.

### OData or a custom service, called from Azure Functions

F&O exposes public data entities over OData and X++ classes as custom services (JSON or
SOAP). The caller authenticates with a Microsoft Entra application that is mapped to an F&O
user ([Service endpoints overview][svc-overview]).

- **OData** gives create, read, update and delete on a data entity, with the entity's
  validation. By default it only returns data of the user's default company; other companies
  need `cross-company=true` and a `dataAreaId` filter. Several writes can be sent as one
  `$batch` changeset, which F&O treats as a single atomic unit: all requests succeed or
  none runs ([OData][odata]).
- A **custom service** runs any X++ and returns any data contract. It is the place for an
  operation that carries business logic: a decision, a lookup of setup, or an idempotency
  check that answers a retry with the earlier result
  ([Custom service development][custom-services]).
- Both are synchronous: the business logic runs during the call and the caller gets the
  result or the error ([Integration patterns][integration-overview]).
- Both are subject to service protection limits. F&O answers `429 Too Many Requests` with a
  `Retry-After` interval when the environment is short of resources. The older per-user
  limit of 6,000 requests per five minutes is no longer enforced. An administrator can give
  each calling application a throttling priority ([Service protection API limits][api-limits],
  [Throttling prioritization][api-priority]).
- For large volumes Microsoft points to the batch data API (data management packages)
  instead, as a rule of thumb above a few hundred thousand records ([Integration patterns][integration-overview]).

It fits **commands and targeted lookups**, where the caller wants a clear answer and
controls its own retries.

This is the pattern MCRH models. The Dataverse app never calls F&O directly. A plug-in
writes an integration request row; an Azure Functions app picks up due rows, puts them on a
queue and calls the F&O API over HTTP (in this repository, the simulator endpoints of the
same Functions app). It retries on 429 and transient errors with backoff, honours
`Retry-After`, and writes the result to Dataverse.

## Comparison

| | Dual-write | Virtual entities | Business events | OData / custom service via Azure Functions |
|---|---|---|---|---|
| **Typical use** | Shared master data | Live view of F&O data | Notification from F&O | Commands and lookups |
| **Direction** | Both, per column | Dataverse reads and writes F&O | F&O → out | Caller → F&O |
| **Where the data lives** | Both systems | F&O only | Not applicable (payload only) | Where the caller stores the answer |
| **Latency** | Near real time, inside the user's save | Live, one F&O call per read | Seconds, asynchronous | Per call; MCRH adds a queue in front |
| **Coupling** | High: a failing target fails the save | High at run time: F&O must be up to read | Low | Medium: a contract, no shared transaction |
| **Consistency** | Coupled writes, not a distributed transaction | Single copy, always current | At least once, unordered | Per call; caller needs idempotency for retries |
| **Volume** | Every row of the mapped entity, in scope of the filters; initial sync limited to 500,000 rows per run per legal entity | No copy; cost is per read | Small payloads only | Fine for single records; bulk belongs in the batch data API |
| **Throttling and retries** | Dataverse and F&O service protection apply to the sync | F&O does not throttle it when the Power Platform integration is on; Dataverse limits still apply | F&O retries a failed delivery (3 times by default), then logs an error that can be resent | 429 with `Retry-After`; caller must back off |
| **When F&O is unavailable** | Saves on the mapped tables fail unless the map is paused (queue: 1 day, 1 GB) | No data | No events are produced; the receiver keeps what it has | Requests wait in the caller's queue |
| **History / point-in-time copy** | Current state only | None | Receiver must store it | Caller stores what it read, when it read it |
| **Build effort** | Configuration; X++ only for custom entities | Configuration | X++ for a new event, plus a receiver | X++ service or entity, plus the Functions app |
| **Run cost** | Dataverse storage for every synced row | F&O security roles for every Dataverse user who reads | Azure messaging or Power Automate, in your own subscription | Azure Functions and storage |
| **Needs the two environments connected** | Yes, one to one | Yes, F&O configured as a virtual data source | No (Dataverse endpoint: yes) | No |

Sources for the cells: initial sync limit from [Considerations for initial synchronization][dw-initial];
virtual entity throttling exemption from [Service protection API limits][api-limits];
business event retries and "bring your own subscription" from [Business events overview][be-overview].
The licensing consequences of each column depend on the customer's agreement and are not
covered here.

## The MCRH needs, one by one

### 1. Products: dual-write or virtual entity?

Both are valid for product data, and Microsoft ships product maps for dual-write. Those
maps are designed to flow one way, from F&O to Dataverse ([Unified product experience][dw-products]).

- **If the organisation already runs dual-write** for Dynamics 365 Sales or Field Service,
  released products are already in Dataverse. MCRH should then look up the standard product
  table and add nothing of its own.
- **If MCRH stands alone**, dual-write would copy the whole released product master, per
  legal entity, into Dataverse to serve the few items that receive complaints. It also
  brings the environment link, the company tables and the dual-write solutions with it.
  That is a lot of platform for one lookup.
- **A virtual entity** over released products is the lighter option for *showing* product
  data on a form. It is awkward for server-side logic: MCRH plug-ins use the product when
  a complaint is created, and they would have to run as a user that has access in F&O.

MCRH does neither today. It reads the single product through the service when a complaint
arrives and stores it as a row in `mcrh_productsnapshot`, keyed by legal entity and item
number. The row is a deliberate copy: it records what the product looked like when it was
read and when that was.

**Choice:** read on demand through the service. Switch to the standard product table
when dual-write is already there. The dual-write variant is worked out in
[dual-write-design.md](dual-write-design.md).

### 2. Batches: dual-write or virtual entity?

Batches are different from products in two ways. There are far more of them, and they are
created inside production and receiving transactions.

- **Dual-write** would put a synchronous Dataverse write, and every Dataverse plug-in on the
  target table, inside F&O inventory postings. Large postings can hit the 1,000-record and
  two-minute limits. The product maps Microsoft lists do not include a batch map
  ([Unified product experience][dw-products]), so it would probably be a custom map; check
  the full [mapping reference][dw-mapping] first. The cost lands on the shop floor; the
  benefit goes to a complaint app.
- **A virtual entity** over a batch data entity is a good fit for a "current batch status"
  view on the complaint form, because the user then sees today's disposition status
  instead of a copy.
- MCRH also needs the batch **as it was** when the complaint was handled. The closure
  check reads when the snapshot was retrieved and warns when it is older than 24 hours,
  and "which complaints share this batch?" must not depend on F&O being reachable.

**Choice:** a stored snapshot (`mcrh_batchsnapshot`) read through the service, refreshed
by the events in need 6. A virtual table is a sensible addition for a live view.
Dual-write is not recommended for batches.

### 3. Serial traceability

The answer is a graph assembled from inventory transactions. No single data entity has
that shape, so neither dual-write nor a virtual entity applies. It is a query with logic
behind it.

**Choice:** custom service operation (`getSerialTraceability`), read on demand.

### 4. Creating a quality investigation: synchronous or asynchronous?

Three ways to do it:

| Option | What happens | Problem |
|---|---|---|
| Dual-write a Dataverse "investigation" row to an F&O entity | The user's save in Dataverse creates the F&O record | The user's save now fails when F&O validation fails or F&O is slow. F&O number sequences and quality setup become part of a Dataverse form save. |
| OData on data entities from a plug-in | Synchronous create. The document and its note can go in one `$batch` changeset, which is atomic | A retry after a timeout creates a second document, because nothing on the F&O side recognises the request. The mapping from complaint to F&O document lives in the caller. |
| Custom service, called by Azure Functions from a queue | The user saves; a request row is queued; a worker calls F&O | More parts to build and run. |

The call from the worker to F&O is synchronous. The user's experience is asynchronous: the
user saves and carries on, and the complaint shows an integration state. This keeps F&O
outages and throttling away from the form.

A custom service is used instead of plain OData, and atomicity is not the reason. An
OData `$batch` changeset is atomic, so the document and its note could be written
together without any X++. The reasons are the other two things the operation needs:

- **An idempotency receipt that answers.** On a retry the service looks up the key and
  returns the document number it stored the first time. A changeset could include a
  receipt row with a unique key, and a retry would then fail as a whole instead of
  creating a duplicate. But it fails with an error: the caller has to recognise that
  error and make a second call to find the original document. It also cannot tell a true
  retry from the same key reused with different content, which the service checks with a
  hash of the command.
- **Business logic on the F&O side.** Which document a complaint becomes, which problem
  type and document type it gets from the integration parameters, and whether the
  customer's delivery address is in the requested country are decisions. In a service
  they sit next to the data they depend on and behind one security privilege. With OData
  they would move into the caller, which would need to know F&O setup.

Extending a standard entity with an OData action is not an alternative; Microsoft notes
that OData actions added through extensions are not supported ([OData][odata]).

**Choice:** custom service with an `Idempotency-Key`, behind a queue. The same key always
returns the same F&O document number.

### 5. Creating a replacement order

The reasoning is the same as for need 4, with one addition. Dual-write does cover sales
orders as part of the prospect-to-cash scenario ([Dual-write overview][dw-overview]). An
organisation that already runs Dynamics 365 Sales with dual-write could create the
replacement as a Dataverse order and let dual-write carry it. MCRH does not depend on
Sales, so it sends a command.

In standard F&O a replacement order belongs to a return order (RMA)
([Sales returns][scm-returns]). The MCRH command creates a plain sales order that carries the
complaint reference. Linking it to an RMA is a known gap, listed in [xpp-notes.md](xpp-notes.md).

**Choice:** custom service command with an idempotency key, behind a queue.

### 6. Batch status changes: business event, data event or polling?

When quality puts a batch on hold, every open complaint on that batch should show it.

- **Polling** the batch through the service works with no F&O development, but it is
  either slow or wasteful, and it spends the API budget that the commands need.
- **A data event** on a batch entity needs no X++. It fires on every update of the row,
  not only on a status change, and it needs the Power Platform integration.
- **A business event** is raised by the code that changes the disposition code, carries
  exactly the keys and the new status, and is sent only when the change commits.

The receiver has two shapes:

- **Service Bus queue → Azure Function.** The same Functions app that already owns retries
  and Dataverse writes handles the event. It deduplicates on the control number, ignores
  an event older than the stored state, updates `mcrh_batchsnapshot` and flags the
  complaints on that batch.
- **Power Automate.** A flow subscribes to the event directly. This is quicker to build and
  easier for a functional consultant to change. It suits a notification ("tell the quality
  lead"), less so the snapshot update, where ordering and duplicates need care.

Because delivery is unordered, the event is a trigger, not the truth. For anything that
matters the receiver reads the batch again through the service.

**One event is not enough for the quality status.** The status MCRH shows is derived from
the batch disposition code and from the quality orders of the batch. The reference event
fires when the disposition code changes. A quality order that is opened on an available
batch, or that passes or fails, changes the status without touching the disposition code,
and no event is sent. The stored snapshot then shows the old status until something
reads the batch again. Quality-order changes need their own business event (the contract
reserves `QualityOrderUpdated` for it) or, failing that, a scheduled re-read of the
batches on open complaints. Until one of the two is in place the snapshot's quality
status cannot be trusted, only its retrieval time.

**Choice:** business events to a Service Bus queue and the Functions app: one for
disposition changes (the reference event `McrhBatchDispositionChangedBusinessEvent`) and
one for quality-order changes (not written). Status changes of the F&O documents created
in needs 4 and 5 would use the same route with their own events.

### Summary

| Need | Pattern | Runs in this repository as |
|---|---|---|
| Product for a complaint | Service read, stored snapshot | Simulator read, `mcrh_productsnapshot` |
| Batch for a complaint | Service read, stored snapshot | Simulator read, `mcrh_batchsnapshot` |
| Serial traceability | Custom service read | Simulator endpoint |
| Quality investigation | Custom service command, idempotent | Simulator endpoint |
| Replacement order | Custom service command, idempotent | Simulator endpoint |
| Batch or document status change | Business events → Service Bus → Function; batch status needs a disposition event and a quality-order event | Simulator endpoint `POST /api/fno/events/simulate`, which accepts and deduplicates the event only |
| Product master in an organisation that already has dual-write | Standard dual-write product maps | Not built; see [dual-write-design.md](dual-write-design.md) |
| Live batch status on a form | Virtual entity | Not built |

## Why the simulator models the custom-service path

1. **It is the pattern most of the needs point to.** Five of the six needs are targeted
   reads or commands.
2. **It can be simulated honestly.** A request/response contract can be served by any HTTP
   endpoint. The simulator implements the contract in
   [`integration/openapi.json`](../../integration/openapi.json) with fixed data, two legal
   entities and switchable failure modes (not found, throttled, delayed, transient failure,
   permanent failure, duplicate). Dual-write and virtual entities are platform features
   between two linked environments. A fake of either would only test the fake.
3. **It is where the integration code lives.** Retry with backoff, honouring `Retry-After`,
   idempotency keys, failure classification and picking up abandoned work all belong to
   the caller of an API. With dual-write or virtual entities the platform does that work, and there would
   be nothing to show or test.
4. **The contract maps one to one to X++.** Each simulator operation corresponds to one
   operation of the reference custom service in [`fno-reference/`](../../fno-reference/),
   and a test checks that the names still match.

Four limits of what runs in this repository are worth knowing:

- The queue worker processes product and batch enrichment only. The traceability read,
  the two commands and the event endpoint are served by the simulator and reachable
  through the custom connector and the Bruno collection, but no queued work item calls
  them.
- The event endpoint accepts an event and rejects a duplicate. Nothing yet updates a
  batch snapshot or a complaint when an event arrives.
- The worker's HTTP client speaks the simulator's REST routes. A real custom service is
  called differently (POST with a JSON body and a Microsoft Entra token), so it needs a
  second client behind the same interface.
- The simulator returns the stored result for a repeated idempotency key without comparing
  the request body. The reference X++ rejects a reused key with a different body.

## Rules of thumb

- Both systems need the row all the time, as shared master data: **dual-write**.
- People need to see F&O data in a Dataverse app and nothing has to be stored or audited
  there: **virtual entity**.
- F&O must tell someone that something happened: **business event**. Keep the payload to
  keys and status, and read the details through an API.
- Dataverse must make F&O do something, or needs one specific answer: **custom service or
  OData**, called from a place that can queue and retry.
- More than a few hundred thousand records at a time: none of the above; use the batch
  data API.
- A point-in-time copy is a requirement, not a cache: store it yourself, whichever pattern
  delivers it.

[dw-overview]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/dual-write-overview
[dw-live]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/sync-limits
[dw-req]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/dual-write-system-req
[dw-company]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/fin-ops/data-entities/company-data
[dw-pause]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/pause-for-maintenance
[dw-initial]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/initial-sync-guidance
[dw-products]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/product-mapping
[dw-mapping]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/mapping-reference
[ve-overview]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/power-platform/virtual-entities-overview
[ve-limits]: https://learn.microsoft.com/en-us/power-apps/developer/data-platform/virtual-entities/get-started-ve#limitations-of-virtual-tables
[be-overview]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/home-page
[be-endpoints]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/managing-business-event-endpoints
[be-dev]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/business-events-dev-doc
[be-data]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/data-events
[svc-overview]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/services-home-page
[odata]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/odata
[custom-services]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/custom-services
[integration-overview]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/integration-overview
[api-limits]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/service-protection-api-limits
[api-priority]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/priority-based-throttling
[scm-returns]: https://learn.microsoft.com/en-us/dynamics365/supply-chain/sales-marketing/sales-returns
