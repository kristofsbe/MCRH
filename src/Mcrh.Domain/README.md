# Mcrh.Domain

Complaint rules with no dependency on Dataverse or I/O, shared by the plug-ins and the Azure
Functions. Targets `netstandard2.0` and `net462` (the plug-in sandbox).

- **Risk** (`ComplaintRules`): perceived severity Minor/Moderate/Major/Severe maps to
  Low/Medium/High/Critical; a customer-impact statement raises it one level, capped at Critical.
- **Response due date**: 5 days, 3 days, 24 hours or 4 hours from the evaluation time, by risk.
  Changing severity or customer impact restarts the target; other changes keep it.
- **Lifecycle** (`LifecyclePolicy`): allowed transitions between Draft, Reported, Triage,
  Investigation, CorrectiveAction, CustomerResolution, ClosureReview, Closed and Cancelled.
  ClosureReview → Closed also requires no closure blockers.
- **Closure** (`ClosureEvaluator`): blockers and warnings, listed in
  [docs/architecture.md](../../docs/architecture.md#closing-a-complaint). Readiness is Blocked,
  Warning or Ready.
- **Identifiers**: complaint references `QC-yyyyMMdd-XXXXXXXX`, correlation IDs, and the
  integration request idempotency key (SHA-256 of complaint ID, legal entity, item, batch, serial).

Every time-dependent rule takes the time as a parameter; nothing reads the system clock.
Choice values in `Choices.cs` match the option sets in `solution/MCRHCore`.

Tests: `tests/Mcrh.Domain.Tests` (`dotnet test Mcrh.sln`).
