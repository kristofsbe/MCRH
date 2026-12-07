# Batch Impact Explorer PCF

A dataset control for Quality Complaint views. It groups the loaded complaints by product
and batch so a quality engineer can see which batches carry the most open and critical
complaints. The standard grid and form stay the system of record.

- Metrics: total, open, critical, critical-and-open, affected batches.
- Top six product/batch groups, split by risk level.
- Search, open/critical filters, risk filter, sorting; table or list layout.
- Keyboard support; `Enter` or `Space` on a row opens the complaint with
  `context.navigation.openForm`.
- Loading, empty, no-results, error, permission and partial-data states.

"Open" means any lifecycle except `Closed` (100000007) and `Cancelled` (100000008).
"Critical" is risk level 100000003. Formatted values from Dataverse are shown when present.
The control requests 5,000 rows; if more exist it says the metrics cover the loaded rows only.

The manifest expects these view columns: `mcrh_name`, `mcrh_legalentity`, `mcrh_itemnumber`,
`mcrh_batchnumber`, `mcrh_calculatedrisk`, `mcrh_lifecycle`, and optionally
`mcrh_customerimpact` plus `mcrh_productname`, `mcrh_qualitystatus`, `mcrh_status` from
related tables.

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

## Limits

- Metrics are computed in the browser over the loaded page, not server-side aggregates.
- English (1033) strings only.
