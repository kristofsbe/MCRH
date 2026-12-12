# Demo script

Start with the [34-second complaint review](media/complaint-review.mp4). It uses the
[Developer environment captures](media/screens/README.md) of `QC-20261207-B7556C6E`.
The four blockers explain why the manager could not save the complaint as Closed.

The following exercises use separate datasets. Part 1 needs Docker Compose, curl and jq.
The test command also needs Node.js 22. For Part 2 use a disposable Power Platform environment
with the [solution](../solution/README.md) and [sample records](../data/sample) already installed.
Without that environment, the screenshots show the same controls.

## Before you start

```bash
docker compose up --detach --build --wait
export KEY=local-dev-function-key-not-a-secret
complaint_status() { curl -s "http://localhost:7071/api/complaints/$1" -H "x-functions-key: $KEY" | jq; }
```

Use only synthetic details, for example `Demo Reporter`, `reporter@example.test` and
“The pump seal leaked during startup.” Tick the consent box before submitting.

## Part 1 · Local integration

1. **The problem, in one sentence.** Quality teams need product and batch facts from the ERP
   on every complaint, and must not close complaints with open work.
2. **Submit a complaint.** Open <http://localhost:4321>, fill in legal entity `BE01`, item
   `PUMP-MX400`, batch `BATCH-260421`, severity Major. Note the reference on the confirmation.
   - The browser posts to the site’s own endpoint. Only the server knows the
     Functions URL and key. A retried submission reuses its idempotency key and gets the same
     reference back, so a network retry cannot create a second complaint.
3. **Follow it.** Repeating `complaint_status QC-…` shows the state change from `pending` to `complete`
   with product and batch snapshots. Show the `docker compose logs -f functions` lines for the dispatcher claim and the
   worker.
4. **Throttling.** Submit again with item `SENSOR-S200`, batch `BATCH-260601`. The status shows
   attempt 1 with `lastError: "F&O throttled the request."` and a `nextAttemptAtUtc`, then
   `complete` at attempt 2.
   - The worker honours `Retry-After` when scheduling the next attempt.
5. **Permanent failure.** Submit item `NO-SUCH-ITEM`. Status goes to `failed` after one attempt
   with a readable error. In Dataverse this is also an Integration Failure row that an operator
   can see.
6. **Legal entities.** Submit `NL01 / PUMP-MX400 / BATCH-260421`. The batch status changes from
   `InvestigationRequired` in BE01 to `OnHold` in NL01.
7. **Tests.** `node --test tests/e2e/*.test.mjs` runs these scenarios automatically. Run
   `docker compose down` when done.

## Part 2 · Quality Operations in Dataverse

1. **Triage.** In Quality Operations, open Batch Cluster Complaints. Find `BATCH-260421` and
   compare the BE01 and NL01 groups. The sample import and the video have different row counts.
2. **Inspect the work.** Open `QC-DEMO-CRITICAL` and follow its investigation `INV-DEMO-001`.
   The seed includes a mandatory task still open and a critical action awaiting verification.
   The seed script bypasses custom logic when run as documented. For evidence of automatic
   task creation, see the [import smoke test](../solution/README.md#import-results).
3. **Refresh the Closure tab.** Expect five blockers for the seeded complaint. Unlike the
   four in the video, these include an unverified critical action. Warnings can vary with the
   age of the synthetic dates. Try to save as Closed and read the blocking conditions.
   Set Lifecycle back to Closure Review to unlock the form.
4. **Compare a second record.** Refresh closure on `QC-DEMO-READY`. The investigation is complete,
   mandatory tasks are done and the resolution is approved. Warnings alone allow closure.

### Optional local traceability view

Run the [read-only Workbench](../src/traceability-app/README.md) and choose `QC-DEMO-CRITICAL`.
Follow serial `SN-MX400-0042` to sales order `SO-DEM-1042`. This is a separate browser fixture
with a familiar reference. The Power Apps wrapper currently reads only complaint headers.

## Part 3 · Design for a live F&O connection

The [integration design](fno-integration/choosing-an-integration-pattern.md) explains when to
use dual-write, virtual entities or OData and why batch status changes suit business events.
The [X++ custom service](../fno-reference) is uncompiled reference code.

## Questions worth preparing for

- Why use an outbox? Calling F&O during the save would hold the Dataverse transaction open
  while waiting for an external system. A separate request lets the worker retry the lookup
  without asking the customer to submit again.
- Why poll instead of a Service Bus endpoint? It keeps the local stack free of Azure
  dependencies. In production I would add the push path and keep polling as the safety net.
- What happens if two dispatchers run? The claim uses `If-Match` on the row's ETag; the loser
  gets 412 and skips the row.
- What if a queue message arrives twice or late? The worker checks the request state and attempt
  number. An ETag protects the request and complaint updates against a newer attempt. Snapshot upserts happen separately. See the
  [concurrency limits](architecture.md#integration-the-outbox).
