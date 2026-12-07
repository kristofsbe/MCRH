# Dual-write design

> **Status: design only.** Dual-write was never configured for MCRH. There is no Dynamics 365
> Finance & Operations (F&O) environment, no environment link, no table map and no initial
> sync. This document describes what would be set up and why. Product behaviour and limits
> are taken from Microsoft Learn (linked where used, read in December 2026); F&O entity field
> names are not asserted, because no F&O metadata was available to check them.

## 1. When this design applies

MCRH does not need dual-write. It reads the product and the batch of a complaint through a
service and stores them as snapshot rows; [choosing-an-integration-pattern.md](choosing-an-integration-pattern.md)
explains that choice.

The design below is for one situation: **the organisation already has, or is getting, a
dual-write link between F&O and the Dataverse environment that hosts MCRH**, usually
because of Dynamics 365 Sales or Field Service. Released products then already flow to
Dataverse, and MCRH should use those rows instead of fetching the same data a second way.

Dual-write links one F&O environment to one Dataverse environment, in the same Microsoft
Entra tenant and the same Azure datacenter ([System requirements][dw-req]). If MCRH lives in
a different Dataverse environment than the linked one, this design does not apply.

## 2. Scope

### What would be dual-written

Everything is **one way, from F&O to Dataverse**. MCRH never writes master data back.

| Data | Table map | Dataverse table | Used by MCRH for |
|---|---|---|---|
| Legal entities | Standard legal entity map | `cdm_company` | Company on every company-specific row; replaces the free-text legal entity code |
| Released products (per legal entity) | Standard: *DV released products* (or the older *Released products V2*) | `msdyn_sharedproductdetails` | Product attributes of the item on a complaint |
| Distinct products and variants | Standard: *DV released distinct products* (or the older *CDS released distinct products*) | `product` | Product lookup on the complaint |
| Supporting product data (units, dimension groups, and so on) | Standard maps that the product maps depend on | Various `msdyn_` tables | Nothing directly; required for the product maps to run |

The product maps and their target tables are listed in [Unified product experience][dw-products].
Microsoft designed them to flow from F&O to Dataverse only, and a value changed in Dataverse
is overwritten at the next sync. The newer *DV* pair needs two things: Supply Chain
Management 10.0.39 or later on the F&O side, and the Dynamics 365 Supply Chain Extended
solution v2.3.4.294 or later in Dataverse, because Dataverse plug-ins in that solution
copy the product master values to the product table. The pair replaces the older one:
stop the old maps before starting the new ones, and run one pair, not both.

MCRH adds no maps of its own and changes none of the standard ones, unless a product
attribute it shows is missing from the standard map. In that case one column mapping is
added to the standard map ([Customize table and column mappings][dw-custom]).

### What would not be dual-written

| Data | Owner | Why not | Mechanism instead |
|---|---|---|---|
| Complaints, investigations, tasks, corrective actions, resolutions | Dataverse | F&O has no use for them as rows, and they contain personal data and free text | None. F&O receives only the command fields below |
| Integration requests, failures and events | Dataverse (integration) | Operational records of the integration itself | None |
| Batches | F&O | See section 9 | Service read into `mcrh_batchsnapshot`, business event for status changes |
| Serial traceability | F&O | A graph built from inventory transactions, not a table | Custom service read |
| Quality investigation, replacement order | F&O once created | Commands with validation, number sequences and idempotency | Custom service commands |

### What changes in MCRH

1. `mcrh_qualitycomplaint` gets a lookup to `product` and a lookup to `cdm_company`.
2. Product enrichment stops calling F&O. It finds the dual-written product by its
   integration key and links it to the complaint.
3. `mcrh_productsnapshot` stays, with a different job. Today it is a cache of an F&O read.
   In this design it becomes the point-in-time copy: when a complaint is created, the
   product values are copied from the dual-written row, so a closed complaint still shows
   the product as it was. This copy is made inside Dataverse and needs no F&O call.
4. The closure warning "ERP snapshot older than 24 hours" no longer fits product data,
   because a running map keeps the row current. It is replaced by monitoring of the map
   (section 7). It still applies to the batch snapshot.
5. Batch enrichment, the traceability read and the two commands do not change.

## 3. Source of truth and keys

