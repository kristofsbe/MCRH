# MCRH API collection

This directory contains a Bruno collection for every operation in the frozen
`integration/openapi/mcrh-api.openapi.json` contract and one-click requests for
every development simulation mode.

## Safety and setup

1. Install Bruno and open this directory as a collection.
2. Select the `Local placeholder` environment.
3. Keep `baseUrl` as `http://localhost:7071` for local use, or replace it in a
   private, untracked environment with the deployed Function host.
4. Replace `<set-locally-never-commit>` with a Function key only in that private
   environment. Public intake never sends the key.
5. Start the Function host and run requests in sequence.

All checked-in bodies, references, account numbers, timestamps, correlation
IDs, and idempotency keys are synthetic. The collection contains no tenant,
subscription, environment, application, or Dataverse identifiers.

## Coverage

| Folder | Frozen operations / behavior |
|---|---|
| `00-intake` | `submitComplaint` (anonymous) |
| `01-queries` | `getFnoProduct`, `getFnoBatch`, `getFnoSerialTraceability` |
| `02-commands` | `createFnoQualityInvestigation`, `createFnoReplacementOrder` |
| `03-events` | `simulateFnoEvent` |
| `04-simulation-modes` | `success`, `not-found`, `throttled`, `delayed`, `transient-failure`, `permanent-failure`, `duplicate` |

The simulation-mode requests use the product query because all modes can be
exercised without creating state. The same canonical
`x-mcrh-simulation-mode` header is present on every internal request, so change
its value to repeat a mode against a command or event endpoint. For commands,
the duplicate examples deliberately reuse the exact same `Idempotency-Key`.

Problem responses must remain sanitized: they may include only the frozen
Problem Details fields and must never contain stack traces, Dataverse GUIDs,
environment URLs, tenant/subscription identifiers, or reporter data.
