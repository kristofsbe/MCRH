# Mcrh.Plugins

Dataverse plug-ins for the Quality Complaint table, built for .NET Framework 4.6.2 on any OS
(`Microsoft.NETFramework.ReferenceAssemblies`) and packaged as a plug-in package
(`Microsoft.PowerApps.MSBuild.Plugin`). `dotnet build -c Release` produces
`bin/Release/Mcrh.Plugins.1.0.0.nupkg`, which `solution/pack.sh` puts into the solution.

| Class | Step |
|---|---|
| `ValidateComplaintTransition` | Update, PreValidation, sync |
| `EnrichComplaintCreate` | Create, PreOperation, sync |
| `EnrichComplaintUpdate` | Update, PreOperation, sync |
| `InitializeInvestigation` | Create, PostOperation, sync |
| `PublishComplaintIntegrationRequest` | Create and Update, PostOperation, async |
| `EvaluateComplaintClosure` | Custom API `mcrh_EvaluateComplaintClosure` |

The registrations (filtering columns, images) are in the solution; see
[solution/README.md](../../solution/README.md). What each step does is in
[docs/architecture.md](../../docs/architecture.md#plug-in-pipeline).

Conventions:

- Each plug-in checks its message, stage and mode and throws if registered wrongly.
- There is no depth guard. No step can trigger itself or another step: the plug-ins' own writes
  (closure cache, integration state) are not in any step's filtering attributes. A guard would
  also skip the steps when a flow or another plug-in makes the change.
- The caller's service is used where the caller's own access should count (the Custom API reads
  the complaint as the caller). Rows the platform keeps for the user are written as SYSTEM: the
  investigation and its tasks (owned by the complaint's owner), the integration request and the
  complaint's integration state, and the closure cache. Closure facts are read as SYSTEM so the
  result does not depend on which related rows the caller can see.
- Plug-ins read only the columns and images they need, and trace operation and correlation IDs,
  rule messages and, for unexpected errors, the full exception, never reporter data.
- No HTTP or other external calls. Integration happens through the integration request (outbox)
  row that the Azure Functions process.
- Rules live in `Mcrh.Domain`; the plug-ins load facts, call the rules and write results.

Behaviour worth knowing:

- A new complaint cannot start Closed. Only a transition from Closure Review runs the checks
  against existing work. Direct edits to calculated risk are ignored both on save and during
  closure evaluation, including requests that send only the risk column.
- `EnrichComplaintCreate` requires legal entity and item number, so a complaint that could never
  be enriched is refused when it is saved rather than failing later in the async step. The
  complaint reference suffix comes from the record ID when the caller supplies one, otherwise
  from a new GUID.
- `EnrichComplaintUpdate` normalizes the same columns as the create step and restarts the
  response target only when the recalculated risk differs from the stored one. Changing the
  company code or item detaches both snapshots. Changing or clearing just the batch detaches
  its snapshot while keeping the product link.
- `ValidateComplaintTransition` recalculates risk when the closing update also changes severity
  or customer impact, so the closure check sees the risk that will be saved.
- `PublishComplaintIntegrationRequest` skips updates whose identifiers are unchanged (compared
  with the PreImage), sets the complaint to Pending before writing the request, and keys every
  later change by its async operation ID, so changing a batch back to an earlier value still
  produces a new request.
- `EvaluateComplaintClosure` writes the cached readiness and counts only when they change;
  `mcrh_closureevaluatedatutc` is the time the cached result last changed.

Tests: `tests/Mcrh.Domain.Tests/PluginAdapterTests.cs` runs the plug-ins against a fake
organization service.
