# Notes on the X++ reference

> **Reference code, not compiled or deployed.** The X++ in [`fno-reference/`](../../fno-reference/)
> has never been through the compiler. There was no F&O environment to build it in. Standard
> tables, fields and methods are named from knowledge of the standard application and were
> not checked against metadata. Expect compile errors on first build; the list in section 2
> says where to look.

The code shows how the F&O side of the MCRH integration contract could be built: a custom
service with five operations and one business event. File-by-file descriptions and the
deployment steps are in the [folder README](../../fno-reference/README.md).

## 1. Design choices

**One custom service instead of OData entities.** The reads could be OData calls on
standard entities. A custom service was chosen so that all five operations share one
security surface, one way of passing the legal entity, and one place for the mapping to the
contract. The commands need a service anyway: each has to check an idempotency receipt
and return the stored document number on a retry, and that is logic, not a row to write.
The trade-off is discussed in
[choosing-an-integration-pattern.md](choosing-an-integration-pattern.md).

**The legal entity is always an argument.** Every operation takes `_legalEntity`, checks
that the company exists and runs inside `changecompany`. Nothing reads the default company
of the service user. The simulator data has the same item and batch number in `BE01` and
`NL01` with different content, and the X++ has to keep those apart in the same way.

**The legal entity leaves F&O in upper case.** The contract and the simulator write `BE01`.
F&O is expected to return the company ID in lower case (`be01`) from `curExt()` and from
the `DataAreaId` field; Microsoft's own OData example filters on `dataAreaId eq 'usrt'`
([OData][odata]). The Functions app builds snapshot keys and names from the `legalEntity`
of the response, and the traceability node IDs start with it (`BE01-SERIAL-...`), so a
lower-case value would create a second snapshot row next to the one the complaint points
at. The snapshot reader, the traceability builder and the business event contract
therefore apply `strUpr()` wherever a legal entity is put into a contract, and
`tests/test_contracts.py` fails when one of them reads a company ID without it. Incoming
values are passed on as they arrive; `changecompany` and the company lookup are expected
to accept either case. Both expectations are on the list in section 2.

**Data contracts carry the OpenAPI names.** Each contract class has the member names of
its OpenAPI schema, and `tests/test_contracts.py` fails when they drift. Members use
extended data types (`ItemId`, `InventBatchId`, `CustAccount`) where an obvious one exists.

**Reads return null for "not found".** A missing item is not an error in F&O terms. The
caller turns null into HTTP 404. Errors are kept for invalid input.

**Commands are idempotent through a receipt table.** `McrhCommandHandler` inserts a row in
`McrhIntegrationReceipt` in the same transaction as the document. The table is saved per
company and has a unique index on operation and idempotency key, so the key is scoped to
the legal entity, as in the simulator.

- Same key again: the stored document number is returned with state `Duplicate`.
- Same key, different content: rejected. The receipt stores a SHA-256 hash of the command
  fields. `requestedAtUtc` is left out of the hash, because a retry may carry a new
  timestamp.
- Two requests with the same key at the same moment: the second insert fails on the unique
  index. The `try` is outside the transaction, so the whole transaction rolls back,
  including the second document, and the handler returns the first receipt.

**A quality investigation becomes a nonconformance of type Customer.** F&O quality
management has two candidate documents: the quality order, which is a test of a quantity
against a test group, and the nonconformance, which describes a quality problem and its
source. A customer complaint is the second. Microsoft lists Customer as a nonconformance
type, for example for "customer feedback about product quality", and a quality order can
be created from a nonconformance when testing is needed
([Quality and nonconformance management overview][scm-quality]). The complaint text goes
into a document note on the nonconformance.

**A replacement order becomes a plain sales order.** Header and line are created through
the standard `initFromCustTable` and `createLine` logic, so customer and item defaults,
validation and pricing apply. The complaint reference is stored as the customer reference.
The command has a country code but no address, so the handler does not change the delivery
address. It checks that the customer's default delivery address is in that country and
rejects the command otherwise.

**One mapping for batch quality status.** F&O has no field with the four contract values.
`McrhBatchQualityStatus` derives them from the batch disposition status (available or
unavailable) and the quality orders of the batch:

| Open quality order | Disposition status | Failed quality order | Passed quality order | Contract value |
|---|---|---|---|---|
| Yes | Any | Any | Any | `InvestigationRequired` |
| No | Unavailable | Any | Any | `OnHold` |
| No | Available or none | Yes | Any | `InvestigationRequired` |
| No | Available or none | No | Yes | `Released` |
| No | Available or none | No | No | `Available` |

A failed quality order on a batch that is still available maps to `InvestigationRequired`
and not to `OnHold`. `OnHold` would say that F&O has blocked the batch, and it has not: the
disposition status is still available. What the failed test means is that somebody has to
look at the batch and decide. Once the batch is made unavailable, it reports `OnHold`.

