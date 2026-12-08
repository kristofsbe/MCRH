# MCRH: Manufacturing Complaint Resolution Hub

A Dynamics 365 and Power Platform solution for manufacturing product complaints: public intake,
async ERP enrichment via an outbox, and enforced closure checks in Dataverse.

![Architecture animation of the complaint flow](docs/media/mcrh-architecture.gif)

*Architecture animation (not a screen recording) with synthetic data.
[MP4 version](docs/media/mcrh-architecture.mp4). Source: [media/explainer](media/explainer).*

## What is in this repository

| Part | What it is | Where it runs |
|---|---|---|
| [Dataverse solution](solution/) | 11 custom tables, Quality Operations model-driven app, Mobile Quality Capture canvas app, 8 business rules, 5 security roles, 2 Dataverse-only cloud flows, custom connector | Built in and exported from a Power Platform Developer environment; packs with `pac` in CI |
| [Plug-ins](src/Mcrh.Plugins) | 6 pipeline steps (PreValidation, PreOperation, sync and async PostOperation) and the closure Custom API | Dataverse sandbox; unit-tested on Linux |
| [Domain rules](src/Mcrh.Domain) | Risk, response due dates, lifecycle, closure rules, and idempotency keys; no Dataverse dependency | Shared by the plug-ins and Azure Functions |
| PCF controls: [Closure Readiness](src/pcf-closure-readiness), [Batch Impact](src/pcf-batch-impact) | Field control on the complaint form; dataset control on the Batch Cluster Complaints view | Model-driven app |
| [Traceability Workbench](src/traceability-app) | React Power Apps code app showing the complaint → batch → serial graph, timeline, and closure status | Power Apps; synthetic demo mode runs locally |
| [Azure Functions](src/Mcrh.Functions) | Complaint intake, integration outbox dispatcher and worker, status endpoint, and F&O API simulator | Locally in Docker (in-memory Dataverse) or against a real Dataverse environment |
| [Intake site](src/intake-web) | Public complaint form built with Astro | Locally in Docker |
| [F&O integration design](docs/fno-integration/) | Dual-write design, integration pattern decision guide, and X++ notes | Documentation |
| [X++ reference](fno-reference/) | Custom service, data contracts, and business event | Reference code, **not compiled or deployed** |

There is no real Dynamics 365 Finance & Operations (F&O) environment behind this project. An
executable simulator with synthetic fixtures stands in for F&O, alongside a written design for a
real integration.

## Screenshots

From the Developer environment the solution was built and tested in, with synthetic data.

| | |
|---|---|
| ![Closure Readiness control on the complaint form](docs/media/screens/complaint-form.png) | ![Batch Impact control on the Batch Cluster Complaints view](docs/media/screens/batch-impact.png) |
| Closure Readiness control: blockers from the Custom API | Batch Impact control: complaints grouped by legal entity, item and batch |
| ![Close refused by the PreValidation plug-in](docs/media/screens/closure-refused.png) | ![Investigation with its mandatory tasks](docs/media/screens/investigation-tasks.png) |
| Closing with open blockers is refused by a plug-in | Investigation and mandatory tasks created by a plug-in |

More in [docs/media/screens](docs/media/screens).

## How it works

```mermaid
flowchart LR
  Form[Intake site] -->|POST| Submit[submitComplaint]
  Submit --> Complaint[(Quality Complaint)]
  Complaint --> Plugins[Plug-ins] -->|async| Outbox[(Integration Request<br/>outbox)]
  Dispatch[dispatcher<br/>timer] -->|claim| Outbox
  Dispatch --> Queue[(queue)] --> Worker[worker]
  Worker -->|HTTP, retry on 429| FnO[F&O simulator]
  Worker -->|snapshots| Complaint
  App[Model-driven app<br/>+ PCFs] --> API[Closure Custom API] --> Complaint
```

1. **Intake.** A customer submits a complaint on the intake site. An Azure Function validates the
   request and creates the complaint in Dataverse, using the caller's `Idempotency-Key` to prevent
   duplicates.
2. **Plug-ins.** Sync plug-ins validate lifecycle transitions, calculate risk and the response due
   date, and create the investigation with its mandatory tasks. An async plug-in writes a pending
   integration request to the outbox table.
3. **Outbox enrichment.** A timer Function claims due integration requests and queues them. The
   worker calls the F&O API for product and batch data, retries `429` throttling and transient
   errors with backoff, and writes snapshots back to the complaint. Permanent errors end in a
   visible `Failed` state.
4. **Batch triage.** The Batch Impact control groups complaints by legal entity, item, and batch
   so repeat complaints on the same batch stand out.
5. **Closure gate.** Closing a complaint is refused while the Custom API reports blockers: an
   incomplete investigation, an open mandatory task, an unverified critical action, a missing root
   cause, or an unapproved resolution on a high- or critical-risk complaint.

See [docs/architecture.md](docs/architecture.md) for pipeline stages, the outbox state machine,
retry policy, closure rules, security, and configuration.

See [docs/business-case.md](docs/business-case.md) for the business scenario, requirements,
fit-gap analysis, and why MCRH uses a custom table instead of Case.

## Quick start

