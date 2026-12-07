# Closure Readiness PCF

A field control for the Quality Complaint form. It shows the cached closure-readiness
fields (state, blocker and warning counts, last evaluation time) and has a **Refresh**
button that calls the bound custom API `mcrh_EvaluateComplaintClosure`:

```text
POST /api/data/v9.2/mcrh_qualitycomplaints(<id>)/Microsoft.Dynamics.CRM.mcrh_EvaluateComplaintClosure
```

The control holds no closure rules. The decision is made by the custom API (backed by
`src/Mcrh.Domain/ClosureEvaluator.cs`) and checked again by a plug-in when a complaint is
closed. After a refresh, the control also lists the blocker and warning reasons.

`complaintId` must be bound to the complaint's primary ID column; the control does not
use `Xrm` or the form context. Authentication comes from the model-driven app session.
401/403 responses show a permission state; other failures show a generic error.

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

- Model-driven apps only: the control needs the Dataverse Web API.
- The cached fields hold counts and state only; reason text appears after a refresh.
- English (1033) strings only.
