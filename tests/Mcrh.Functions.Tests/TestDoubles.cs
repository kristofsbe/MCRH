using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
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

  internal bool ThrottledOnce { get; set; }

  public bool IsThrottledOnce(string legalEntity, string itemNumber) => ThrottledOnce;
}

internal sealed class RecordingDataverseClient : IDataverseClient
{
  internal ComplaintCreateResult ComplaintResult { get; set; } = new("QC-DEMO-001", false);
  internal Exception? CreateComplaintException { get; set; }
  internal Exception? CompleteException { get; set; }
  internal ComplaintCreateModel? CreatedComplaint { get; private set; }
  internal List<(IntegrationWorkItem Item, ProductSnapshot Product, BatchSnapshot? Batch, DateTimeOffset CompletedAtUtc)> Completions { get; } = [];
  internal List<IntegrationFailure> Failures { get; } = [];
  internal IReadOnlyList<IntegrationWorkItem> DueItems { get; set; } = [];
  internal (DateTimeOffset Now, DateTimeOffset StaleBefore, int MaxCount, int MaxAttempts)? ClaimArguments { get; private set; }
  internal bool Superseded { get; set; }
  internal ComplaintIntegrationStatus? Status { get; set; }

  public Task<ComplaintCreateResult> CreateComplaintAsync(ComplaintCreateModel complaint, CancellationToken cancellationToken)
  {
    CreatedComplaint = complaint;
    if (CreateComplaintException is not null) return Task.FromException<ComplaintCreateResult>(CreateComplaintException);
    return Task.FromResult(ComplaintResult);
  }

  public Task<IReadOnlyList<IntegrationWorkItem>> ClaimDueIntegrationRequestsAsync(DateTimeOffset nowUtc, DateTimeOffset staleClaimBeforeUtc, int maxCount, int maxAttempts, CancellationToken cancellationToken)
  {
    ClaimArguments = (nowUtc, staleClaimBeforeUtc, maxCount, maxAttempts);
    return Task.FromResult(DueItems);
  }

  public Task<bool> CompleteEnrichmentAsync(IntegrationWorkItem item, ProductSnapshot product, BatchSnapshot? batch, DateTimeOffset completedAtUtc, CancellationToken cancellationToken)
  {
    if (CompleteException is not null) return Task.FromException<bool>(CompleteException);
    if (Superseded) return Task.FromResult(false);
    Completions.Add((item, product, batch, completedAtUtc));
    return Task.FromResult(true);
  }

  public Task<bool> RecordIntegrationFailureAsync(IntegrationWorkItem item, IntegrationFailure failure, CancellationToken cancellationToken)
  {
    if (Superseded) return Task.FromResult(false);
    Failures.Add(failure);
    return Task.FromResult(true);
  }

  public Task<ComplaintIntegrationStatus?> GetComplaintStatusAsync(string complaintReference, CancellationToken cancellationToken) =>
      Task.FromResult(Status);
}

/// <summary>F&amp;O client that answers from the stub repository unless a failure is queued.</summary>
internal sealed class StubFnoClient : IFnoClient
{
  private readonly StubSimulatorDataRepository data = new();
  internal Queue<PlatformException> ProductFailures { get; } = new();
  internal int ProductCalls { get; private set; }
  internal int BatchCalls { get; private set; }

  public Task<ProductSnapshot> GetProductAsync(string legalEntity, string itemNumber, string correlationId, CancellationToken cancellationToken)
  {
    ProductCalls++;
    if (ProductFailures.TryDequeue(out var failure)) return Task.FromException<ProductSnapshot>(failure);
    return data.GetProduct(legalEntity, itemNumber) is { } product
        ? Task.FromResult(product)
        : Task.FromException<ProductSnapshot>(new PlatformException(FailureCategory.NotFound, false, 404, "Not found."));
  }

  public Task<BatchSnapshot> GetBatchAsync(string legalEntity, string itemNumber, string batchNumber, string correlationId, CancellationToken cancellationToken)
  {
    BatchCalls++;
    return data.GetBatch(legalEntity, itemNumber, batchNumber) is { } batch
        ? Task.FromResult(batch)
        : Task.FromException<BatchSnapshot>(new PlatformException(FailureCategory.NotFound, false, 404, "Not found."));
  }
}
