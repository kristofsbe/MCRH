namespace Mcrh.Functions.Contracts;

public enum IntegrationOperation
{
  EnrichProductBatch,
  CreateQualityInvestigation,
  CreateReplacementOrder,
  Reconcile,
}

public sealed record IntegrationWorkItem(
    string RequestReference,
    IntegrationOperation Operation,
    string CorrelationId,
    string IdempotencyKey,
    string LegalEntity,
    string ItemNumber,
    string? BatchNumber,
    string? SerialNumber,
    int Attempt,
    SimulationMode SimulationMode = SimulationMode.Success);

public sealed record ReconciliationCandidate(IntegrationWorkItem WorkItem, DateTimeOffset LastAttemptAtUtc);

public enum FailureCategory
{
  Validation,
  Authentication,
  Authorization,
  NotFound,
  Throttling,
  TransientPlatform,
  PermanentContract,
  Duplicate,
  Unknown,
}

public sealed record IntegrationFailure(
    string RequestReference,
    string RequestIdempotencyKey,
    string CorrelationId,
    FailureCategory Category,
    bool Retryable,
    int? HttpStatus,
    string SafeMessage,
    DateTimeOffset OccurredAtUtc,
    int Attempt,
    DateTimeOffset? NextAttemptAtUtc);

public sealed record ComplaintCreateModel(
    string ComplaintReference,
    string ReporterName,
    string ReporterEmail,
    string? Company,
    string LegalEntity,
    string ItemNumber,
    string? SerialNumber,
    string? BatchNumber,
    string Description,
    PerceivedSeverity PerceivedSeverity,
    string? CustomerImpact,
    bool ConsentAccepted,
    string SourcePage,
    string CorrelationId,
    string IdempotencyKey);

public sealed record ComplaintCreateResult(string ComplaintReference, bool Duplicate);