| Entity | Source of truth | Key in F&O | Integration key in Dataverse | Conflict rule |
|---|---|---|---|---|
| Legal entity | F&O | Company code | Company code on `cdm_company` (key as defined by the standard map) | F&O wins. MCRH never creates a company |
| Released product | F&O | Legal entity + item number | Key of `msdyn_sharedproductdetails` as defined by the standard map; not checked here | F&O wins. Dataverse edits are overwritten |
| Distinct product | F&O | Product number | `productnumber`, which Microsoft builds from company and `msdyn_productnumber` | F&O wins |
| Product on a complaint (point-in-time copy) | Dataverse, copied once | Not applicable | Existing key of `mcrh_productsnapshot`: `mcrh_legalentity` + `mcrh_itemnumber` | Never synced back |
| Complaint | Dataverse | Not applicable | `mcrh_name` (complaint reference) | Not synced |

Three rules follow from this.

**Dual-write matches rows on keys, so the keys must agree before the first sync.** A table
map needs an alternate key in Dataverse whose value matches the key of the F&O entity
([Enable table maps][dw-enable]). The standard maps bring their keys. The work for MCRH is
to resolve a complaint's `legalEntity` + `itemNumber` to the right product row.

**The item number alone is not a key.** Microsoft says so for the product table: use
`productnumber`, "don't use `msdyn_productnumber`, because it's not unique"
([Unified product experience][dw-products]). MCRH has a regression fixture for exactly this
case: `PUMP-MX400` and batch `BATCH-260421` exist in both `BE01` and `NL01` with different
data. Every lookup in MCRH includes the legal entity, and that must stay true when the
lookup target becomes the dual-written product.

**One writer per column.** Master data columns are written by F&O. MCRH columns on its own
tables are written by MCRH. No column is mapped in both directions, so there is no
last-writer-wins question to answer.

MCRH does not rely on deletes. A product that F&O stops selling is marked by its lifecycle
state, and complaints about it remain valid.

## 4. Legal entities

F&O stripes most data by company. Dataverse has no equivalent, so dual-write adds one
([Company concept in Dataverse][dw-company]):

- Each legal entity enabled for dual-write gets a `cdm_company` row.
- Enabling it creates a business unit and an owner team for that company. The team is
  stored as the **default owning team** on the company row and becomes the owner of rows
  dual-written for that company.
- Every company-specific table has a lookup to `cdm_company`. Once a row is saved, its
  company cannot be changed.
- Only rows with a company are eligible for dual-write.

Consequences for MCRH:

| Topic | Today | With dual-write |
|---|---|---|
| Legal entity on a complaint | Text column `mcrh_legalentity`, for example `BE01` | Lookup to `cdm_company`, resolved from the code. The text column stays for the public intake contract |
| Unknown legal entity code | Intake accepts any code of 2 to 8 uppercase letters or digits; the product read then finds nothing | Rejected when no `cdm_company` row has that code. Never mapped to a default company |
| Who can see product rows | Snapshot tables are organisation-owned, so every user with read privilege sees both legal entities | Product rows are owned by the company's team, so read access can follow the business unit |
| Moving a complaint to another legal entity | Change the text | Not an update. The company on a saved row is read-only; create a new complaint |

Which legal entities take part:

- When an existing F&O environment is linked, the connection is created for **all** legal
  entities; the ones that should not sync are removed in the dual-write workspace
  ([Guidance for dual-write setup][dw-setup]). MCRH needs `BE01` and `NL01` (synthetic codes).
- Initial sync supports 40 legal entities, live sync 250 ([System requirements][dw-req]).
- Dual-write does not support F&O cross-company data sharing ([System requirements][dw-req]).
  Check whether the organisation shares product data between companies that way.

## 5. Filters

Dual-write filters a map with an OData filter expression on the Dataverse side and a query
range expression on the F&O side ([Customize table and column mappings][dw-custom]).

The design uses **no row filter on the product maps** beyond what the organisation already
has for Sales or Field Service.

- Do not filter on lifecycle state or on "stopped for sales". Complaints arrive after a
  product is discontinued or blocked, so MCRH needs those rows. Lifecycle is data to show,
  not a reason to exclude.
- Do not use a filter as a company selector. Remove legal entities from the connection
  instead (section 4).
- If a filter is needed for volume (section 6), filter on a stable attribute such as
  product type, and write down the expression that was used.

How a row behaves in Dataverse after it stops matching a filter was not verified. Test it
before relying on a filter: the safe assumption is that the row stays and stops updating.

## 6. Initial sync and cutover

### Limits that shape the plan

From [Considerations for initial synchronization][dw-initial] and [Unified product experience][dw-products]:

