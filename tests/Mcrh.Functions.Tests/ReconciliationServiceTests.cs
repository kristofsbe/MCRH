using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class ReconciliationServiceTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 13, 23, 0, 0, TimeSpan.Zero);

  [Fact]
  public async Task Reconciliation_queries_the_configured_stale_window_and_processes_candidates()
  {
    var dataverse = new RecordingDataverseClient
    {
      Candidates =
        [
            new ReconciliationCandidate(
                    IntegrationProcessorTests.WorkItem(),
                    Now.AddMinutes(-30)),
            ],
    };
    var service = CreateService(dataverse, reconciliationAgeMinutes: 15);

    var processed = await service.ReconcileAsync(CancellationToken.None);

    Assert.Equal(1, processed);
    Assert.Equal(Now.AddMinutes(-15), dataverse.RequestedStaleBeforeUtc);
    Assert.Equal(Now, dataverse.RequestedEligibleAtUtc);
    Assert.Single(dataverse.Completions);
  }

  [Fact]
  public async Task Reconcile_operation_is_converted_to_enrichment_work()
  {
    var dataverse = new RecordingDataverseClient
    {
      Candidates =
        [
            new ReconciliationCandidate(
                    IntegrationProcessorTests.WorkItem() with { Operation = IntegrationOperation.Reconcile },
                    Now.AddMinutes(-30)),
            ],
    };
    var service = CreateService(dataverse, reconciliationAgeMinutes: 10);

    var processed = await service.ReconcileAsync(CancellationToken.None);

    Assert.Equal(1, processed);
    Assert.Single(dataverse.Products);
    Assert.Single(dataverse.Batches);
    Assert.Single(dataverse.Completions);
  }

  [Fact]
  public async Task Retryable_candidate_remains_pending_and_does_not_increment_processed_count()
  {
    var dataverse = new RecordingDataverseClient
    {
      Candidates =
        [
            new ReconciliationCandidate(
                    IntegrationProcessorTests.WorkItem() with { SimulationMode = SimulationMode.Throttled },
                    Now.AddMinutes(-30)),
            ],
    };
    var service = CreateService(dataverse, reconciliationAgeMinutes: 10);

    var processed = await service.ReconcileAsync(CancellationToken.None);

    Assert.Equal(0, processed);
    var failure = Assert.Single(dataverse.Failures);
    Assert.True(failure.Retryable);
    Assert.Empty(dataverse.Completions);
  }

  [Fact]
  public async Task Empty_reconciliation_is_a_no_op()
  {
    var dataverse = new RecordingDataverseClient();
    var service = CreateService(dataverse, reconciliationAgeMinutes: 10);

    var processed = await service.ReconcileAsync(CancellationToken.None);

    Assert.Equal(0, processed);
    Assert.Empty(dataverse.Completions);
    Assert.Empty(dataverse.Failures);
  }

  private static ReconciliationService CreateService(RecordingDataverseClient dataverse, int reconciliationAgeMinutes)
  {
    var processor = new IntegrationProcessor(
        dataverse,
        new StubSimulatorDataRepository(),
        new SimulationEngine(new McrhOptions { AllowSimulationModes = true }),
        new FakeClock(Now),
        new McrhTelemetry(),
        NullLogger<IntegrationProcessor>.Instance);
    return new ReconciliationService(
        dataverse,
        processor,
        new McrhOptions { ReconciliationAgeMinutes = reconciliationAgeMinutes },
        new FakeClock(Now),
        new McrhTelemetry(),
        NullLogger<ReconciliationService>.Instance);
  }
}
