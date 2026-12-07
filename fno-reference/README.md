# F&O reference (X++)

> **Reference code, not compiled or deployed.** MCRH has no Dynamics 365 Finance & Operations
> environment. The X++ in this folder was written against the integration contract and the
> standard application as documented, and has never been through the X++ compiler, a build,
> a database sync or a test run. Read it as a design in code, not as a working model.

MCRH talks to F&O through one HTTP contract, [`integration/openapi.json`](../integration/openapi.json).
In this repository that contract is served by a simulator inside the Azure Functions app
(`src/Mcrh.Functions`). This folder shows what the F&O side of the same contract could look
like: a custom service with one operation per simulator operation, and one business event.

Background and trade-offs are in [`docs/fno-integration/`](../docs/fno-integration/):

- [Choosing an integration pattern](../docs/fno-integration/choosing-an-integration-pattern.md)
- [Dual-write design](../docs/fno-integration/dual-write-design.md)
- [X++ notes](../docs/fno-integration/xpp-notes.md): design choices, what to verify first, known gaps

## Files

Each `.xpp` file holds the source of one class. In a real model each class is an `AxClass`
XML file created by Visual Studio; plain source files are used here so the code reads well
on GitHub.

### `contracts/` — data contracts

One class per OpenAPI schema, with the same member names.

| Class | OpenAPI schema |
|---|---|
| `McrhProductSnapshotContract` | `ProductSnapshot` |
| `McrhBatchSnapshotContract` | `BatchSnapshot` |
| `McrhTraceabilityResponseContract` | `TraceabilityResponse` |
| `McrhTraceabilityNodeContract` | `TraceabilityNode` |
| `McrhTraceabilityEdgeContract` | `TraceabilityEdge` |
| `McrhQualityInvestigationCommandContract` | `QualityInvestigationCommand` |
| `McrhReplacementOrderCommandContract` | `ReplacementOrderCommand` |
| `McrhCommandAcceptedContract` | `CommandAccepted` |

### `services/` — custom service

| Class | Purpose |
|---|---|
| `McrhIntegrationService` | The service class. Five operations; each validates the legal entity and runs inside `changecompany`. |
| `McrhSnapshotReader` | Builds the product snapshot from `InventTable` and the batch snapshot from `InventBatch`. |
| `McrhBatchQualityStatus` | Maps batch disposition status and open, failed and passed quality orders to the four quality status values of the contract. |
| `McrhSerialTraceabilityBuilder` | Builds the serial → batch → production order / sales order → customer graph from inventory transactions. Sales returns are left out. |
| `McrhCommandHandler` | Base class of the commands. Stores an idempotency receipt in the same transaction as the document. |
| `McrhQualityInvestigationHandler` | Creates a nonconformance of type Customer and attaches the complaint text as a note. |
| `McrhReplacementOrderHandler` | Creates a sales order with one line for the replacement item. |

| OpenAPI operation | Service method |
|---|---|
| `getFnoProduct` | `getProduct(_legalEntity, _itemNumber)` |
| `getFnoBatch` | `getBatch(_legalEntity, _itemNumber, _batchNumber)` |
| `getFnoSerialTraceability` | `getSerialTraceability(_legalEntity, _serialNumber)` |
| `createFnoQualityInvestigation` | `createQualityInvestigation(_legalEntity, _command, _idempotencyKey, _correlationId)` |
| `createFnoReplacementOrder` | `createReplacementOrder(_legalEntity, _command, _idempotencyKey, _correlationId)` |

The sixth F&O operation in the OpenAPI, `simulateFnoEvent`, has no service method. It is the
simulator's stand-in for business event delivery.

Every legal entity that leaves through a contract is upper-cased with `strUpr()`. F&O is
expected to return the company ID in lower case (`be01`); the contract and MCRH's snapshot
keys use `BE01`.

### `business-events/` — business event

| Class | Purpose |
|---|---|
| `McrhBatchDispositionChangedBusinessEvent` | Raised when the disposition code of a batch changes. Corresponds to the `BatchStatusChanged` event type of the contract. |
| `McrhBatchDispositionChangedBusinessEventContract` | Its payload: legal entity, item, batch, disposition code, quality status. |

This one event is not enough to keep a batch snapshot current. The quality status also
changes when a quality order is opened, passes or fails, and that does not touch the
disposition code. Those changes need their own event or a scheduled re-read; see the
[X++ notes](../docs/fno-integration/xpp-notes.md).

### `tests/`

