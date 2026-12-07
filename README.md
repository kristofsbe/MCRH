# MCRH: Manufacturing Complaint Resolution Hub

A Dynamics 365 / Power Platform solution that takes product complaints from customers, enriches
them with product and batch data from Dynamics 365 Finance & Operations, and refuses to close a
complaint until the investigation work is done.

![Architecture animation of the complaint flow](docs/media/mcrh-architecture.gif)

*Architecture animation (not a screen recording) with synthetic data.
[MP4 version](docs/media/mcrh-architecture.mp4). Source: [media/explainer](media/explainer).*

## What is in this repository

| Part | What it is | Where it runs |
|---|---|---|
| [Dataverse solution](solution/) | 11 tables, Quality Operations model-driven app, Mobile Quality Capture canvas app, business rules, 6 security roles, 2 Dataverse-only cloud flows, custom connector | Built in and exported from a Power Platform Developer environment; packs with `pac` in CI |
| [Plug-ins](src/Mcrh.Plugins) | 6 steps across PreValidation, PreOperation and PostOperation (sync and async), plus the closure Custom API | Dataverse sandbox; unit-tested on Linux |
| [Domain rules](src/Mcrh.Domain) | Risk, response due date, lifecycle, closure rules, idempotency keys; no Dataverse dependency | Shared by the plug-ins and the Functions |
| [PCF controls](src/pcf-closure-readiness) | Closure Readiness (field, on the complaint form) and [Batch Impact](src/pcf-batch-impact) (dataset, on the Batch Cluster Complaints view) | Model-driven app |
| [Traceability Workbench](src/traceability-app) | React Power Apps code app: complaint → batch → serial graph, timeline, closure status | Power Apps; synthetic demo mode runs locally |
| [Azure Functions](src/Mcrh.Functions) | Complaint intake, integration outbox dispatcher and worker, F&O API simulator | Locally in Docker, with an in-memory Dataverse or a real one |
| [Intake site](src/intake-web) | Public complaint form (Astro) | Locally in Docker |
| [F&O integration design](docs/fno-integration/) | Dual-write design, integration pattern decision guide, notes | Documentation |
| [X++ reference](fno-reference/) | Custom service, data contracts, business event | Reference code, **not compiled or deployed** |

There is no real F&O environment behind this project. The F&O side is an executable simulator
with synthetic fixtures, plus a design for the real integration.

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

1. A customer submits a complaint on the intake site. An Azure Function validates it and creates
   the complaint in Dataverse, idempotently on the caller's `Idempotency-Key`.
2. Plug-ins validate lifecycle transitions, calculate risk and the response due date, create the
   investigation with its mandatory tasks, and asynchronously write an integration request.
3. A timer Function claims due integration requests and queues them. The worker calls the F&O
   API for the product and batch, retries throttling and transient errors with backoff, and
   writes the snapshots back to the complaint. Permanent errors end in a visible Failed state.
4. The Batch Impact control groups complaints by legal entity, item and batch, so a batch with
   several complaints stands out.
5. Closing a complaint is refused while the Custom API reports blockers: open investigation,
   open mandatory task, unverified critical action, missing root cause, or an unapproved
   resolution on a high-risk complaint.

[docs/architecture.md](docs/architecture.md) has the details: pipeline stages, the outbox state
machine, retry policy, closure rules, security and configuration.

## Quick start

Requirements: Docker with Compose. Nothing else, and no credentials.

```bash
docker compose up --build --wait
```

- Open <http://localhost:4321> and submit a complaint, for example legal entity `BE01`, item
  `PUMP-MX400`, batch `BATCH-260421`.
- Follow it through the integration (the function key is a local-only placeholder):

  ```bash
  curl -s http://localhost:7071/api/complaints/QC-20261207-XXXXXXXX \
    -H "x-functions-key: local-dev-function-key-not-a-secret"
  ```

  Item `SENSOR-S200` shows a 429 followed by a successful retry; an item that does not exist in
  the fixtures shows the Failed state.
