# MCRH walkthroughs

## Complaint review

The [34-second walkthrough](../../docs/media/complaint-review.mp4) follows the line-stop
complaint in [four Power Apps screenshots](../../docs/media/screens/README.md).
[Workflow.tsx](src/Workflow.tsx) defines the crops, highlights, captions and reading time.
The screenshots are 1600 × 1000. Check the crop coordinates after replacing any capture.

Run `pnpm render:workflow` here after installing the dependencies below. It reads the
tracked screenshots directly and produces the 1600 × 900 MP4 and 960-pixel-wide README GIF.

## Architecture animation

A short **architecture animation** (about 76 seconds, 1920×1080, 30 fps) that follows one synthetic
complaint through MCRH. It is drawn with boxes, arrows and labels — it is **not a screen recording**
and does not imitate Dynamics 365 or Power Apps screens. Every value in it (complaint references,
batch numbers, idempotency key) is synthetic example data; product and batch values mirror
[`integration/simulator-fixtures/`](../../integration/simulator-fixtures/).
In scene 03 the 429 is shown on the example item for continuity; in the simulator fixtures the
throttle-once case (`throttledOnce`) is item `SENSOR-S200` in `BE01`. The 30 s backoff is the
default `MCRH_RETRY_BASE_SECONDS`; docker compose sets it to 2 s.

Rendered outputs live in [`docs/media/`](../../docs/media/):

| File | Use |
| --- | --- |
| `mcrh-architecture.mp4` | H.264 video, full resolution |
| `mcrh-architecture.gif` | 960 px wide, 12 fps, technical walkthrough |
| `mcrh-architecture-poster.png` | still of the plug-in pipeline scene |

## Scenes

| # | Scene | Source of the names shown |
| --- | --- | --- |
| — | Title card | — |
| 01 | Public intake → `submitComplaint` (`POST /api/intake/complaints`) → Quality Complaint row | `src/Mcrh.Functions/Functions/HttpApiFunctions.cs`, `Services/IntakeService.cs` |
| 02 | Plug-in pipeline by message and stage | `RequirePipeline(...)` in each class under `src/Mcrh.Plugins/` |
| 03 | Outbox row → `dispatchIntegrationRequests` (timer, claims due rows) → queue `mcrh-integration-requests` → `processIntegrationRequest` → HTTP `GET /api/fno/...` on the F&O simulator: 429 with `Retry-After`, row back to Pending with a backoff, re-claimed, 200 | `Functions/BackgroundFunctions.cs`, `Services/IntegrationDispatcher.cs`, `Services/IntegrationProcessor.cs`, `Services/FnoClient.cs` |
| 04 | Product and batch snapshots written back and linked | `Dataverse/DataverseWebApiClient.cs` |
| 05 | Batch Impact PCF: same batch in BE01 counted, NL01 not | `BatchImpactExplorer` control (legal entity + item + batch key) |
| 06 | `mcrh_EvaluateComplaintClosure` returns blockers; close is rejected | `src/Mcrh.Domain/ClosureEvaluator.cs`, `ValidateComplaintTransition` |
| 07 | Blockers resolved one by one; complaint closes | `ClosureEvaluator.cs` |
| 08 | With a real F&O: business event, dual-write, X++ custom service — **design only** | F&O reference design |
| — | End card | — |

## Preview and render

Requires Node 22, pnpm and ffmpeg. This folder is its own pnpm root and is not part of the
repository workspace.

```sh
cd media/explainer
pnpm install            # or: pnpm install --ignore-workspace
pnpm studio --public-dir=../../docs/media/screens  # preview both compositions
pnpm render:mp4         # → docs/media/mcrh-architecture.mp4
pnpm render:gif         # → docs/media/mcrh-architecture.gif (from the MP4, ffmpeg palette)
pnpm render:poster      # → docs/media/mcrh-architecture-poster.png
pnpm typecheck
```

`GIF_FPS` and `GIF_WIDTH` environment variables tune the GIF (defaults 12 and 960).

## Layout

- `src/theme.ts` — the only place for colours, fonts, sizes and video settings.
- `src/primitives/` — shared `Box`, `Arrow`, `Packet`, `Caption`, `Tag`, `Fields`, `SceneFrame`.
- `src/scenes/` — one component per scene; `closure.tsx` holds parts shared by scenes 06 and 07.
- `src/Explainer.tsx` — scene order, lengths and fade transitions.
- `src/example.ts` — the synthetic example values.

Fonts are Inter and JetBrains Mono, bundled through `@fontsource` (SIL Open Font License), so
renders do not depend on fonts installed on the machine.

## Licence

The source in this folder is covered by the repository licence. It uses
[Remotion](https://www.remotion.dev/), which has its own licence: it is free for individuals and
small companies; larger organisations need a company licence. See
[remotion.dev/license](https://www.remotion.dev/license).
