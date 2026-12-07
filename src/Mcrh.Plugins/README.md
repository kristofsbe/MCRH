# Mcrh.Plugins

Status: `WORKING-LOCAL` for source/tests and `REFERENCE-UNVALIDATED` for live Dataverse registration. Evidence and the exact Windows registration procedure are under `docs/status/plugins/`.

The `net462` assembly contains six stateless adapters matching frozen contract version `1.0.0`:

- `ValidateComplaintTransition`
- `EnrichComplaintCreate`
- `EnrichComplaintUpdate`
- `InitializeInvestigation`
- `PublishComplaintIntegrationRequest`
- `EvaluateComplaintClosure`

Each adapter checks its message/table/stage/mode, stops recursive depth greater than one, traces only operation/correlation metadata, and uses explicit images and column sets. Synchronous steps call Dataverse only; none call HTTP, queues, email, files, or another external service.
