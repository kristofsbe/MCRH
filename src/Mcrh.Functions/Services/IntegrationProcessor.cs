using System.Diagnostics;
using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Services;

public enum IntegrationProcessingOutcome { Completed, RetryScheduled, Failed }

/// <summary>
/// Processes one claimed attempt of an integration request: fetch the product (and batch) from
/// F&amp;O, write the snapshots back to the complaint, and complete the request. Failures are
/// recorded on the request: retryable ones go back to Pending with a backoff (honouring
/// Retry-After), permanent ones or exhausted retries end in Failed. Retrying is the dispatcher's
/// job, so this method does not throw for classified failures.
/// </summary>
public sealed class IntegrationProcessor
{
  private readonly IDataverseClient dataverse;
  private readonly IFnoClient fno;
  private readonly McrhOptions options;
  private readonly IClock clock;
  private readonly McrhTelemetry telemetry;
  private readonly ILogger<IntegrationProcessor> logger;

  public IntegrationProcessor(IDataverseClient dataverse, IFnoClient fno, McrhOptions options, IClock clock, McrhTelemetry telemetry, ILogger<IntegrationProcessor> logger)
  {
    this.dataverse = dataverse;
    this.fno = fno;
    this.options = options;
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
      if (item.Operation is not IntegrationOperation.EnrichProductBatch)
        throw new PlatformException(FailureCategory.PermanentContract, false, 400, $"Operation {item.Operation} is not processed by this worker.");

      var product = await fno.GetProductAsync(item.LegalEntity, item.ItemNumber, item.CorrelationId, cancellationToken);
      var batch = string.IsNullOrWhiteSpace(item.BatchNumber)
          ? null
          : await fno.GetBatchAsync(item.LegalEntity, item.ItemNumber, item.BatchNumber, item.CorrelationId, cancellationToken);
      await dataverse.CompleteEnrichmentAsync(item, product, batch, clock.UtcNow, cancellationToken);

      telemetry.RecordRequest(item.Operation.ToString(), "completed");
      logger.LogInformation("Integration request completed. CorrelationId={CorrelationId} Attempt={Attempt}", item.CorrelationId, item.Attempt);
      return IntegrationProcessingOutcome.Completed;
    }
    catch (PlatformException exception)
    {
      return await RecordFailureAsync(item, exception, cancellationToken);
    }
  }

  private async Task<IntegrationProcessingOutcome> RecordFailureAsync(IntegrationWorkItem item, PlatformException exception, CancellationToken cancellationToken)
  {
    var exhausted = exception.Retryable && item.Attempt >= options.MaxIntegrationAttempts;
    var retry = exception.Retryable && !exhausted;
    var now = clock.UtcNow;
    var message = exhausted ? $"{exception.SafeMessage} Gave up after {item.Attempt} attempts." : exception.SafeMessage;

    telemetry.RecordFailure(item.Operation.ToString(), exception.Category, retry);
    logger.LogWarning("Integration attempt failed. CorrelationId={CorrelationId} Category={Category} Status={Status} Attempt={Attempt} WillRetry={WillRetry}",
        item.CorrelationId, exception.Category, exception.StatusCode, item.Attempt, retry);

    await dataverse.RecordIntegrationFailureAsync(new IntegrationFailure(
        item.RequestReference, item.IdempotencyKey, item.CorrelationId, exception.Category, retry, exception.StatusCode,
        message, now, item.Attempt, retry ? now + RetryDelay(item.Attempt, exception.RetryAfterSeconds) : null), cancellationToken);

    return retry ? IntegrationProcessingOutcome.RetryScheduled : IntegrationProcessingOutcome.Failed;
  }

  /// <summary>Exponential backoff (base, 2×base, 4×base…) capped at 15 minutes, never shorter than Retry-After.</summary>
  internal TimeSpan RetryDelay(int attempt, int? retryAfterSeconds)
  {
    var exponential = options.RetryBaseSeconds * Math.Pow(2, Math.Clamp(attempt - 1, 0, 10));
    var seconds = Math.Min(exponential, 900);
    return TimeSpan.FromSeconds(Math.Max(seconds, retryAfterSeconds ?? 0));
  }
}
