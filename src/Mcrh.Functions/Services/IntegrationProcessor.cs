using System.Diagnostics;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Services;

public enum IntegrationProcessingOutcome { Completed, Duplicate, PermanentFailure }

public sealed class RetryableIntegrationException : Exception
{
  public RetryableIntegrationException(string message, Exception innerException) : base(message, innerException) { }
}

public sealed class IntegrationProcessor
{
  private readonly IDataverseClient dataverse;
  private readonly ISimulatorDataRepository data;
  private readonly SimulationEngine simulation;
  private readonly IClock clock;
  private readonly McrhTelemetry telemetry;
  private readonly ILogger<IntegrationProcessor> logger;

  public IntegrationProcessor(IDataverseClient dataverse, ISimulatorDataRepository data, SimulationEngine simulation, IClock clock, McrhTelemetry telemetry, ILogger<IntegrationProcessor> logger)
  {
    this.dataverse = dataverse;
    this.data = data;
    this.simulation = simulation;
    this.clock = clock;
    this.telemetry = telemetry;
    this.logger = logger;
  }

  public async Task<IntegrationProcessingOutcome> ProcessAsync(IntegrationWorkItem item, CancellationToken cancellationToken)
  {
    using var activity = McrhTelemetry.Activities.StartActivity("integration.process", ActivityKind.Consumer);
    activity?.SetTag("mcrh.operation", item.Operation.ToString());
    activity?.SetTag("mcrh.correlation_id", item.CorrelationId);
    activity?.SetTag("mcrh.attempt", item.Attempt);

    try
    {
      await dataverse.MarkIntegrationAttemptStartedAsync(item.IdempotencyKey, item.Attempt, clock.UtcNow, cancellationToken);
      EnsureProcessableOperation(item.Operation);
      if (item.SimulationMode == SimulationMode.Duplicate)
      {
        await dataverse.MarkIntegrationCompleteAsync(item.IdempotencyKey, item.Attempt, clock.UtcNow, cancellationToken);
        telemetry.RecordRequest(item.Operation.ToString(), "duplicate");
        return IntegrationProcessingOutcome.Duplicate;
      }

      await simulation.ApplyBeforeResultAsync(item.SimulationMode, cancellationToken);
      await EnrichAsync(item, cancellationToken);

      await dataverse.MarkIntegrationCompleteAsync(item.IdempotencyKey, item.Attempt, clock.UtcNow, cancellationToken);
      telemetry.RecordRequest(item.Operation.ToString(), "completed");
      logger.LogInformation("Integration work completed. CorrelationId={CorrelationId} Operation={Operation} Attempt={Attempt}", item.CorrelationId, item.Operation, item.Attempt);
      return IntegrationProcessingOutcome.Completed;
    }
    catch (SimulationException exception)
    {
      await RecordFailureAsync(item, exception.Category, exception.Retryable, exception.StatusCode, exception.SafeMessage, cancellationToken);
      if (exception.Retryable)
        throw new RetryableIntegrationException("Retryable integration work failed; the queue runtime should retry it.", exception);
      return IntegrationProcessingOutcome.PermanentFailure;
    }
    catch (HttpRequestException exception)
    {
      await RecordFailureAsync(item, FailureCategory.TransientPlatform, true, null, "An external platform request failed.", cancellationToken);
      throw new RetryableIntegrationException("Retryable integration transport failure; the queue runtime should retry it.", exception);
    }
    catch (Exception exception) when (exception is not OperationCanceledException)
    {
      await RecordFailureAsync(item, FailureCategory.Unknown, true, null, "An unexpected integration failure occurred.", cancellationToken);
      throw new RetryableIntegrationException("Unexpected integration failure; the queue runtime should retry it.", exception);
    }
  }

