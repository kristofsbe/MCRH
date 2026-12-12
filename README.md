# Manufacturing Complaint Resolution Hub (MCRH)

A pump fails and a customer’s production line stops. The quality manager needs to know **which other reports concern the same batch** and **whether the team has done enough to close this complaint**.

MCRH is a Power Apps workspace for manufacturing complaints. It groups reports by company, product and batch. Dataverse creates an investigation for each complaint and blocks closure while required work remains open.

[Watch the 34-second walkthrough (MP4)](docs/media/complaint-review.mp4?raw=true) · [Full-size screens](docs/media/screens/README.md) · [Try it locally](#try-it-locally)

![Power Apps walkthrough showing two critical pump complaints, the open investigation tasks, four reasons closure is blocked and Dataverse refusing the save](docs/media/complaint-review.gif)

*Annotated captures from the Quality Operations app in a Power Platform Developer environment. This is a fictional client brief with synthetic data. An HTTP simulator supplies Dynamics 365 Finance & Operations (F&O) data.*

## A shift in the quality office

The manufacturer operates two companies, BE01 and NL01. Both use batch number `BATCH-260421` for the MX400 pump. The brief is to accept reports even when the company’s planning system (ERP) is slow, keep the companies’ records separate and give managers evidence for every closure decision.

1. **Record the breakdown.** The customer reports the pump, batch and line stoppage on the [intake form](src/intake-web). The customer gets a reference while the product and batch lookup runs in the background. In Dataverse a critical complaint has a four-hour **response** target.
2. **Check the pattern.** The [Batch Impact view](docs/media/screens/batch-impact.png) shows three BE01 complaints and two NL01 complaints. The manager opens the critical BE01 report marked *ClosureReview*. Treating all five as one production batch would send the investigator after the wrong units.
3. **Review the work.** The [investigation](docs/media/screens/investigation-tasks.png) still has three open tasks covering containment, traceability and root cause. The [Closure tab](docs/media/screens/complaint-form.png) lists four blockers. The investigation and mandatory work are unfinished, the root cause is missing and the customer resolution still needs approval.
4. **Decide whether to close.** The manager selects *Closed* and saves. [Dataverse refuses the change](docs/media/screens/closure-refused.png). The complaint stays open. Once the team clears the blockers, the same check allows closure. A warning, such as a late customer update, can remain.

## Architecture

![The intake Function creates a Dataverse complaint. Power Apps displays it and requests closure. An asynchronous plug-in writes a request for Azure Functions to queue, query the F&O simulator and link the returned snapshots.](docs/media/complaint-architecture.svg)

| Decision | How it works | Trade-off |
|---|---|---|
| Keep ERP calls off the save path | A Dataverse plug-in writes an Integration Request after the save. Azure Functions claims due requests, queues the work and retries temporary failures. | Batch facts arrive later. The request records attempts and errors so an operator can investigate a failed lookup. |
| Check closure twice | The [form control](src/pcf-closure-readiness) calls a Custom API to explain blockers. A [plug-in](src/Mcrh.Plugins/ValidateComplaintTransition.cs) reads current records on save and applies the [same rules](src/Mcrh.Domain/ClosureEvaluator.cs) to app, flow and API updates. | The extra reads protect against a stale form. For example, an investigator can reopen a task after the manager last refreshed. |
| Use a dedicated complaint table | Manufacturing investigations, batch links and corrective actions belong to the quality team. | The team gets a calculated response deadline. Native Customer Service routing and SLA calendars would need [a different design](docs/business-case.md#why-a-custom-table-instead-of-the-case-table). |

[Architecture and retry policy](docs/architecture.md) · [Animated technical walkthrough](docs/media/mcrh-architecture.mp4?raw=true) · [Business case and access roles](docs/business-case.md)

## Try it locally

Both options use synthetic data and work without a Microsoft account. They run independently.

### Explore a complaint in the read-only Workbench

With Node.js 22 and pnpm, run from the repository root.

```bash
pnpm install --frozen-lockfile
pnpm --filter @mcrh/traceability-app dev
```

Open <http://127.0.0.1:4173>. Select `QC-DEMO-CRITICAL` and follow the pump to its batch, serial and sales order. Switch to `QC-DEMO-READY` to see a case with no blockers. The [Workbench](src/traceability-app) has its own fixtures. The Power Apps wrapper reads complaint headers only.

### Exercise intake and background processing

Start Docker Compose. This runs the actual Astro site and Azure Functions with Azurite, an in-memory Dataverse substitute and the F&O simulator. **The Dataverse plug-ins and the Quality Operations screens in the video require Power Platform.**

```bash
docker compose up --detach --build --wait
```

Open <http://localhost:4321>. Use a fictional name, `reporter@example.test`, severity *Major* and a description such as “The pump seal leaked during startup.” Enter the identifiers from one row below, tick the consent box and submit. Copy the reference on the confirmation screen.

| Legal entity | Item | Batch | Expected result |
|---|---|---|---|
| BE01 | PUMP-MX400 | BATCH-260421 | MX400 Process Pump, `InvestigationRequired` |
| NL01 | PUMP-MX400 | BATCH-260421 | Same item and number, `OnHold` |
| BE01 | SENSOR-S200 | BATCH-260601 | First lookup returns HTTP 429, second succeeds |
| BE01 | UNKNOWN-ITEM | Leave blank | `failed` after one attempt |

Replace the reference below and repeat the request after a few seconds. The key is a local placeholder. An integration state of `complete` means the lookup finished. The complaint can still be open.

```bash
reference='QC-YYYYMMDD-XXXXXXXX'
curl -sS "http://localhost:7071/api/complaints/$reference" \
  -H 'x-functions-key: local-dev-function-key-not-a-secret'
```

Run the six [end-to-end scenarios](tests/e2e/integration-path.test.mjs) with Node.js 22 while the stack is up. They also check duplicate submissions and key enforcement.

```bash
node --test tests/e2e/*.test.mjs
docker compose down
```

[Guided demo](docs/demo.md) · [Bruno requests](integration/bruno) · [OpenAPI contract](integration/openapi.json) · [Simulator fixtures](integration/simulator-fixtures)

## Engineering evidence

- The [unpacked solution](solution/README.md) includes the model-driven app, [tablet app](docs/media/screens/canvas-app.png), security roles, flows and plug-in registrations. The [import notes](solution/README.md#import-results) record what ran in the Developer environment, including the control version issue and its fix.
- [Plug-in tests](tests/Mcrh.Domain.Tests/PluginAdapterTests.cs) exercise the Dataverse pipeline with a fake organisation service. [Registration tests](tests/Mcrh.Domain.Tests/RegistrationContractTests.cs) compare the required columns, stages and images against the exported XML.
- The [Functions client](src/Mcrh.Functions/Dataverse/DataverseWebApiClient.cs) uses alternate keys for duplicate intake and conditional writes for competing workers. [HTTP contract tests](tests/Mcrh.Functions.Tests/DataverseWebApiClientTests.cs) inspect the actual requests using a scripted handler.

Run these focused checks with the .NET 10 SDK and Node.js 22. The sample validator runs offline.

```bash
dotnet test tests/Mcrh.Domain.Tests --filter 'FullyQualifiedName~PluginAdapterTests|FullyQualifiedName~RegistrationContractTests'
dotnet test tests/Mcrh.Functions.Tests --filter 'FullyQualifiedName~DataverseWebApiClientTests'
node data/sample/import-sample-data.mjs
```

## Before a production rollout

- **Connect and validate the ERP.** Only product and batch lookups run through the worker. A live F&O service needs an authenticated [client adapter](src/Mcrh.Functions/Services/FnoClient.cs). The [X++ reference](fno-reference) is uncompiled and [dual-write](docs/fno-integration/dual-write-design.md) remains a design.
- **Test a clean install.** Previous smoke tests upgraded the original Developer environment. The latest plug-in and registration changes have local coverage only. Verify a fresh import, role permissions, connector settings and the [seed script](data/sample) in a disposable environment.
- **Plan for delayed work.** Monitor failed plug-in jobs and ageing requests. The outbox row is created asynchronously after the complaint commits. Request-level concurrency checks protect individual attempts. Overlapping lookups after an identifier correction still need a complaint-level version check.
- **Agree on history and scale.** Shared snapshots hold the latest retrieved facts. An audit requiring the exact facts seen at closure would need versioned copies. [Batch Impact](src/pcf-batch-impact) counts up to 20,000 loaded rows in the browser. Larger views need server-side aggregation.

[MIT licence](LICENSE) · [Media sources](media/explainer)