The rule is a method without database access, so it has unit tests. The batch snapshot and
the business event both use it and cannot disagree.

**The business event follows the Microsoft pattern.** `McrhBatchDispositionChangedBusinessEvent`
extends `BusinessEventsBase`, has a private `new`, a static `newFromInventBatch` and a
`buildContract` method, as in the [business events developer documentation][be-dev]. The
payload has keys and status only. It is meant to be sent from business logic, not from a
table method, in the transaction that changes the disposition code.

**The event does not cover every change of the quality status.** The status depends on
two things: the disposition code of the batch and its quality orders. The event fires only
when the disposition code changes. When a quality order is opened on an available batch,
or an open order is validated as passed or failed, the status changes and no event is
sent. A quality order blocks the tested quantity through an inventory blocking record, not
through the batch disposition code ([Quality orders][scm-quality-orders]), so the batch
row is not expected to change either. Until quality-order changes raise their own event
(the contract has a `QualityOrderUpdated` type for it; the X++ is not written) or MCRH
reads the batch again on a schedule, a stored batch snapshot can show `Available` or
`Released` for a batch that is under investigation. Do not treat the snapshot as current
on the strength of this one event.

The receiver maps the event to the contract's `SimulatedEventRequest` shape:

| Contract field | Source |
|---|---|
| `eventType` | `BatchStatusChanged`, chosen from the business event ID, which is the class name |
| `legalEntity` | `LegalEntity` member |
| `payload.itemNumber`, `payload.batchNumber`, `payload.qualityStatus` | `ItemNumber`, `BatchNumber`, `QualityStatus` members |
| `externalEventId` | The framework's envelope. Microsoft documents a control number for duplicate detection ([Business events overview][be-overview]); take the exact field from the schema downloaded from the business event catalog |
| `occurredAtUtc` | The event time in the framework's envelope; confirm the field in the same schema |

**The Functions app cannot call this service as it is.** The worker reaches F&O through
the `IFnoClient` interface, and the only implementation, `HttpFnoClient`, speaks the
simulator's REST shape: `GET /api/fno/{legalEntity}/products/{itemNumber}`, a function
key, and HTTP 404 for "not found". A custom service is called differently: every
operation is a `POST` to `/api/services/<service group>/<service>/<operation>` with a
Microsoft Entra token, the arguments (legal entity included) in a JSON body, and null
instead of 404 ([Custom service development][custom-services]). Pointing
`MCRH_FNO_BASE_URL` at an F&O environment is therefore not enough. Connecting to a real
custom service takes a second `IFnoClient` implementation that builds those requests,
gets the token, and maps null and X++ errors to the outcomes the worker already handles.
It is not written; step 2 of the next section collects what it needs to know.

**Error texts are literals.** A real model would use labels. Literals keep the reference
readable without a label file.

## 2. What to verify first on a development environment

In this order. Each step can change the code that follows.

1. **Build it.** Check every standard element the code names:
   - Product: `InventTable::find`, `defaultProductName()`, `itemGroupId()`,
     `ProductLifecycleStateId`, `ModifiedDateTime`; `InventItemGroup`;
     `InventItemSalesSetup::findDefault().Stopped`;
     `EcoResProductLifecycleState::find().IsActiveForPlanning`.
   - Batch: `InventBatch::find`, `prodDate`, `PdsDispositionCode`;
     `PdsDispositionMaster::find().Status` and `PdsStatus`;
     `InventQualityOrderTable` (`ItemId`, `InventDimId`, `OrderStatus`) and the
     `InventTestOrderStatus` values `Open`, `Pass` and `Fail`.
   - Transactions: `InventTransOrigin` (`ReferenceCategory`, `ReferenceId`),
     `InventTrans.InventTransOrigin` and `StatusIssue` (`Deducted`, `Sold`),
     `InventDim.inventBatchId` and `inventSerialId`, `InventSerial`.
   - Nonconformance: the field names of `InventNonConformanceTable`,
     `InventNonConformanceType::Customer`, the number sequence reference on
     `InventParameters`, and the `DocuRef` fields.
   - Sales order: `SalesTable.initValue`, `initFromCustTable`, `CustomerRef`,
     `DeliveryPostalAddress`; `SalesParameters::numRefSalesId`; the arguments of
     `SalesLine.createLine`; `LogisticsPostalAddress::findRecId`;
     `LogisticsAddressCountryRegion::find().ISOcode`.
2. **Look at the JSON the service really produces.** The Functions app has to translate
   between its contract and the custom service, so it needs the exact request property
   names (expected: the X++ parameter names, with the underscore), the format of `date` and
   `utcdatetime` values, what a null return looks like, and the HTTP status and body of an
   X++ error. Check the casing of the legal entity here too: call `getProduct`, `getBatch`
   and `getSerialTraceability` for `BE01` and confirm that `legalEntity` and every node ID
   come back in upper case. Then look at what `curExt()` and `DataAreaId` return without
   `strUpr()`, so the conversion is known to be needed and not just assumed, and call one
   operation with `be01` to confirm that the incoming case does not matter.
