using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Dataverse;

public interface IDataverseClient
{
  Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken);
  Task UpsertProductSnapshotAsync(ProductSnapshot product, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken);
  Task UpsertBatchSnapshotAsync(BatchSnapshot batch, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken);
  Task MarkIntegrationAttemptStartedAsync(string requestIdempotencyKey, int attempt, DateTimeOffset startedAtUtc, CancellationToken cancellationToken);
  Task MarkIntegrationCompleteAsync(string requestIdempotencyKey, int attempt, DateTimeOffset completedAtUtc, CancellationToken cancellationToken);
  Task RecordIntegrationFailureAsync(IntegrationFailure failure, CancellationToken cancellationToken);
  Task<IReadOnlyList<ReconciliationCandidate>> GetReconciliationCandidatesAsync(DateTimeOffset staleBeforeUtc, DateTimeOffset eligibleAtUtc, CancellationToken cancellationToken);
}
