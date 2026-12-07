using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class IntegrationProcessorTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 13, 22, 30, 0, TimeSpan.Zero);

  [Fact]
  public async Task Enrichment_upserts_product_and_batch_before_marking_complete()
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(WorkItem(), CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Completed, outcome);
    Assert.Single(dataverse.Products);
    Assert.Single(dataverse.Batches);
    var completion = Assert.Single(dataverse.Completions);
    Assert.Equal("worker-key-001", completion.RequestIdempotencyKey);
    Assert.Equal(1, completion.Attempt);
    Assert.Equal(Now, completion.CompletedAtUtc);
    var start = Assert.Single(dataverse.Starts);
    Assert.Equal(("worker-key-001", 1, Now), start);
    Assert.Equal(["InProgress", "Complete"], dataverse.LifecycleTransitions);
    Assert.Empty(dataverse.Failures);
  }

  [Fact]
  public async Task Enrichment_without_batch_upserts_only_product()
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(WorkItem() with { BatchNumber = null }, CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Completed, outcome);
    Assert.Single(dataverse.Products);
    Assert.Empty(dataverse.Batches);
    Assert.Single(dataverse.Completions);
  }

  [Fact]
  public async Task Duplicate_work_is_completed_without_reapplying_snapshots()
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(
        WorkItem() with { SimulationMode = SimulationMode.Duplicate },
        CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.Duplicate, outcome);
    Assert.Empty(dataverse.Products);
    Assert.Empty(dataverse.Batches);
    Assert.Single(dataverse.Completions);
    Assert.Empty(dataverse.Failures);
  }

  [Theory]
  [InlineData(SimulationMode.NotFound, FailureCategory.NotFound, false, 404)]
  [InlineData(SimulationMode.PermanentFailure, FailureCategory.PermanentContract, false, 500)]
  public async Task Permanent_simulation_failure_is_recorded_and_not_rethrown(
      SimulationMode mode,
      FailureCategory category,
      bool retryable,
      int status)
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(WorkItem() with { SimulationMode = mode }, CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.PermanentFailure, outcome);
    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal(category, failure.Category);
    Assert.Equal(retryable, failure.Retryable);
    Assert.Equal(status, failure.HttpStatus);
    Assert.Equal("correlation-worker-001", failure.CorrelationId);
    Assert.Equal("REQ-001", failure.RequestReference);
    Assert.Equal("worker-key-001", failure.RequestIdempotencyKey);
    Assert.Equal(1, failure.Attempt);
    Assert.Null(failure.NextAttemptAtUtc);
    Assert.Single(dataverse.Starts);
    Assert.Equal(["InProgress", "Failed"], dataverse.LifecycleTransitions);
    Assert.Empty(dataverse.Completions);
  }

  [Theory]
  [InlineData(SimulationMode.Throttled, FailureCategory.Throttling, 429)]
  [InlineData(SimulationMode.TransientFailure, FailureCategory.TransientPlatform, 500)]
  public async Task Retryable_simulation_failure_is_recorded_then_rethrown_for_queue_retry(
      SimulationMode mode,
      FailureCategory category,
      int status)
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var exception = await Assert.ThrowsAsync<RetryableIntegrationException>(
        () => processor.ProcessAsync(WorkItem() with { SimulationMode = mode }, CancellationToken.None));

    Assert.IsType<SimulationException>(exception.InnerException);
    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal(category, failure.Category);
    Assert.True(failure.Retryable);
    Assert.Equal(status, failure.HttpStatus);
    Assert.Equal(1, failure.Attempt);
    Assert.Equal(Now.AddSeconds(30), failure.NextAttemptAtUtc);
    Assert.Single(dataverse.Starts);
    Assert.Equal(["InProgress", "Pending"], dataverse.LifecycleTransitions);
    Assert.Empty(dataverse.Completions);
  }

  [Fact]
  public async Task Missing_synthetic_product_is_a_non_retryable_not_found()
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(
        WorkItem() with { LegalEntity = "NL01", ItemNumber = "UNKNOWN" },
        CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.PermanentFailure, outcome);
    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal(FailureCategory.NotFound, failure.Category);
    Assert.False(failure.Retryable);
    Assert.Equal(404, failure.HttpStatus);
  }

  [Fact]
  public async Task Transport_failure_is_recorded_as_retryable_transient_platform()
  {
    var dataverse = new RecordingDataverseClient
    {
      ProductUpsertException = new HttpRequestException("Synthetic transport failure"),
    };
    var processor = CreateProcessor(dataverse);

    await Assert.ThrowsAsync<RetryableIntegrationException>(
        () => processor.ProcessAsync(WorkItem(), CancellationToken.None));

    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal(FailureCategory.TransientPlatform, failure.Category);
    Assert.True(failure.Retryable);
    Assert.Null(failure.HttpStatus);
    Assert.Equal("An external platform request failed.", failure.SafeMessage);
  }

  [Fact]
  public async Task Cancellation_propagates_without_recording_a_failure()
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);
    using var cancellation = new CancellationTokenSource();
    cancellation.Cancel();

    await Assert.ThrowsAnyAsync<OperationCanceledException>(() =>
        processor.ProcessAsync(
            WorkItem() with { SimulationMode = SimulationMode.Delayed },
            cancellation.Token));

    Assert.Empty(dataverse.Failures);
    Assert.Empty(dataverse.Completions);
  }

  [Theory]
  [InlineData(IntegrationOperation.CreateQualityInvestigation)]
  [InlineData(IntegrationOperation.CreateReplacementOrder)]
  [InlineData(IntegrationOperation.Reconcile)]
  public async Task Unsupported_or_unprojected_operations_fail_permanent_contract_instead_of_completing(IntegrationOperation operation)
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(WorkItem() with { Operation = operation }, CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.PermanentFailure, outcome);
    Assert.Empty(dataverse.Products);
    Assert.Empty(dataverse.Batches);
    Assert.Empty(dataverse.Completions);
    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal(FailureCategory.PermanentContract, failure.Category);
    Assert.False(failure.Retryable);
    Assert.Single(dataverse.Starts);
  }

  [Theory]
  [InlineData(IntegrationOperation.CreateQualityInvestigation)]
  [InlineData(IntegrationOperation.CreateReplacementOrder)]
  public async Task Duplicate_mode_cannot_bypass_queued_command_payload_validation(IntegrationOperation operation)
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    var outcome = await processor.ProcessAsync(
        WorkItem() with { Operation = operation, SimulationMode = SimulationMode.Duplicate },
        CancellationToken.None);

    Assert.Equal(IntegrationProcessingOutcome.PermanentFailure, outcome);
    Assert.Empty(dataverse.Completions);
    Assert.Equal(FailureCategory.PermanentContract, Assert.Single(dataverse.Failures).Category);
    Assert.Equal(["InProgress", "Failed"], dataverse.LifecycleTransitions);
  }

  [Fact]
  public async Task Second_attempt_is_persisted_from_start_through_retryable_failure()
  {
    var dataverse = new RecordingDataverseClient();
    var processor = CreateProcessor(dataverse);

    await Assert.ThrowsAsync<RetryableIntegrationException>(() =>
        processor.ProcessAsync(WorkItem() with { Attempt = 2, SimulationMode = SimulationMode.Throttled }, CancellationToken.None));

    Assert.Equal(2, Assert.Single(dataverse.Starts).Attempt);
    var failure = Assert.Single(dataverse.Failures);
    Assert.Equal(2, failure.Attempt);
    Assert.Equal(Now.AddSeconds(60), failure.NextAttemptAtUtc);
  }

  internal static IntegrationWorkItem WorkItem() => new(
      RequestReference: "REQ-001",
      Operation: IntegrationOperation.EnrichProductBatch,
      CorrelationId: "correlation-worker-001",
      IdempotencyKey: "worker-key-001",
      LegalEntity: "BE01",
      ItemNumber: "PUMP-MX400",
      BatchNumber: "BATCH-260421",
      SerialNumber: "SERIAL-MX400-001",
      Attempt: 1);

  internal static IntegrationProcessor CreateProcessor(RecordingDataverseClient dataverse) => new(
      dataverse,
      new StubSimulatorDataRepository(),
      new SimulationEngine(new McrhOptions { AllowSimulationModes = true, SimulationDelayMilliseconds = 5_000 }),
      new FakeClock(Now),
      new McrhTelemetry(),
      NullLogger<IntegrationProcessor>.Instance);
}
