# Demo script

A walkthrough of about ten minutes. Part 1 needs only Docker. Part 2 needs a Power Platform
environment with the solution imported ([solution/README.md](../solution/README.md)) and the
sample data loaded ([data/sample](../data/sample)); a free Developer environment is enough.

## Before you start

```bash
docker compose up --build --wait      # about 15 s once images are built
export KEY=local-dev-function-key-not-a-secret
status() { curl -s "http://localhost:7071/api/complaints/$1" -H "x-functions-key: $KEY" | jq; }
```

Have the [architecture animation](media/mcrh-architecture.mp4) and
[architecture.md](architecture.md) open in another tab.

## Part 1: the integration path (local)

1. **The problem, in one sentence.** Quality teams need product and batch facts from the ERP
   on every complaint, and must not close complaints with open work.
2. **Submit a complaint.** Open <http://localhost:4321>, fill in legal entity `BE01`, item
   `PUMP-MX400`, batch `BATCH-260421`, severity Major. Note the reference on the confirmation.
   - Point out: the browser posts to the site's own endpoint; only the server knows the
     Functions URL and key. A retried submission reuses its idempotency key and gets the same
     reference back, so a network retry cannot create a second complaint.
3. **Follow it.** `status QC-…` a few times: `pending` → `complete`, with the product and batch
   snapshot. Show the `docker compose logs -f functions` lines for the dispatcher claim and the
   worker.
4. **Throttling.** Submit again with item `SENSOR-S200`, batch `BATCH-260601`. The status shows
   attempt 1 with `lastError: "F&O throttled the request."` and a `nextAttemptAtUtc`, then
   `complete` at attempt 2.
   - Point out: backoff honours `Retry-After`; retrying is the outbox's job, not the queue's.
5. **Permanent failure.** Submit item `NO-SUCH-ITEM`. Status goes to `failed` after one attempt
   with a readable error. In Dataverse this is also an Integration Failure row that an operator
   can see.
6. **Legal entities.** Submit `NL01 / PUMP-MX400 / BATCH-260421`. The batch status is `OnHold`,
   not `InvestigationRequired` as in BE01: same batch number, different company.
7. **Tests.** `node --test tests/e2e/*.test.mjs` runs these scenarios automatically; CI runs them on every push.

## Part 2: in Dataverse

1. **Quality Operations app.** Open a sample complaint (for example `QC-DEMO-CRITICAL`). Show
   the calculated risk and response due date set by the PreOperation plug-in, and the
   investigation with its three mandatory tasks created by the PostOperation plug-in.
2. **Batch Impact control.** Open the Batch Cluster Complaints view. The control groups the
   complaints by legal entity, item and batch, ranks the batches, and keeps the NL01 batch with
   the same number apart from the BE01 one.
3. **Closure Readiness control.** Press refresh: it calls `mcrh_EvaluateComplaintClosure` and
   lists the blockers. Try to move the complaint to Closed: the PreValidation plug-in refuses.
4. **Resolve.** Complete the investigation and tasks, verify the critical action, enter the root
   cause, approve the customer resolution. Refresh: Ready (or Warning). Close the complaint.
5. **Traceability Workbench.** Open the code app and follow the complaint to its batch, serial
   and sales order.

## Part 3: with a real F&O (design)

Walk through [choosing-an-integration-pattern.md](fno-integration/choosing-an-integration-pattern.md):
which data would be dual-written, which read through virtual entities or OData, and why batch
status changes would arrive as business events. Show the X++ custom service in
[fno-reference](../fno-reference) and say plainly that it is reference code that was never compiled.

## Questions worth preparing for

- Why an outbox instead of calling F&O from a plug-in? Plug-ins run in a two-minute sandbox
  inside the Dataverse transaction; an external call there couples the user's save to F&O
  availability and cannot be retried safely.
- Why poll instead of a Service Bus endpoint? It keeps the local stack free of Azure
  dependencies. In production I would add the push path and keep polling as the safety net.
- What happens if two dispatchers run? The claim uses `If-Match` on the row's ETag; the loser
  gets 412 and skips the row.
- What if a queue message arrives twice or late? The worker only writes if the request is still
  InProgress at its own attempt number, again guarded by the ETag, so an old attempt cannot
  overwrite a newer result.
