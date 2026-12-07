# Bruno collection

A [Bruno](https://www.usebruno.com/) collection for every operation in
[../openapi.json](../openapi.json), plus one request per simulator mode.

1. Open this folder as a collection in Bruno and select the `Local` environment.
2. Start the stack: `docker compose up --build --wait` from the repository root.
3. Run the requests. `functionKey` is the local-only placeholder key that docker compose
   configures; public intake does not send it.

| Folder | Operations |
|---|---|
| `00-intake` | `submitComplaint` (anonymous), `getComplaintStatus` |
| `01-queries` | `getFnoProduct`, `getFnoBatch`, `getFnoSerialTraceability` |
| `02-commands` | `createFnoQualityInvestigation`, `createFnoReplacementOrder`, each with a duplicate |
| `03-events` | `simulateFnoEvent`, with a duplicate |
| `04-simulation-modes` | each `x-mcrh-simulation-mode` value against the product query |

All bodies, references and keys are synthetic.