| Limit or behaviour | Effect on MCRH |
|---|---|
| 500,000 rows per run, per legal entity | Count released products per legal entity first. Above the limit, split the run with map filters or load both sides separately and skip initial sync |
| An F&O export that takes more than five minutes can time out the sync | A slow released-product export is a risk; the newer *DV* product entities exist to make it lighter |
| A failed row cannot be resynced on its own; reruns are full pushes unless change tracking is on | Fix data causes first, then rerun |
| Only the top five errors are shown | Expect several fix-and-rerun rounds |
| Activating a map before data migration finishes slows the migration badly | Load F&O first, then sync |
| Products go to F&O first, then to Dataverse | Never load products into Dataverse and sync them back |
| *DV released products* runs before *DV released distinct products* | Order of the two product maps |
| Products already in Dataverse are not matched automatically | If the product table already holds the same products, fill in company and `msdyn_productnumber` on them before syncing, or duplicates appear |
| **Master for initial sync** only resolves conflicts between rows with the same key; it does not set a direction | Choose F&O. Direction is set by the map |

### Sequence

1. **Prepare.** Count products per legal entity in F&O. Check for product rows that already
   exist in Dataverse. Confirm that every item MCRH has complaints for is a released
   product in the legal entity on the complaint.
2. **Rehearse in a sandbox pair** with a copy of the data. Record row counts and errors per
   legal entity.
3. **Companies.** Make sure `BE01` and `NL01` are in the connection and their `cdm_company`
   rows, business units and owner teams exist.
4. **Security.** Assign the roles in section 8 before the first sync, otherwise the first
   errors are missing privileges.
5. **Initial sync of the product maps**, dependencies first, F&O as master. Review the
   **Initial sync details** tab per map.
6. **Reconcile.** Per legal entity, compare the number of released products in F&O with the
   rows in Dataverse, and spot-check the two `PUMP-MX400` rows.
7. **Switch MCRH.** Deploy the MCRH change from section 2, with the old service read still
   available behind a setting. Backfill the product lookup on open complaints by key.
8. **Observe** for an agreed period, then remove the old product read.

### Rollback

Stopping a map stops the sync; it does not remove rows. MCRH goes back by switching product
enrichment to the service read again. The product lookup on complaints can stay; it is not
used by the old path. No F&O data is touched by a rollback, because nothing flows to F&O.

## 7. Error handling, monitoring and recovery

### How errors show up

Live sync is synchronous. A released product saved in F&O is written to Dataverse as part
of the same operation, including any Dataverse plug-ins on the target tables. The limits are
two minutes per transaction and 1,000 records per transaction from F&O to Dataverse
([Live synchronization limits][dw-live]). A failure in Dataverse, for example a missing
privilege on the owning team, therefore fails the save for the F&O user.

Two design rules follow:

- **MCRH registers no synchronous plug-in on the dual-written product tables.** Anything
  MCRH needs to do when a product changes runs asynchronously.
- **Bulk changes in F&O stay under the limits.** A mass update of released products in one
  transaction can exceed 1,000 records. That is an F&O-side concern to raise with the team
  that owns product data.

Dual-write is not triggered by `doInsert`, `doUpdate` or `doDelete` in F&O
([System requirements][dw-req]). Custom F&O code that updates released products that way
leaves Dataverse behind without an error.

### Monitoring

| What | Where | Action |
|---|---|---|
| Map status (Running, Paused, Not running) | Dual-write workspace in F&O | A product map that is not Running is the new "stale snapshot". Alert on it |
| Activity log and errors per map | Dual-write workspace | Review after every change to a map |
| Error thresholds | Alert settings: notify, pause or stop a map after a number of errors in a period ([Error management][dw-errors]) | Pause on repeated application errors, notify the integration owner |
| Queued records while paused | **Queued records** tab | Watch the count against the limits below |
| Completeness | A scheduled comparison, to be built | Compare product counts per legal entity; report differences, never auto-correct |

### Recovery

| Situation | Response |
|---|---|
| Planned maintenance on Dataverse | Pause the product maps. Changes queue for at most one day or 1 GB; beyond that, further records are blocked ([Pause dual-write][dw-pause]) |
| Resume after a pause | **Catch up** replays the queue before live sync resumes. Rows that fail go to **Catch-up errors**, are kept for one day and can be retried |
| Pause ran too long or the queue was discarded | Skip to live sync, then rerun initial sync for the affected maps to close the gap |
| A product fails on missing mandatory data | Fix the product in F&O. A known example: the sales unit must be filled in F&O, because it is mandatory in Dynamics 365 Sales ([Unified product experience][dw-products]) |
| Missing privilege on the owning team | Assign the role (section 8); no data repair needed |
| A map change made things worse | A changed map is saved with a publisher and a version number ([Customize table and column mappings][dw-custom]). Go back to the previous version |
| Dataverse and F&O disagree after an incident | F&O is right. Rerun initial sync with F&O as master |

