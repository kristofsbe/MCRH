using Mcrh.Functions.Configuration;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Services;

public enum IntegrationProcessingOutcome { Completed, RetryScheduled, Failed, Superseded }

/// <summary>
/// Processes one claimed attempt of an integration request: fetch the product (and batch) from
/// F&amp;O, write the snapshots back to the complaint, and complete the request. Failures are
/// recorded on the request: retryable ones go back to Pending with a backoff (honouring
/// Retry-After), permanent ones, unexpected errors and exhausted retries end in Failed. Retrying
/// is the dispatcher's job, so this method only throws if Dataverse itself cannot be updated.
/// </summary>
public sealed class IntegrationProcessor
{
  private readonly IDataverseClient dataverse;
  private readonly IFnoClient fno;
  private readonly McrhOptions options;
  private readonly IClock clock;
  private readonly ILogger<IntegrationProcessor> logger;

  public IntegrationProcessor(IDataverseClient dataverse, IFnoClient fno, McrhOptions options, IClock clock, ILogger<IntegrationProcessor> logger)
  {
    this.dataverse = dataverse;
    this.fno = fno;
    this.options = options;
    this.clock = clock;
    this.logger = logger;
  }

  public async Task<IntegrationProcessingOutcome> ProcessAsync(IntegrationWorkItem item, CancellationToken cancellationToken)
  {
    using var scope = logger.BeginScope(new Dictionary<string, object> { ["CorrelationId"] = item.CorrelationId, ["Attempt"] = item.Attempt });
    PlatformException failure;
    try
    {
      if (item.Operation is not IntegrationOperation.EnrichProductBatch)
        throw new PlatformException(FailureCategory.PermanentContract, false, 400, $"Operation {item.Operation} is not processed by this worker.");

      var product = await fno.GetProductAsync(item.LegalEntity, item.ItemNumber, item.CorrelationId, cancellationToken);
      var batch = string.IsNullOrWhiteSpace(item.BatchNumber)
          ? null
          : await fno.GetBatchAsync(item.LegalEntity, item.ItemNumber, item.BatchNumber, item.CorrelationId, cancellationToken);

      if (!await dataverse.CompleteEnrichmentAsync(item, product, batch, clock.UtcNow, cancellationToken))
        return Superseded(item);

      logger.LogInformation("Integration request {RequestReference} completed.", item.RequestReference);
      return IntegrationProcessingOutcome.Completed;
    }
    catch (PlatformException exception)
    {
      failure = exception;
    }
    catch (Exception exception) when (exception is not OperationCanceledException)
    {
      // A bug or an unexpected response: fail the request visibly rather than retry it forever.
      logger.LogError(exception, "Unexpected error while processing integration request {RequestReference}.", item.RequestReference);
      failure = new PlatformException(FailureCategory.Unknown, false, 500, "An unexpected error occurred while processing the request.");
    }

    return await RecordFailureAsync(item, failure, cancellationToken);
  }

  private async Task<IntegrationProcessingOutcome> RecordFailureAsync(IntegrationWorkItem item, PlatformException exception, CancellationToken cancellationToken)
  {
    var exhausted = exception.Retryable && item.Attempt >= options.MaxIntegrationAttempts;
    var retry = exception.Retryable && !exhausted;
    var now = clock.UtcNow;
    var message = exhausted ? $"{exception.SafeMessage} Gave up after {item.Attempt} attempts." : exception.SafeMessage;

    var recorded = await dataverse.RecordIntegrationFailureAsync(item, new IntegrationFailure(
        exception.Category, retry, exception.StatusCode, message, now,
        retry ? now + RetryDelay(item.Attempt, exception.RetryAfterSeconds) : null), cancellationToken);
    if (!recorded) return Superseded(item);

    logger.LogWarning("Integration request {RequestReference} failed: {Category} (HTTP {Status}). Will retry: {WillRetry}.",
        item.RequestReference, exception.Category, exception.StatusCode, retry);
    return retry ? IntegrationProcessingOutcome.RetryScheduled : IntegrationProcessingOutcome.Failed;
  }

  private IntegrationProcessingOutcome Superseded(IntegrationWorkItem item)
  {
    logger.LogInformation("Ignoring the result of attempt {Attempt} of {RequestReference}: a newer attempt owns the request.", item.Attempt, item.RequestReference);
    return IntegrationProcessingOutcome.Superseded;
  }

  /// <summary>Exponential backoff (base, 2×base, 4×base…) capped at 15 minutes, never shorter than Retry-After.</summary>
  internal TimeSpan RetryDelay(int attempt, int? retryAfterSeconds)
  {
    var exponential = options.RetryBaseSeconds * Math.Pow(2, Math.Clamp(attempt - 1, 0, 10));
    var seconds = Math.Min(exponential, 900);
    return TimeSpan.FromSeconds(Math.Max(seconds, retryAfterSeconds ?? 0));
  }
}