| File | Purpose |
|---|---|
| `McrhBatchQualityStatusTest.xpp` | SysTest unit tests of the status mapping. Not run, like the rest of the X++. |
| `McrhIntegrationServiceTest.xpp` | SysTest tests of legal entity validation and the payload hash. Not run. |
| `test_contracts.py` | Python test that does run. See below. |

## The contract test

`tests/test_contracts.py` is the only executable check in this folder. It cannot compile
X++; it reads the X++ as text and compares names and literal values with the OpenAPI
document, the simulator fixtures and the Bruno collection:

- the `DataMember` names of each data contract equal the properties of its OpenAPI schema;
- every F&O operation in the OpenAPI has a method on `McrhIntegrationService`, with the
  request and response contracts the OpenAPI declares;
- every key used in the simulator fixtures, and in the command request bodies of the Bruno
  collection, exists on the contract that would carry it;
- the node types of the traceability builder are exactly the `nodeType` enum of the
  OpenAPI, its relationship names are exactly those in the fixtures, and every fixture
  node ID is what the builder would produce for that node (`BE01-SERIAL-...`);
- the legal entity is upper case in the fixtures and events, and the classes that fill a
  contract never read a company ID without `strUpr()`;
- the business event payload covers the `BatchStatusChanged` events of the Bruno collection;
- the status and state strings the X++ returns are exactly the enum values of the OpenAPI;
- every `.xpp` file starts with the "not compiled or deployed" notice.

It proves that the names and literals line up. It cannot prove that the X++ compiles or
that a query returns the right rows.

It needs Python 3 and nothing else. From the repository root:

```bash
python3 -I fno-reference/tests/test_contracts.py
```

## What a deployment would take

None of this was done. These are the steps for an F&O development environment.

1. **Model.** Create a model in its own package (for example `McrhIntegration`) that
   references the standard packages the code uses: Application Platform, Application
   Foundation, Application Suite. Add a project for the model.
2. **Classes.** Add each class in this folder to the project.
3. **Metadata that is not in this folder.** X++ source cannot express these; they are
   created in the designers:
   - Table `McrhIntegrationReceipt`, saved per company, with fields `Operation`,
     `IdempotencyKey`, `PayloadHash`, `CorrelationId`, `ExternalReference`, `AcceptedAtUtc`
     and a unique index on (`Operation`, `IdempotencyKey`). The index is what makes the
     commands idempotent.
   - Table `McrhIntegrationParameters`, one record per company, with a `find()` method and
     the fields `NonConformanceProblemTypeId` and `NoteDocuTypeId`, plus a parameters form.
   - Label file `McrhIntegration` with the business event name, description and payload
     field labels.
4. **Service and service group.** Add a service `McrhIntegrationService` that points at the
   class and exposes the five operations. Add it to a service group, for example
   `McrhIntegrationServices`. Service groups are deployed automatically; the JSON endpoint
   of an operation is
   `https://<host>/api/services/McrhIntegrationServices/McrhIntegrationService/<operation>`
   ([Custom service development](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/custom-services)).
   The expectation is that every operation, including a read, is called with POST and a
   JSON body; confirm this on a development environment.
5. **Security.** Create one privilege per group of operations (read snapshots, create
   quality investigation, create replacement order), each granting only its service
   operations as entry points. Put them in a duty and a role for the integration. Keep the
   two command privileges separate so that an integration that only reads cannot create
   documents.
6. **Build and synchronise.** Build the model and synchronise the database. This also
   rebuilds the business event catalog
   ([Business events overview](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/home-page)).
7. **Caller identity.** Register a Microsoft Entra application for the Azure Functions app,
   add it under **System administration > Setup > Microsoft Entra applications** and map it
   to a dedicated service user that has only the integration role and only the legal
   entities MCRH serves
   ([Service endpoints overview](https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/services-home-page)).
8. **Business event.** Add the call that sends the event to the code path that changes a
   batch disposition code (see the X++ notes). In **System administration > Set up >
   Business events**, create the endpoint, then activate the event for each legal entity
   MCRH serves. Events are inactive until activated. Write and send a second event for
   quality-order changes, or schedule a re-read of the batches on open complaints; the
   disposition event alone misses them.
9. **Caller.** The Functions app reaches F&O through the `IFnoClient` interface. Its
   current implementation, `HttpFnoClient`, speaks the simulator's REST routes. Add a second
   implementation that calls the custom service (POST, JSON body, Microsoft Entra token)
   and maps null to "not found", and add a receiver for the business event.
10. **Tests.** Run the two SysTest classes from Test Explorer. Add data-backed tests for the
    reads and commands in a test company.
