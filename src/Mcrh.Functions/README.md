# Mcrh.Functions

Status: `WORKING-LOCAL` — the .NET 8 isolated provider builds, its automated tests pass, and all nine triggers were discovered and exercised locally where applicable on 13 July 2026. Sanitized evidence and the exact live gaps are recorded in [`docs/status/azure`](../../docs/status/azure/README.md).

## Implemented surface

The HTTP trigger names, routes, headers, authorization levels, request bodies, response bodies, and operation IDs project the frozen `integration/openapi/mcrh-api.openapi.json` version `1.0.0`:

- anonymous `submitComplaint` intake with strict JSON validation, correlation, Dataverse-alternate-key idempotency, and a three-field public response;
- legal-entity-scoped product, batch, and serial traceability queries;
- idempotent quality-investigation and replacement-order commands;
- idempotent F&O event simulation;
- `processIntegrationRequest` queue work with dequeue-count attempts, persisted lifecycle transitions, and retryable/permanent classification;
- `reconcileIntegrationRequests` every five minutes for due Pending or abandoned InProgress work.

Internal F&O endpoints use Function authorization. Only public intake is anonymous. Responses and logs never expose Dataverse GUIDs, environment URLs, raw request bodies, reporter email/name, credentials, or technical exception details.

## Deterministic simulator

Runtime data is copied from [`integration/simulator-data/simulator-fixtures.json`](../../integration/simulator-data/simulator-fixtures.json) during build. It contains 15 products, 20 batches, three serial graphs, and an intentional BE01/NL01 composite-key collision. The development-only `x-mcrh-simulation-mode` values are `success`, `not-found`, `throttled`, `delayed`, `transient-failure`, `permanent-failure`, and `duplicate`. Their exact status/code/retry behavior is in [`simulation-mode-matrix.json`](../../integration/simulator-data/simulation-mode-matrix.json).

## Dataverse identity and adapter

`IDataverseClient` isolates all Dataverse calls. When the canonical URL, tenant, client, and client-secret settings are configured, `DataverseWebApiClient` uses `ClientSecretCredential`, the baseline app-registration path. When the URL and client ID are configured with neither tenant nor secret, it uses that client ID with `ManagedIdentityCredential`; this is additive and fails closed if token acquisition fails. The process-local adapter is available only when `AZURE_FUNCTIONS_ENVIRONMENT=Development`, no Azure host marker is present, and every Dataverse setting is empty. Azure/Production, partial, malformed, mixed, and placeholder configurations fail during startup rather than accepting transient in-memory complaints.

The Web API adapter uses canonical `mcrh_` names, alternate-key upserts, explicit columns, and safe error categories. Public intake sends only intake-owned fields; calculated risk, response due time, lifecycle, closure readiness, and integration state remain plug-in-owned so `EnrichComplaintCreate` stays authoritative. Attempt start, success, retryable failure, and permanent failure address the Integration Request through its actual idempotency alternate key, then update its attempt/timing fields and parent complaint integration state in one Dataverse changeset. The distinct request reference is retained only as the external diagnostic label. Reconciliation selects both identities, considers only due Pending work or abandoned InProgress work, and increments the persisted attempt. Queue command markers that lack the frozen HTTP command payload are rejected as `PermanentContract`; they are never marked Complete as no-ops. Public intake idempotency is enforced by the Dataverse alternate key. Simulator command idempotency is scoped by operation and legal entity; command/event results use a hashed-key Azure Table in the canonical `AzureWebJobsStorage` account so they survive restarts and scale-out. Only explicit storage-free local/unit execution falls back to process memory. The live app-registration, application-user permissions, entity-set/navigation metadata, managed identity, and Application Insights ingestion remain `REFERENCE-UNVALIDATED` until the human operator executes the deployment and identity runbooks.

## Local verification

Install .NET 8, Azure Functions Core Tools v4, and Azurite. Copy `local.settings.example.json` to the ignored `local.settings.json`; it explicitly selects non-Azure Development mode and leaves all Dataverse values empty. The empty Application Insights value is intentional for local execution. Then run:

```bash
dotnet restore Mcrh.sln
dotnet build Mcrh.sln --configuration Release --no-restore
dotnet test tests/functions/Mcrh.Functions.Tests.csproj --configuration Release --no-build
npx -y azurite@3.35.0 --silent
cd src/Mcrh.Functions
npx -y azure-functions-core-tools@4 start
```

Use the placeholder-safe Bruno collection in [`integration/collections`](../../integration/collections/README.md). The queue expects JSON compatible with `IntegrationWorkItem`; the Azure Queue dequeue count overrides a stale body attempt, and retries occur only when `RetryableIntegrationException` is thrown. Invalid queue messages are discarded without logging their body. Queue runtime settings cap dequeue attempts at five with a 30-second visibility timeout.

Deployment, app-registration, managed-identity, verification, and evidence procedures are under [`docs/status/azure`](../../docs/status/azure/README.md).