Requirements: Docker with Compose. No credentials are needed.

1. Start the local stack:

   ```bash
   docker compose up --build --wait
   ```

2. Open <http://localhost:4321> and submit a complaint. Try these synthetic fixtures:
   - `BE01` / `PUMP-MX400` / `BATCH-260421` — standard enrichment.
   - `BE01` / `SENSOR-S200` / `BATCH-260601` — returns `429`, then succeeds on retry.
   - Any unknown item (for example `UNKNOWN-ITEM`) — ends in `Failed` without retrying.

3. Check integration progress using the returned complaint reference (the function key is a
   local-only placeholder):

   ```bash
   curl -s http://localhost:7071/api/complaints/QC-20261207-XXXXXXXX \
     -H "x-functions-key: local-dev-function-key-not-a-secret"
   ```

4. Run the end-to-end tests against the running stack:

   ```bash
   node --test tests/e2e/*.test.mjs
   ```

For a guided walkthrough, see [docs/demo.md](docs/demo.md). Every endpoint is also in the Bruno
collection at [integration/bruno](integration/bruno).

### Against a real Dataverse environment

The Functions can run against a real Dataverse environment instead of the in-memory client:

1. Import the solution ([solution/README.md](solution/README.md)).
2. Create an Entra ID app registration and add it in Dataverse as an application user with the
   **MCRH Azure Integration Application User** role.
3. Set `MCRH_DATAVERSE_URL`, `MCRH_TENANT_ID`, `MCRH_CLIENT_ID`, and `MCRH_CLIENT_SECRET` (see
   [src/Mcrh.Functions](src/Mcrh.Functions)).

Once connected, the Dataverse plug-ins write the integration requests and the same dispatcher and
worker process them.

## How it is tested

| What | How | Command / Workflow |
|---|---|---|
| Domain rules and plug-ins | xUnit with a fake `IOrganizationService` on Linux | `dotnet test Mcrh.sln` |
| Functions, outbox, simulator, Web API client | xUnit with HTTP and Dataverse faked at the edges | `dotnet test Mcrh.sln` |
| PCFs, code app, intake site | Vitest with jsdom / happy-dom | `pnpm install && pnpm test` |
| Integration path | `node:test` against Docker: enrichment, 429 retry, permanent failure, legal-entity scoping, duplicate submission, key enforcement | `node --test tests/e2e/*.test.mjs` |
| Solution | `pac solution pack` with the plug-in package and PCF bundles | [solution.yml](.github/workflows/solution.yml) |
| Secrets | gitleaks over the full Git history | [ci.yml](.github/workflows/ci.yml) |

All checks run in GitHub Actions on every push and pull request to `main`. A manual workflow
([solution-deploy.yml](.github/workflows/solution-deploy.yml)) packs and imports the solution into
an environment configured via repository secrets; it has not been run.

## What I would do differently in production

- **Push instead of poll.** Register a Dataverse service endpoint (Azure Service Bus) on
  `Integration Request` create so the worker starts within seconds without waiting for a timer.
  Keep the outbox row as the source of truth and the timer as a safety net for missed messages.
- **Real F&O integration.** Read products and batches through OData or a custom service using an
  Entra app registration, receive batch status changes as business events, and evaluate dual-write
  or virtual entities for master data. [docs/fno-integration](docs/fno-integration/) covers the
  trade-offs per entity.
- **Identity and secrets.** Use managed identity for Dataverse and Azure Storage, Key Vault
  references for remaining secrets, and avoid function keys for service-to-service calls.
- **Operations.** Add Application Insights alerts on `Failed` integration requests and on the age
  of the oldest `Pending` request, plus a retry action for operators in the model-driven app.
- **ALM.** Deploy managed solutions per environment with deployment settings files for connection
  references and environment variables, run Solution Checker in CI, and require approvals between
  test and production.

## Limits

- **No real F&O environment.** The F&O side is simulated. The X++ code was never compiled and
  dual-write was never configured.
- **Plug-ins do not run in Docker.** In local mode, the in-memory Dataverse client only writes the
  outbox row. Risk calculation, investigation setup, and closure rules run in the plug-ins, which
  are unit-tested but not part of the Docker stack.
- **Imported over the original install only.** The cleaned solution was imported into the
  Developer environment it was built in and smoke-tested there (results in
  [solution/README.md](solution/README.md#import-results)), not into a fresh environment. The last
  two fixes (duplicate views, a hover colour) came after that import.
- **Unused environment variables.** The two environment variables in the solution are not read by
  any component yet.
- **Opaque canvas app diffs.** The canvas app is a binary `.msapp`, so its changes do not show up
  as readable diffs.

## Repository layout

```text
src/             Domain, Plugins, Functions, two PCFs, code app, intake site
tests/           .NET unit tests, end-to-end tests
solution/        Unpacked MCRHCore solution, pack script and mapping
data/sample/     Synthetic sample data and its import script
integration/     OpenAPI contract, Bruno collection, simulator fixtures
fno-reference/   X++ reference code (not compiled)
docs/            Architecture, demo script, F&O integration design, media
media/explainer/ Remotion source of the architecture animation
```

## Licence

[MIT](LICENSE). All data in this repository is synthetic.