  private async Task EnrichAsync(IntegrationWorkItem item, CancellationToken cancellationToken)
  {
    var product = data.GetProduct(item.LegalEntity, item.ItemNumber) ?? throw SimulationEngine.NotFound();
    await dataverse.UpsertProductSnapshotAsync(product, clock.UtcNow, cancellationToken);
    if (!string.IsNullOrWhiteSpace(item.BatchNumber))
    {
      var batch = data.GetBatch(item.LegalEntity, item.ItemNumber, item.BatchNumber) ?? throw SimulationEngine.NotFound();
      await dataverse.UpsertBatchSnapshotAsync(batch, clock.UtcNow, cancellationToken);
    }
  }

  private static void EnsureProcessableOperation(IntegrationOperation operation)
  {
    if (operation is IntegrationOperation.CreateQualityInvestigation or IntegrationOperation.CreateReplacementOrder)
      throw new SimulationException(FailureCategory.PermanentContract, false, 500, "The queued command does not contain the canonical command payload and cannot be completed safely.");
    if (operation is IntegrationOperation.Reconcile)
      throw new SimulationException(FailureCategory.PermanentContract, false, 500, "A reconcile marker must be projected to its original integration operation before processing.");
    if (operation is not IntegrationOperation.EnrichProductBatch)
      throw new SimulationException(FailureCategory.PermanentContract, false, 500, "The integration operation is unsupported.");
  }

  private async Task RecordFailureAsync(IntegrationWorkItem item, FailureCategory category, bool retryable, int? httpStatus, string safeMessage, CancellationToken cancellationToken)
  {
    telemetry.RecordFailure(item.Operation.ToString(), category, retryable);
    logger.LogWarning("Integration work failed. CorrelationId={CorrelationId} Category={Category} Retryable={Retryable} Attempt={Attempt}", item.CorrelationId, category, retryable, item.Attempt);
    var occurredAtUtc = clock.UtcNow;
    DateTimeOffset? nextAttemptAtUtc = retryable ? occurredAtUtc.Add(RetryDelay(item.Attempt)) : null;
    await dataverse.RecordIntegrationFailureAsync(new IntegrationFailure(item.RequestReference, item.IdempotencyKey, item.CorrelationId, category, retryable, httpStatus, safeMessage, occurredAtUtc, item.Attempt, nextAttemptAtUtc), cancellationToken);
  }

  private static TimeSpan RetryDelay(int attempt) => TimeSpan.FromSeconds(Math.Min(Math.Max(attempt, 1) * 30, 300));
}

public sealed class ReconciliationService
{
  private readonly IDataverseClient dataverse;
  private readonly IntegrationProcessor processor;
  private readonly McrhOptions options;
  private readonly IClock clock;
  private readonly McrhTelemetry telemetry;
  private readonly ILogger<ReconciliationService> logger;

  public ReconciliationService(IDataverseClient dataverse, IntegrationProcessor processor, McrhOptions options, IClock clock, McrhTelemetry telemetry, ILogger<ReconciliationService> logger)
  {
    this.dataverse = dataverse;
    this.processor = processor;
    this.options = options;
    this.clock = clock;
    this.telemetry = telemetry;
    this.logger = logger;
  }

  public async Task<int> ReconcileAsync(CancellationToken cancellationToken)
  {
    var now = clock.UtcNow;
    var candidates = await dataverse.GetReconciliationCandidatesAsync(now.AddMinutes(-options.ReconciliationAgeMinutes), now, cancellationToken);
    var processed = 0;
    foreach (var candidate in candidates)
    {
      try
      {
        await processor.ProcessAsync(candidate.WorkItem with { Operation = candidate.WorkItem.Operation == IntegrationOperation.Reconcile ? IntegrationOperation.EnrichProductBatch : candidate.WorkItem.Operation }, cancellationToken);
        processed++;
        telemetry.RecordReconciliation("processed");
      }
      catch (RetryableIntegrationException)
      {
        telemetry.RecordReconciliation("retryable-failure");
        logger.LogWarning("Reconciliation candidate remains pending for retry. CorrelationId={CorrelationId}", candidate.WorkItem.CorrelationId);
      }
    }
    return processed;
  }
}
