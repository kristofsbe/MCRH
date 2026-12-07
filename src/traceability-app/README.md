# Traceability Workbench

A read-only React + TypeScript (Vite) app that shows, on one screen, how a quality
complaint connects to its product, batch, serial numbers, investigation and integration
requests to F&O.

- Searchable, filterable complaint list.
- SVG relationship graph with a text equivalent.
- Timeline of investigation and integration events.
- Side panels for complaint, product, batch, investigation and closure blockers/warnings.
- Loading, empty, error, permission and offline states; keyboard and reduced-motion support.

It has no create, update, close or retry actions.

## Data modes

- **Synthetic (default, the browser build).** Everything on screen comes from the
  invented complaints in `src/fixtures.ts`: complaint rows, product and batch snapshots,
  investigations, closure evaluations, traceability graphs and integration history. They
  are written in Dataverse column shape and go through the same adapters
  (`src/adapters.ts`) a real read would use. The _Demo state_ selector switches between
  loading, empty, error, permission and offline views without changing data.
- **Power Apps code app (`power-app/`).** A thin wrapper that runs the same `App` inside
  Power Apps with `@microsoft/power-apps`. It reads up to 50 active Quality Complaint rows
  as the signed-in user, with these columns only: reference, legal entity, item, serial
  and batch number, calculated risk, lifecycle, closure readiness with blocker and
  warning counts and evaluation time (as cached on the row by the plug-in), correlation
  id and integration state. Those values are real. The graph, timeline, snapshots,
  investigation, closure reasons and integration history are **not** read in this mode;
  the screen says so instead of showing fixtures. HTTP failures that the SDK reports as
  `success: false` are shown as a permission problem (401/403) or a load error. There is
  no demo state selector in this mode.

  The data-source service in `power-app/src/generated/` is produced by
  `pac code add-data-source -a dataverse -t mcrh_qualitycomplaint` and is not committed.
  The wrapper looks for exactly `generated/services/Mcrh_qualitycomplaintsService.ts`;
  without it the wrapper builds but shows a "data source missing" error.

## Run

```bash
pnpm install                                     # from the repo root
pnpm --filter @mcrh/traceability-app dev         # http://127.0.0.1:4173
pnpm --filter @mcrh/traceability-app build       # static output in dist/
```

Deploying `power-app/` needs a Power Platform environment with code apps enabled and a
signed-in `pac` CLI (`pac code init`, `pac code add-data-source`, `pac code push`).

## Test

```bash
pnpm --filter @mcrh/traceability-app lint
pnpm --filter @mcrh/traceability-app typecheck
pnpm --filter @mcrh/traceability-app test        # vitest + Testing Library (jsdom)
```

## Limits

- The browser build only has synthetic data; there is no direct Dataverse or API client.
- The Power Apps wrapper reads complaint headers only (see above).
- Closure results are displayed, never recalculated here.
