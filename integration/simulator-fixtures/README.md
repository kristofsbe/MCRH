# Simulator data

These fixtures are deterministic, legal-entity-aware, and wholly synthetic.
They implement the Azure/F&O side of the stable scenario identifiers in
`docs/contracts/seed-scenarios.json`; they do not claim to be exported from or
validated against a live Dynamics 365 F&O environment.

## Files

- `simulator-fixtures.json`: runtime fixture root containing exactly `products`,
  `batches`, and `traceability`; it has 15 legal-entity product records, 20
  batches, and serial graphs keyed by legal entity.
- `named-scenario-map.json`: stable synthetic scenario links projected from the
  coordinator-owned seed-scenario contract.
- `simulation-mode-matrix.json`: deterministic development-only behavior and
  retry classification for the seven frozen simulation values.
- `payloads/*.json`: valid synthetic request bodies for command, event, and
  queue-worker operations.

## Key rules

- Product key: `(legalEntity, itemNumber)`.
- Batch key: `(legalEntity, itemNumber, batchNumber)`.
- Serial traceability key: `(legalEntity, serialNumber)`.
- A lookup must never fall back to a matching key in another legal entity.
- `BE01/PUMP-MX400/BATCH-260421` and
  `NL01/PUMP-MX400/BATCH-260421` intentionally coexist and have different
  production, sales, account, and quality context. This is a regression fixture
  for cross-company leakage.
- Every account, order, serial, event, complaint, and descriptive value is
  synthetic. `example.invalid` addresses are deliberately non-deliverable.

The fixture timestamps are fixed so response and contract tests can be
repeatable. Runtime-generated `retrievedAtUtc`/`acceptedAtUtc` values may use the
request clock where the frozen OpenAPI requires them.