3. **Create one Customer nonconformance by hand, then through the service.** The command
   has no customer account and no quantity. Find out whether `validateWrite` accepts that.
   If it does not, the contract needs more fields; do not invent defaults.
4. **Find the right place to send the event.** Locate the code that the "Reset batch
   disposition code" action runs, and the path that a quality order with "update batch
   disposition" takes. Send from there. Also check when `buildContract` runs: the contract
   reads quality orders, and it must see the state inside the transaction. Then decide how
   quality-order changes that leave the disposition code alone reach MCRH: find where a
   quality order is created, validated and reopened, and either send a second event from
   there or agree on a refresh schedule. The snapshot cannot be trusted before one of the
   two exists.
5. **Prove idempotency under failure.** Call a command twice with the same key, call it
   concurrently, and call it again after a timeout that hit after the commit. Check that
   one document exists and that the transaction level is zero when the service method
   starts, because the duplicate-key handling depends on that.
6. **Check security from the outside.** Call each operation with a service user that has
   only the integration role, then without the command privileges, then for a legal entity
   the user is not assigned to. Confirm how service operations must be decorated and
   granted in the target version.
7. **Measure the traceability query.** It starts from `InventDim` by serial number and joins
   to `InventTrans`. Check the plan and the response time on a company with real volume.
8. **Run the best practice checks** and fix what they report: labels, documentation
   comments, naming.

## 3. Known gaps

**Not in the folder**

- The two tables (`McrhIntegrationReceipt`, `McrhIntegrationParameters`), the service and
  service group, the security objects and the label file. They are metadata, described in
  the README, not written.
- Business events for the other two event types of the contract, `QualityOrderUpdated` and
  `ReplacementOrderUpdated`. The first is more than a nice-to-have: without it a quality
  order that opens, passes or fails changes the quality status and MCRH is not told
  (section 1).
- A Functions-side client for the custom service (a second `IFnoClient` implementation,
  see section 1) and a receiver for the business event.
- Data-backed tests. The two SysTest classes cover only logic that needs no data.

**Where the contract and F&O do not fit**

- `QualityInvestigationCommand` has no customer account and no quantity. A Customer
  nonconformance normally records its source.
- `BatchSnapshot` has one `salesOrderNumber` and one `customerAccountNumber`. In F&O a
  batch ships on many orders. The X++ leaves both empty; the simulator fills them.
- The contract finds a serial number by legal entity and serial number. F&O registers a
  serial number per item. The X++ rejects a serial number that exists on two items.
- `BatchSnapshot.productionOrderNumber` is the first production order found for the batch.
  A batch can come from more than one, or from a purchase.
- The quality status and lifecycle mappings are choices made for this reference. A
  customer's disposition codes and lifecycle states may need a setup table instead of a
  fixed rule.

**Behaviour that is simplified**

- A replacement order is not linked to a return order (RMA), which is where standard F&O
  keeps replacements ([Sales returns][scm-returns]). It is priced like any other sales
  order; whether a replacement is free of charge is a business decision the code does not
  make.
- Traceability covers production and sales transactions of the serial number. It does not
  follow components, purchases or transfers.
- Traceability shows shipments only: sales transactions that are delivered or invoiced
  issues. Return order lines and credit notes are sales transactions as well ("Return
  orders have Sales order as the reference", [Sales returns][scm-returns]) and are left
  out, so the graph does not say that a serial number came back. A returned unit still
  shows the order it was shipped on.
- A failed quality order keeps an available batch at `InvestigationRequired` even after a
  retest on a second quality order has passed. It clears when the failed order itself is
  reopened and validated again. Taking the most recent order instead would need a
  reliable "latest" on `InventQualityOrderTable`, which was not available to check.
- X++ errors are plain `error()` calls. The caller cannot tell a validation error from a
  platform error other than by text. A real service needs an error code the caller can map
  to the contract's problem categories.
- The simulator returns the stored result for a reused idempotency key even when the
  request content differs. The X++ rejects that. One of the two has to change before they
  can be swapped.
- Receipts are never cleaned up, and the correlation ID is stored on the receipt but not
  written to any F&O log.

[scm-quality]: https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/quality-management-processes
[scm-quality-orders]: https://learn.microsoft.com/en-us/dynamics365/supply-chain/inventory/quality-orders
[odata]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/odata
[custom-services]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/custom-services
[scm-returns]: https://learn.microsoft.com/en-us/dynamics365/supply-chain/sales-marketing/sales-returns
[be-dev]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/business-events-dev-doc
[be-overview]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/business-events/home-page
