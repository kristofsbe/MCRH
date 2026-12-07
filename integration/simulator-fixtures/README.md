# F&O simulator fixtures

`simulator-fixtures.json` is the data behind the F&O simulator endpoints in
`src/Mcrh.Functions` (copied next to the binaries at build time). It is synthetic: nothing was
exported from or checked against a real F&O environment.

- `products`: 15 products in legal entities BE01 and NL01, keyed by `(legalEntity, itemNumber)`.
- `batches`: 20 batches, keyed by `(legalEntity, itemNumber, batchNumber)`.
- `traceability`: serial → batch → production order → sales order → customer graphs, keyed by
  `(legalEntity, serialNumber)`.
- `throttledOnce`: products whose first lookup per correlation ID returns `429` with
  `Retry-After: 2` (BE01 / SENSOR-S200), so the retry path can be demonstrated and tested.

Lookups never fall back to another legal entity. `BE01/PUMP-MX400/BATCH-260421` and
`NL01/PUMP-MX400/BATCH-260421` both exist, with different quality status and orders, to catch
cross-company mistakes.

## Simulation modes

In development (`MCRH_ALLOW_SIMULATION_MODES=true`) the `x-mcrh-simulation-mode` header forces
a result on any `/api/fno/...` endpoint:

| Mode | Query | Command | Event |
|---|---|---|---|
| `success` | 200 | 201 | 202 |
| `not-found` | 404 | 400 | 400 |
| `throttled` | 429, `Retry-After: 2` | 429 | 429 |
| `delayed` | 200 after 750 ms | 201 | 202 |
| `transient-failure` | 500 | 500 | 500 |
| `permanent-failure` | 500 | 500 | 500 |
| `duplicate` | 200 | 200, existing result | 409 |

The Bruno collection in [../bruno](../bruno) has a request for each mode.
