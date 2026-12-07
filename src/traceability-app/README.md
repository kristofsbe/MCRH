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

- **Synthetic (default).** `src/fixtures.ts` holds invented complaints. The _Demo state_
  selector switches between UI states without changing data.
- **Power Apps code app (`power-app/`).** A thin wrapper that runs the same `App` inside
  Power Apps with `@microsoft/power-apps`. It reads four identity columns of the Quality
  Complaint table as the signed-in user and only shows the synthetic details if every
  synthetic seed complaint is found exactly once. The data-source service in
  `power-app/src/generated/` is produced by `pac code add-data-source` and is not
  committed; without it the wrapper builds but shows a "data source missing" message.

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
- Closure results are displayed, never recalculated here.
