using System.Collections.Concurrent;
using Mcrh.Functions.Contracts;

namespace Mcrh.Functions.Dataverse;

public sealed class InMemoryDataverseClient : IDataverseClient
{
  private readonly ConcurrentDictionary<string, ComplaintCreateModel> complaints = new(StringComparer.Ordinal);
  private readonly ConcurrentDictionary<string, ProductSnapshot> products = new(StringComparer.Ordinal);
  private readonly ConcurrentDictionary<string, BatchSnapshot> batches = new(StringComparer.Ordinal);
  private readonly ConcurrentQueue<IntegrationFailure> failures = new();
  private readonly ConcurrentDictionary<string, (int Attempt, string State, DateTimeOffset UpdatedAtUtc)> requests = new(StringComparer.Ordinal);

  public Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken)
  {
    var added = complaints.TryAdd(complaint.IdempotencyKey, complaint);
    var reference = added ? complaint.ComplaintReference : complaints[complaint.IdempotencyKey].ComplaintReference;
    return Task.FromResult(new ComplaintCreateResult(reference, !added));
  }

  public Task UpsertProductSnapshotAsync(ProductSnapshot product, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken)
  {
    products[$"{product.LegalEntity}:{product.ItemNumber}"] = product;
    return Task.CompletedTask;
  }

  public Task UpsertBatchSnapshotAsync(BatchSnapshot batch, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken)
  {
    batches[$"{batch.LegalEntity}:{batch.ItemNumber}:{batch.BatchNumber}"] = batch;
    return Task.CompletedTask;
  }

  public Task MarkIntegrationAttemptStartedAsync(string requestIdempotencyKey, int attempt, DateTimeOffset startedAtUtc, CancellationToken cancellationToken)
  {
    requests[requestIdempotencyKey] = (attempt, "InProgress", startedAtUtc);
    return Task.CompletedTask;
  }

  public Task MarkIntegrationCompleteAsync(string requestIdempotencyKey, int attempt, DateTimeOffset completedAtUtc, CancellationToken cancellationToken)
  {
    requests[requestIdempotencyKey] = (attempt, "Complete", completedAtUtc);
    return Task.CompletedTask;
  }

  public Task RecordIntegrationFailureAsync(IntegrationFailure failure, CancellationToken cancellationToken)
  {
    failures.Enqueue(failure);
    requests[failure.RequestIdempotencyKey] = (failure.Attempt, failure.Retryable ? "Pending" : "Failed", failure.OccurredAtUtc);
    return Task.CompletedTask;
  }

  public Task<IReadOnlyList<ReconciliationCandidate>> GetReconciliationCandidatesAsync(DateTimeOffset staleBeforeUtc, DateTimeOffset eligibleAtUtc, CancellationToken cancellationToken) =>
      Task.FromResult<IReadOnlyList<ReconciliationCandidate>>([]);
}
