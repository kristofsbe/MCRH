namespace Mcrh.Domain;

// Numeric values match the global choices (option sets) in solution/MCRHCore.
public enum RiskLevel
{
  Low = 100000000,
  Medium = 100000001,
  High = 100000002,
  Critical = 100000003,
}

public enum PerceivedSeverity
{
  Minor = 100000000,
  Moderate = 100000001,
  Major = 100000002,
  Severe = 100000003,
}

public enum ComplaintLifecycle
{
  Draft = 100000000,
  Reported = 100000001,
  Triage = 100000002,
  Investigation = 100000003,
  CorrectiveAction = 100000004,
  CustomerResolution = 100000005,
  ClosureReview = 100000006,
  Closed = 100000007,
  Cancelled = 100000008,
}

public enum ClosureReadiness
{
  Unknown = 100000000,
  Blocked = 100000001,
  Warning = 100000002,
  Ready = 100000003,
}

public enum IntegrationState
{
  NotRequired = 100000000,
  Pending = 100000001,
  InProgress = 100000002,
  Complete = 100000003,
  Failed = 100000004,
}

public enum InvestigationStatus
{
  NotStarted = 100000000,
  InProgress = 100000001,
  Completed = 100000002,
  Cancelled = 100000003,
}

public enum InvestigationLevel
{
  Standard = 100000000,
  Enhanced = 100000001,
  Critical = 100000002,
}

public enum TaskType
{
  Containment = 100000000,
  Traceability = 100000001,
  RootCause = 100000002,
  Verification = 100000003,
  CustomerFollowUp = 100000004,
}

public enum TaskStatus
{
  Open = 100000000,
  InProgress = 100000001,
  Completed = 100000002,
  Cancelled = 100000003,
}

public enum ActionCriticality
{
  Standard = 100000000,
  Critical = 100000001,
}

public enum ActionStatus
{
  Proposed = 100000000,
  Approved = 100000001,
  InProgress = 100000002,
  Implemented = 100000003,
  Verified = 100000004,
  Cancelled = 100000005,
}

public enum ApprovalStatus
{
  NotRequired = 100000000,
  Pending = 100000001,
  Approved = 100000002,
  Rejected = 100000003,
  TimedOut = 100000004,
}

public enum IntegrationOperation
{
  EnrichProductBatch = 100000000,
  CreateQualityInvestigation = 100000001,
  CreateReplacementOrder = 100000002,
  Reconcile = 100000003,
}
