# Mcrh.Domain

Complaint rules with no dependency on Dataverse or I/O, shared by the plug-ins and the Azure
Functions. Targets `netstandard2.0` and `net462` (the plug-in sandbox).

- **Risk** (`ComplaintRules`): perceived severity Minor/Moderate/Major/Severe maps to
  Low/Medium/High/Critical; a customer-impact statement raises it one level, capped at Critical.
- **Response due date**: 5 days, 3 days, 24 hours or 4 hours from the evaluation time, by risk.
  A change to severity or customer impact that changes the risk restarts the target; other
  changes keep it.
- **Lifecycle** (`LifecyclePolicy`): allowed transitions between Draft, Reported, Triage,
  Investigation, CorrectiveAction, CustomerResolution, ClosureReview, Closed and Cancelled.
  The plug-in that enforces it also refuses ClosureReview → Closed while closure blockers exist.
- **Closure** (`ClosureEvaluator`): blockers and warnings, listed in
  [docs/architecture.md](../../docs/architecture.md#closing-a-complaint). Readiness is Blocked,
  Warning or Ready. Cancelled investigations, tasks and corrective actions never block, but at
  least one investigation must be completed. `ClosureEvaluation.EvaluationVersion` names the rule
  set and goes up when a rule changes.
- **Identifiers**: complaint references `QC-yyyyMMdd-XXXXXXXX` (the suffix comes from a GUID that
  is unique per complaint), correlation IDs, and the integration request idempotency key
  `mcrh-enrich-product-batch-<SHA-256 hex>` over complaint ID, legal entity, item, batch, serial
  and the ID of the change that asked for enrichment (empty for the complaint's creation). It uses
  no characters that need escaping in Dataverse alternate-key URLs.

Every time-dependent rule takes the time as a parameter; nothing reads the system clock.
Choice values in `Choices.cs` match the option sets in `solution/MCRHCore`.

Tests: `tests/Mcrh.Domain.Tests` (`dotnet test Mcrh.sln`).
