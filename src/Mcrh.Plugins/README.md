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
- Plug-ins stop at depth > 1 to avoid recursion, read only the columns and images they need, and
  trace operation and correlation IDs only, never reporter data.
- No HTTP or other external calls. Integration happens through the integration request (outbox)
  row that the Azure Functions process.
- Rules live in `Mcrh.Domain`; the plug-ins load facts, call the rules and write results.

Tests: `tests/Mcrh.Domain.Tests/PluginAdapterTests.cs` runs the plug-ins against a fake
organization service.
