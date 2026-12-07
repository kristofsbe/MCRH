using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Tests;

internal sealed class FakeClock(DateTimeOffset utcNow) : IClock
{
  public DateTimeOffset UtcNow { get; set; } = utcNow;
}

internal sealed class StubSimulatorDataRepository : ISimulatorDataRepository
{
  internal ProductSnapshot? Product { get; set; } = new(
      "BE01",
      "PUMP-MX400",
      "MX400 Process Pump",
      "Industrial Pumps",
      "Active",
      new DateTimeOffset(2026, 7, 1, 8, 0, 0, TimeSpan.Zero));

  internal BatchSnapshot? Batch { get; set; } = new(
      "BE01",
      "PUMP-MX400",
      "BATCH-260421",
      "PROD-260421",
      new DateOnly(2026, 4, 21),
      "InvestigationRequired",
      "SO-260500",
      "SYNTH-CUST-001");

  internal TraceabilityFixture? Traceability { get; set; } = new(
      "BE01",
      "SERIAL-MX400-001",
      [
          new TraceabilityNode("serial", "Serial", "SERIAL-MX400-001"),
            new TraceabilityNode("batch", "Batch", "BATCH-260421"),
      ],
      [new TraceabilityEdge("serial", "batch", "belongs-to")]);

  public ProductSnapshot? GetProduct(string legalEntity, string itemNumber) =>
      Product is { } value && value.LegalEntity == legalEntity && value.ItemNumber == itemNumber ? value : null;

  public BatchSnapshot? GetBatch(string legalEntity, string itemNumber, string batchNumber) =>
      Batch is { } value && value.LegalEntity == legalEntity && value.ItemNumber == itemNumber && value.BatchNumber == batchNumber ? value : null;

  public TraceabilityFixture? GetTraceability(string legalEntity, string serialNumber) =>
      Traceability is { } value && value.LegalEntity == legalEntity && value.SerialNumber == serialNumber ? value : null;
}

internal sealed class RecordingDataverseClient : IDataverseClient
{
  internal ComplaintCreateResult ComplaintResult { get; set; } = new("QC-DEMO-001", false);
  internal Exception? CreateComplaintException { get; set; }
  internal Exception? ProductUpsertException { get; set; }
  internal ComplaintCreateModel? CreatedComplaint { get; private set; }
  internal List<ProductSnapshot> Products { get; } = [];
  internal List<BatchSnapshot> Batches { get; } = [];
  internal List<(string RequestIdempotencyKey, int Attempt, DateTimeOffset StartedAtUtc)> Starts { get; } = [];
  internal List<(string RequestIdempotencyKey, int Attempt, DateTimeOffset CompletedAtUtc)> Completions { get; } = [];
  internal List<IntegrationFailure> Failures { get; } = [];
  internal List<string> LifecycleTransitions { get; } = [];
  internal IReadOnlyList<ReconciliationCandidate> Candidates { get; set; } = [];
  internal DateTimeOffset? RequestedStaleBeforeUtc { get; private set; }
  internal DateTimeOffset? RequestedEligibleAtUtc { get; private set; }

  public Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken)
  {
    CreatedComplaint = complaint;
    if (CreateComplaintException is not null) return Task.FromException<ComplaintCreateResult>(CreateComplaintException);
    return Task.FromResult(ComplaintResult);
  }

  public Task UpsertProductSnapshotAsync(ProductSnapshot product, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken)
  {
    if (ProductUpsertException is not null) return Task.FromException(ProductUpsertException);
    Products.Add(product);
    return Task.CompletedTask;
  }

  public Task UpsertBatchSnapshotAsync(BatchSnapshot batch, DateTimeOffset retrievedAtUtc, CancellationToken cancellationToken)
  {
    Batches.Add(batch);
    return Task.CompletedTask;
  }

  public Task MarkIntegrationAttemptStartedAsync(string requestIdempotencyKey, int attempt, DateTimeOffset startedAtUtc, CancellationToken cancellationToken)
  {
    Starts.Add((requestIdempotencyKey, attempt, startedAtUtc));
    LifecycleTransitions.Add("InProgress");
    return Task.CompletedTask;
  }

  public Task MarkIntegrationCompleteAsync(string requestIdempotencyKey, int attempt, DateTimeOffset completedAtUtc, CancellationToken cancellationToken)
  {
    Completions.Add((requestIdempotencyKey, attempt, completedAtUtc));
    LifecycleTransitions.Add("Complete");
    return Task.CompletedTask;
  }

  public Task RecordIntegrationFailureAsync(IntegrationFailure failure, CancellationToken cancellationToken)
  {
    Failures.Add(failure);
    LifecycleTransitions.Add(failure.Retryable ? "Pending" : "Failed");
    return Task.CompletedTask;
  }

  public Task<IReadOnlyList<ReconciliationCandidate>> GetReconciliationCandidatesAsync(DateTimeOffset staleBeforeUtc, DateTimeOffset eligibleAtUtc, CancellationToken cancellationToken)
  {
    RequestedStaleBeforeUtc = staleBeforeUtc;
    RequestedEligibleAtUtc = eligibleAtUtc;
    return Task.FromResult(Candidates);
  }
}
