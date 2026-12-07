namespace Mcrh.Functions.Contracts;

public enum IntegrationOperation
{
  EnrichProductBatch,
  CreateQualityInvestigation,
  CreateReplacementOrder,
  Reconcile,
}

public enum IntegrationState
{
  NotRequired,
  Pending,
  InProgress,
  Complete,
  Failed,
}

/// <summary>Queue message for one claimed attempt of an integration request (an outbox row).</summary>
public sealed record IntegrationWorkItem(
    string RequestReference,
    IntegrationOperation Operation,
    string CorrelationId,
    string IdempotencyKey,
    string LegalEntity,
    string ItemNumber,
    string? BatchNumber,
    string? SerialNumber,
    int Attempt);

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

/// <summary>The outcome of one failed attempt, written to the request and as an Integration Failure row.</summary>
public sealed record IntegrationFailure(
    FailureCategory Category,
    bool Retryable,
    int? HttpStatus,
    string SafeMessage,
    DateTimeOffset OccurredAtUtc,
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

/// <param name="Duplicate">True when the idempotency key was seen before; the reference is then the original one.</param>
public sealed record ComplaintCreateResult(string ComplaintReference, bool Duplicate);

/// <summary>Integration view of one complaint, returned by GET /api/complaints/{reference}.</summary>
public sealed record ComplaintIntegrationStatus(
    string ComplaintReference,
    string LegalEntity,
    string ItemNumber,
    string? BatchNumber,
    IntegrationState IntegrationState,
    int Attempts,
    string? LastError,
    DateTimeOffset? NextAttemptAtUtc,
    ProductSnapshot? Product,
    BatchSnapshot? Batch,
    DateTimeOffset? SnapshotRetrievedAtUtc);