MCRH's own retry logic (integration request rows, queue, backoff, failure rows) does not
apply to dual-write. It keeps doing its job for the batch read.

## 8. Security

### Dataverse

From [Set up dual-write security roles and permissions][dw-security]:

| Who | Roles |
|---|---|
| Owning team of each company (the default owning team on `cdm_company`) | Dual-write runtime user, Dual-write app user, and a role that grants access to the dual-written tables |
| Default team of the root business unit | A role with read access to all tables that take part in dual-write. Global tables belong to the root business unit |
| MCRH users | Their MCRH role plus **read** on the product tables and on `cdm_company` |
| The person who edits table maps | System customizer or System administrator in Dataverse, and System administrator in F&O |

MCRH users get read-only access to product data. Editing a dual-written product in
Dataverse achieves nothing: the next sync overwrites it.

### F&O

- Nothing changes for F&O users. Dual-write runs as part of their own save.
- Editing table maps needs the System administrator role, so it is a controlled change,
  made in a sandbox first and moved as a solution.
- The service account that MCRH uses for the custom service keeps its narrow role. It needs
  no product write access, with or without dual-write.

### Data protection

- No complaint, reporter name, email address or free text crosses to F&O through
  dual-write. None of those tables is mapped.
- Customer account numbers and sales order numbers are not part of the product maps. They
  reach MCRH only through the batch read and the traceability read.

## 9. Batches: considered and rejected

A batch map was considered, from an F&O batch data entity to `mcrh_batchsnapshot`.

What it would take:

- A public F&O data entity for batches with the key legal entity + item + batch. Whether a
  standard entity fits or a custom one is needed has to be checked in an F&O environment;
  the product maps Microsoft lists do not include one.
- A company lookup on `mcrh_batchsnapshot`, and its alternate key rebuilt on company + item
  + batch.
- A custom table map, maintained by the MCRH team.

Why it was rejected:

1. **Volume.** Batches are created continuously by production and receiving. MCRH needs
   the few that are complained about.
2. **Coupling in the wrong place.** Live sync would add a Dataverse write to F&O inventory
   postings. A slow or failing Dataverse would slow or fail the posting.
3. **The status MCRH shows is not a batch field.** The quality status in the contract
   (Available, OnHold, InvestigationRequired, Released) combines the batch disposition
   status with the quality orders of the batch. When a quality order changes, the batch
   row does not, so a batch map would have nothing to sync. The service read computes the
   status on demand. The reference business event reports disposition changes only, so
   the same gap exists there: quality-order changes need their own event or a scheduled
   re-read before the snapshot can be trusted
   (see [xpp-notes.md](xpp-notes.md), section 1).
4. **Sales order and customer are not attributes of a batch.** One batch ships on many
   orders.

## 10. To verify in a real environment

Nothing below was checked. These are the first things to confirm before building on this
design.

- [ ] Which product maps already run, and which pair (*DV* or older). For the *DV* pair:
      the Supply Chain Management version and the installed version of the Dynamics 365
      Supply Chain Extended solution.
- [ ] Which columns of the standard product tables carry the product name, item group and
      lifecycle state that MCRH shows, and whether any column mapping must be added.
- [ ] That a released product in two legal entities produces two rows with different
      integration keys (the `PUMP-MX400` case).
- [ ] Row counts per legal entity against the initial sync limit.
- [ ] Behaviour of a row that stops matching a map filter.
- [ ] That read access by business unit gives MCRH users the visibility the business wants
      across `BE01` and `NL01`.
- [ ] Time added to a released product save in F&O by the Dataverse side.
- [ ] Pause, catch-up and rerun of initial sync in a sandbox, including the one-day limit.

[dw-req]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/dual-write-system-req
[dw-products]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/product-mapping
[dw-custom]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/customizing-mappings
[dw-enable]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/enable-entity-map
[dw-company]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/fin-ops/data-entities/company-data
[dw-setup]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/connection-setup
[dw-initial]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/initial-sync-guidance
[dw-live]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/sync-limits
[dw-errors]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/errors-and-alerts
[dw-pause]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/pause-for-maintenance
[dw-security]: https://learn.microsoft.com/en-us/dynamics365/fin-ops-core/dev-itpro/data-entities/dual-write/security-roles
