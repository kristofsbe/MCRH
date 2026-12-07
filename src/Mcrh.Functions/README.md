# Mcrh.Functions

.NET 10 isolated Azure Functions app: public complaint intake, the integration outbox dispatcher
and worker, a complaint status endpoint, and the F&O API simulator.

| Function | Trigger | Auth |
|---|---|---|
| `submitComplaint` | `POST /api/intake/complaints` | function key (called by the intake site) |
| `getComplaintStatus` | `GET /api/complaints/{reference}` | function key |
| `getFnoProduct`, `getFnoBatch`, `getFnoSerialTraceability` | `GET /api/fno/...` | function key |
| `createFnoQualityInvestigation`, `createFnoReplacementOrder`, `simulateFnoEvent` | `POST /api/fno/...` | function key |
| `dispatchIntegrationRequests` | timer, `%MCRH_DISPATCH_SCHEDULE%` | |
| `processIntegrationRequest` | queue `mcrh-integration-requests` | |

The HTTP contract is [integration/openapi.json](../../integration/openapi.json). How the outbox,
retries and simulator work is in [docs/architecture.md](../../docs/architecture.md#integration-the-outbox).

## Run

The easiest way is `docker compose up --build --wait` from the repository root. Without Docker:

```bash
cp src/Mcrh.Functions/local.settings.example.json src/Mcrh.Functions/local.settings.json
npx azurite --silent &          # storage emulator
cd src/Mcrh.Functions && func start
```

With every `MCRH_DATAVERSE_*` setting empty and `AZURE_FUNCTIONS_ENVIRONMENT=Development`, the
app uses `InMemoryDataverseClient`. Data is lost on restart.

## Real Dataverse

Set `MCRH_DATAVERSE_URL` and `MCRH_CLIENT_ID`, plus either `MCRH_TENANT_ID` and
`MCRH_CLIENT_SECRET` (app registration) or neither (managed identity). The identity needs an
application user in the environment with the "MCRH Azure Integration Application User" role. A
partial or malformed configuration stops the app at startup rather than falling back to memory.
`DataverseWebApiClient` uses the Web API with alternate keys, `$batch` changesets and `If-Match`.

## Test

`dotnet test Mcrh.sln` runs the unit tests in `tests/Mcrh.Functions.Tests`;
`node --test tests/e2e/*.test.mjs` runs the end-to-end tests against the Docker stack.
