// End-to-end test of the local integration path, against the docker compose stack:
// intake site -> submitComplaint -> outbox row -> dispatcher -> queue -> F&O simulator -> snapshots.
// Run with: docker compose up --build --wait && node --test tests/e2e/*.test.mjs
import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { test } from "node:test";

const intakeUrl = process.env.MCRH_INTAKE_URL ?? "http://localhost:4321";
const functionsUrl = process.env.MCRH_FUNCTIONS_URL ?? "http://localhost:7071";
const functionKey = process.env.MCRH_FUNCTION_KEY ?? "local-dev-function-key-not-a-secret";
const timeoutMs = Number(process.env.MCRH_E2E_TIMEOUT_MS ?? 60_000);

function complaint(overrides) {
  return {
    reporterName: "Synthetic Reporter",
    reporterEmail: "reporter@example.test",
    company: "Synthetic Manufacturing",
    legalEntity: "BE01",
    itemNumber: "PUMP-MX400",
    batchNumber: "BATCH-260421",
    description: "Synthetic seal leak found during the end-to-end test.",
    perceivedSeverity: "Major",
    consentAccepted: true,
    sourcePage: "/",
    ...overrides,
  };
}

async function submit(body, idempotencyKey = randomUUID()) {
  const response = await fetch(`${intakeUrl}/api/intake/complaints`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Origin: intakeUrl,
      "x-correlation-id": `e2e-${randomUUID()}`,
      "Idempotency-Key": idempotencyKey,
    },
    body: JSON.stringify(body),
  });
  return { status: response.status, body: await response.json() };
}

async function status(reference, headers = { "x-functions-key": functionKey }) {
  return fetch(`${functionsUrl}/api/complaints/${encodeURIComponent(reference)}`, {
    headers: { "x-correlation-id": `e2e-poll-${randomUUID()}`, ...headers },
  });
}

async function waitForFinalState(reference) {
  const deadline = Date.now() + timeoutMs;
  let last;
  while (Date.now() < deadline) {
    const response = await status(reference);
    if (response.ok) {
      last = await response.json();
      if (last.integrationState === "complete" || last.integrationState === "failed") return last;
    }
    await new Promise((resolve) => setTimeout(resolve, 1_000));
  }
  assert.fail(`Complaint ${reference} did not finish within ${timeoutMs} ms. Last status: ${JSON.stringify(last)}`);
}

test("a complaint is enriched with the F&O product and batch snapshot", async () => {
  const accepted = await submit(complaint());
  assert.equal(accepted.status, 202);
  assert.match(accepted.body.complaintReference, /^QC-\d{8}-[0-9A-F]{8}$/);

  const final = await waitForFinalState(accepted.body.complaintReference);

  assert.equal(final.integrationState, "complete");
  assert.equal(final.attempts, 1);
  assert.equal(final.product.productName, "MX400 Process Pump");
  assert.equal(final.batch.qualityStatus, "InvestigationRequired");
});

test("a throttled F&O call (429) is retried and then succeeds", async () => {
  const accepted = await submit(complaint({ itemNumber: "SENSOR-S200", batchNumber: "BATCH-260601" }));
  assert.equal(accepted.status, 202);

  const final = await waitForFinalState(accepted.body.complaintReference);

  assert.equal(final.integrationState, "complete");
  assert.equal(final.attempts, 2);
  assert.equal(final.product.itemNumber, "SENSOR-S200");
});

test("an item unknown to F&O ends in a visible Failed state without retries", async () => {
  const accepted = await submit(complaint({ itemNumber: "UNKNOWN-ITEM", batchNumber: undefined }));
  assert.equal(accepted.status, 202);

  const final = await waitForFinalState(accepted.body.complaintReference);

  assert.equal(final.integrationState, "failed");
  assert.equal(final.attempts, 1);
  assert.match(final.lastError, /does not exist in F&O/);
  assert.equal(final.product, undefined);
});

test("the same batch number in another legal entity is a different batch", async () => {
  const accepted = await submit(complaint({ legalEntity: "NL01" }));

  const final = await waitForFinalState(accepted.body.complaintReference);

  assert.equal(final.batch.legalEntity, "NL01");
  assert.equal(final.batch.qualityStatus, "OnHold");
});

test("resubmitting with the same Idempotency-Key returns the original reference", async () => {
  const key = randomUUID();
  const first = await submit(complaint(), key);
  const second = await submit(complaint(), key);

  assert.equal(first.status, 202);
  assert.equal(second.status, 202);
  assert.equal(second.body.complaintReference, first.body.complaintReference);
});

test("the Functions endpoints require a function key", async () => {
  const statusResponse = await status("QC-20260101-00000000", {});
  const intakeResponse = await fetch(`${functionsUrl}/api/intake/complaints`, {
    method: "POST",
    headers: { "Content-Type": "application/json", "x-correlation-id": "e2e-no-key", "Idempotency-Key": randomUUID() },
    body: JSON.stringify(complaint()),
  });

  assert.equal(statusResponse.status, 401);
  assert.equal(intakeResponse.status, 401);
});