- Run the end-to-end tests against the running stack: `node --test tests/e2e/`.
- [docs/demo.md](docs/demo.md) is a short demo script; [integration/bruno](integration/bruno) is
  a Bruno collection for every endpoint.

### Against a real Dataverse environment

The Functions can use a real environment instead of the in-memory one. Import the solution
([solution/README.md](solution/README.md)), create an app registration in Entra ID, add it as an
application user with the "MCRH Azure Integration Application User" role, and set
`MCRH_DATAVERSE_URL`, `MCRH_TENANT_ID`, `MCRH_CLIENT_ID` and `MCRH_CLIENT_SECRET` (see
[src/Mcrh.Functions](src/Mcrh.Functions)). The plug-ins then write the integration requests and the
same dispatcher and worker process them.

## How it is tested

| What | How | Command |
|---|---|---|
| Domain rules and plug-ins | xUnit with a fake `IOrganizationService`, on Linux | `dotnet test Mcrh.sln` |
| Functions, outbox, simulator, Web API client | xUnit; HTTP and Dataverse faked at the edges | `dotnet test Mcrh.sln` |
| PCFs, code app, intake site | Vitest, jsdom/happy-dom | `pnpm install && pnpm test` |
| Integration path | `node:test` against the Docker stack: enrichment, 429 retry, permanent failure, legal-entity scoping, duplicate submission, key enforcement | `node --test tests/e2e/` |
| Solution | `pac solution pack` with the plug-in package and PCF bundles | [solution.yml](.github/workflows/solution.yml) |
| Secrets | gitleaks over the full history | [ci.yml](.github/workflows/ci.yml) |

All of it runs in GitHub Actions on every push. A manual workflow
([solution-deploy.yml](.github/workflows/solution-deploy.yml)) imports the solution into an
environment named by repository secrets; it has not been run.

## What I would do differently in production

- **Push instead of poll.** Register a Dataverse service endpoint (Azure Service Bus) on the
  integration request create, so the worker starts within seconds without a polling timer. Keep
  the outbox row as the source of truth and the timer as the safety net for missed messages.
- **Real F&O.** Read products and batches through OData or a custom service with an Entra app
  registration, receive batch status changes as business events, and consider dual-write or
  virtual entities for master data. [docs/fno-integration](docs/fno-integration/) explains the
  trade-offs per entity.
- **Identity and secrets.** Managed identity for Dataverse and storage, Key Vault references for
  anything left, no function keys for service-to-service calls.
- **Operations.** Application Insights alerts on Failed integration requests and on the age of
  the oldest Pending request; a "retry" action for operators in the model-driven app.
- **ALM.** Managed solutions per environment, deployment settings files for connection
  references and environment variables, Solution Checker in the pipeline, and approvals between
  test and production.

## Limits

- No F&O environment was used. The X++ was never compiled; dual-write was never configured.
- In local mode the in-memory Dataverse only writes the outbox row; risk, investigations and
  closure rules run in the plug-ins, which are unit-tested but not part of the Docker stack.
- The cleaned solution in `solution/` packs, but has not been imported again after removing four
  flows and renaming the business rules.
- The seven environment variables in the solution are not read by any component yet.
- The canvas app is a binary `.msapp`, so its changes do not show up as readable diffs.

## Repository layout

```
src/            Domain, Plugins, Functions, two PCFs, code app, intake site
tests/          .NET unit tests, end-to-end tests
solution/       Unpacked MCRHCore solution, pack script and mapping
data/sample/    Synthetic sample data and its import script
integration/    OpenAPI contract, Bruno collection, simulator fixtures
fno-reference/  X++ reference code (not compiled)
docs/           Architecture, demo script, F&O integration design, media
media/explainer Remotion source of the architecture animation
```

## Licence

[MIT](LICENSE). All data in this repository is synthetic.
