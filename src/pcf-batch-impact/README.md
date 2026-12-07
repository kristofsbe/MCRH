# Batch Impact Explorer PCF

A dataset control for Quality Complaint views. It groups the complaints in the view by legal
entity, item and batch so a quality engineer can see which batches carry the most open and
critical complaints. The standard grid and form stay the system of record.

In `MCRHCore` it replaces the grid of the **Batch Cluster Complaints** view
(`{c3e9219a-52b5-499f-a791-72bbafa16a26}`: complaints with a batch number, cancelled ones left
out) on web, tablet and phone.

- Metrics: total, open, critical, critical-and-open, affected batches.
- Top six legal entity/item/batch groups, split by risk level.
- Search, open/critical filters, risk filter, sorting; table or list layout.
- Each complaint reference is a button. It opens the record with `openDatasetItem`, so the
  grid's own open command and form choice apply.
- Loading, empty, no-results, error and permission states.

"Open" means any lifecycle except `Closed` (100000007) and `Cancelled` (100000008).
"Critical" is risk level 100000003. Choice labels are the platform's formatted values.

## Paging

The control sets a page size of 5,000 and loads the next page until the view has none left,
so the metrics cover the whole view. While pages are loading a status line says so. It stops
at 20,000 rows; past that the status line says the metrics cover the first 20,000 complaints
only. Metrics are computed in the browser, not as server-side aggregates.

## Columns

The manifest's property sets, all bound to the Quality Complaint column of the same name:
`mcrh_name`, `mcrh_legalentity`, `mcrh_itemnumber`, `mcrh_batchnumber`, `mcrh_calculatedrisk`,
`mcrh_lifecycle`, and the optional `mcrh_customerimpact`. Product names and batch quality
status live on the snapshot tables and are not shown. `tests/solution.test.ts` checks that the
view binds every property set on all three form factors and fetches each column.

## Run

```bash
pnpm install                                         # from the repo root
pnpm --filter @mcrh/pcf-batch-impact start           # local PCF test harness
pnpm --filter @mcrh/pcf-batch-impact build:production
```

The bundle is written to `out/controls/BatchImpactExplorer/`. `solution/sync-controls.sh`
copies it into the `MCRHCore` solution.

## Test

```bash
pnpm --filter @mcrh/pcf-batch-impact lint
pnpm --filter @mcrh/pcf-batch-impact typecheck   # regenerates ManifestTypes first
pnpm --filter @mcrh/pcf-batch-impact test        # vitest + jsdom, 100-row synthetic fixture
```

The tests read the strings from the resx file, so a missing resource key fails them.

## Limits

- No paging in the rendered table: every matching row is rendered.
- English (1033) strings only.
