# Closure Readiness PCF

A field control for the Quality Complaint form, bound to `mcrh_closurereadiness`. It shows the
saved closure-readiness columns (state, blocker and warning counts, last evaluation time) and
has a **Refresh evaluation** button that calls the bound custom API
`mcrh_EvaluateComplaintClosure`:

```text
POST /api/data/v9.2/mcrh_qualitycomplaints(<id>)/Microsoft.Dynamics.CRM.mcrh_EvaluateComplaintClosure
```

The control holds no closure rules. The decision is made by the custom API (backed by
`src/Mcrh.Domain/ClosureEvaluator.cs`), which also saves the result to the complaint, and is
checked again by a plug-in when a complaint is closed. After a refresh the control lists the
blocker and warning reasons; it keeps them until the form loads a later saved evaluation.

- The record id comes from the form (`context.mode.contextInfo.entityId`). On an unsaved
  record the control shows an empty state and the button is disabled.
- The request uses `fetch` with a path relative to the app's origin, so the model-driven app
  session authenticates it. `context.webAPI` is not used because it cannot run a custom API.
- A failed refresh (401/403, server or network error, or an unexpected response) shows a
  banner above the saved values; the button stays enabled for a retry. Offline, the button is
  disabled with a note.
- The button does not depend on the bound field being editable; the custom API enforces
  privileges.
- Timestamps are formatted with `context.formatting`, so they follow the user's Dataverse
  time zone and format settings.
- The card is built once and updated in place: an open reasons panel and keyboard focus
  survive form changes, and live regions only announce real changes.

## Run

```bash
pnpm install                      # from the repo root
pnpm --filter @mcrh/pcf-closure-readiness start          # local PCF test harness
pnpm --filter @mcrh/pcf-closure-readiness build:production
```

The bundle is written to `out/controls/ClosureReadiness/`. `solution/sync-controls.sh`
copies it into the `MCRHCore` solution.

## Test

```bash
pnpm --filter @mcrh/pcf-closure-readiness lint
pnpm --filter @mcrh/pcf-closure-readiness typecheck   # regenerates ManifestTypes first
pnpm --filter @mcrh/pcf-closure-readiness test        # vitest + jsdom, with coverage thresholds
```

## Limits

- Model-driven apps only: the control needs the form context and the Dataverse Web API on the
  same origin.
- The saved columns hold counts and state only; reason text appears after a refresh.
- English (1033) strings only.
