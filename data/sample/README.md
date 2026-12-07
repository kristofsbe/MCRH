# Sample data

Synthetic records for the MCRHCore tables, plus a script that loads them into a Dataverse
environment through the Web API. All names, emails and URLs are made up; emails and URLs use the
reserved `example.invalid` domain.

| File | What it is |
|---|---|
| `sample-data.json` | 191 records in 13 tables, each with a seed key and an `id` |
| `import-sample-data.mjs` | Validates, imports, verifies or deletes the records (Node 22, no dependencies) |

## Contents

| Record set | Table | Rows |
|---|---|---:|
| accounts | `account` | 8 |
| contacts | `contact` | 12 |
| products | `mcrh_productsnapshot` | 15 |
| batches | `mcrh_batchsnapshot` | 20 |
| complaints | `mcrh_qualitycomplaint` | 30 |
| investigations | `mcrh_manufacturinginvestigation` | 10 |
| tasks | `mcrh_investigationtask` | 35 |
| correctiveActions | `mcrh_correctiveaction` | 18 |
| resolutions | `mcrh_customerresolution` | 8 |
| integrationRequests | `mcrh_integrationrequest` | 5 |
| integrationEvents | `mcrh_integrationevent` | 20 |
| integrationFailures | `mcrh_integrationfailure` | 5 |
| technicalAudits | `mcrh_technicalaudit` | 5 |

Five complaints are set up for specific demo cases:

- `QC-DEMO-CRITICAL`: in Closure Review, closure readiness Blocked (open investigation, open
  mandatory task, unverified critical action, no root cause, pending resolution).
- `QC-DEMO-READY`: in Closure Review, closure readiness Ready.
- `QC-DEMO-BATCH`: shares legal entity, item and batch (NL01 / PUMP-MX400 / BATCH-260421) with
  four other open complaints, so it carries the related-batch warning.
- `QC-DEMO-THROTTLE`: its integration request completed on the second attempt after a resolved
  HTTP 429 failure.
- `QC-DEMO-DUPLICATE`: uses idempotency key `demo-duplicate-v1`, for testing duplicate intake.

## How the import works

Tables that have an alternate key in the solution are upserted and referenced by that key
(`PATCH mcrh_qualitycomplaints(mcrh_name='QC-DEMO-CRITICAL')`). Tables without a key use the
record's `id` (`PATCH mcrh_investigationtasks(<id>)`), so those rows get that GUID. The `id`
of a record in a keyed table is only used offline (to check for duplicates); the URL carries the
key and Dataverse assigns the GUID when it creates the row, so it differs per environment. Keyed
tables:

| Table | Key used |
|---|---|
| `mcrh_qualitycomplaint` | `mcrh_name` (Complaint Reference) |
| `mcrh_manufacturinginvestigation` | `mcrh_name` |
| `mcrh_productsnapshot` | `mcrh_legalentity`, `mcrh_itemnumber` |
| `mcrh_batchsnapshot` | `mcrh_itemnumber`, `mcrh_batchnumber`, `mcrh_legalentity` |
| `mcrh_integrationrequest` | `mcrh_idempotencykey` |
| `mcrh_integrationevent` | `mcrh_externaleventid` |

An earlier version of this script upserted every record by GUID only. When the `QC-DEMO-*`
complaints already existed under other GUIDs, the upsert hit the Complaint Reference key and the
load had to be stopped. Upserting by key updates those existing rows instead, and lookups that
point at them bind by key as well, so no GUID remapping is needed.

Entity set names, key columns and lookup navigation properties are read from
`solution/MCRHCore` (Entity.xml and Other/Relationships), so the script and the solution cannot
drift apart silently.

## Usage

```bash
# Offline: check the data against solution/MCRHCore (column names, types, choice values,
# text lengths, alternate keys, lookups, import order). This is the default.
node data/sample/import-sample-data.mjs

# Print the requests --apply would send, without connecting.
node data/sample/import-sample-data.mjs --apply --dry-run

# Load into an environment where MCRHCore is imported.
export MCRH_DATAVERSE_URL=https://yourorg.crm.dynamics.com
export MCRH_CONFIRM=YES
az login                                  # or set MCRH_DATAVERSE_TOKEN
node data/sample/import-sample-data.mjs --apply --bypass-custom-logic
node data/sample/import-sample-data.mjs --verify

# Remove the sample records again (children first; records already gone are skipped).
node data/sample/import-sample-data.mjs --reset --bypass-custom-logic
```

Use `--bypass-custom-logic` when the MCRH plug-ins and flows are active. Without it, creating a
complaint runs the plug-ins (risk enrichment, investigation and integration request creation) and
the "Demo complaint audit" flow, which adds rows the sample data does not expect and overwrites
some seeded values. The option sends `MSCRM.BypassBusinessLogicExecution: CustomSync,CustomAsync`
and `MSCRM.SuppressCallbackRegistrationExpanderJob: true`; the signed-in user needs the
"Bypass custom business logic" privilege (System Administrators have it).

`--reset` deletes records by the same key or GUID, so it also deletes a hand-made record that has
the same key as a sample record (for example a complaint named `QC-DEMO-CRITICAL`). Rows created
by plug-ins or flows that point at a sample complaint can block its deletion; remove those first.

## What was and was not verified

- Verified offline: `import-sample-data.mjs` (default mode) passes against the solution in this
  repository, and it reports errors when given broken data (unknown column, invalid choice value,
  duplicate key, missing lookup target, wrong relationship, text too long, wrong type).
- Verified offline: `--dry-run` produces the expected key-based URLs and `@odata.bind` references.
- Not verified: this version of the script has not been run against a Dataverse environment.
  The upsert-by-key approach follows the documented Web API behaviour but has not been tested
  end to end, and neither have the bypass headers.
- The column metadata for `account` and `contact` is declared in the script (only the few columns
  the data uses), because the solution does not carry those system tables' full definitions.
