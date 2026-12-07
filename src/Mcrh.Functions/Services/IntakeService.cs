using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Simulation;
using Mcrh.Functions.Validation;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Services;

public sealed class IntakeService
{
  private readonly IDataverseClient dataverse;
  private readonly IClock clock;
  private readonly ILogger<IntakeService> logger;

  public IntakeService(IDataverseClient dataverse, IClock clock, ILogger<IntakeService> logger)
  {
    this.dataverse = dataverse;
    this.clock = clock;
    this.logger = logger;
  }

  public async Task<ApiResult> SubmitAsync(PublicComplaintRequest request, string correlationId, string idempotencyKey, CancellationToken cancellationToken)
  {
    var errors = RequestValidator.Validate(request);
    if (errors.Count > 0)
      return ApiResult.Problem(400, FailureCategory.Validation, correlationId, "The complaint request is invalid.", string.Join(" ", errors));

    var acceptedAt = clock.UtcNow;
    var reference = ComplaintReferenceFor(acceptedAt, idempotencyKey);
    var model = new ComplaintCreateModel(
        reference,
        request.ReporterName!.Trim(),
        request.ReporterEmail!.Trim(),
        request.Company?.Trim(),
        request.LegalEntity!,
        request.ItemNumber!.Trim(),
        request.SerialNumber?.Trim(),
        request.BatchNumber?.Trim(),
        request.Description!.Trim(),
        request.PerceivedSeverity!.Value,
        request.CustomerImpact?.Trim(),
        true,
        request.SourcePage!.Trim(),
        correlationId,
        idempotencyKey);

    try
    {
      var result = await dataverse.CreateComplaintAsync(model, cancellationToken);
      var accepted = ApiResult.Success(202, new PublicComplaintAccepted(result.ComplaintReference, correlationId, acceptedAt), correlationId);
      if (result.Duplicate)
      {
        // A retry of a submission whose response was lost: answer with the original reference.
        logger.LogInformation("Public intake replayed for an earlier submission. CorrelationId={CorrelationId} ComplaintReference={ComplaintReference}", correlationId, result.ComplaintReference);
        return accepted with { Headers = new Dictionary<string, string> { ["x-mcrh-idempotent-replay"] = "true" } };
      }
      logger.LogInformation("Public intake accepted. CorrelationId={CorrelationId} ComplaintReference={ComplaintReference}", correlationId, result.ComplaintReference);
      return accepted;
    }
    catch (PlatformException exception)
    {
      logger.LogWarning("Public intake Dataverse operation failed safely. CorrelationId={CorrelationId} Category={Category} Retryable={Retryable}", correlationId, exception.Category, exception.Retryable);
      return ApiResult.FromPlatformException(exception, correlationId);
    }
    catch (Exception exception) when (exception is not OperationCanceledException)
    {
      logger.LogError(exception, "Unexpected public intake failure. CorrelationId={CorrelationId}", correlationId);
      return ApiResult.Problem(500, FailureCategory.Unknown, correlationId, "The complaint could not be accepted at this time.");
    }
  }

  /// <summary>QC-yyyyMMdd- plus the first 8 hex characters of SHA-256 of the idempotency key.</summary>
  internal static string ComplaintReferenceFor(DateTimeOffset acceptedAtUtc, string idempotencyKey)
  {
    var hash = System.Security.Cryptography.SHA256.HashData(System.Text.Encoding.UTF8.GetBytes(idempotencyKey));
    return $"QC-{acceptedAtUtc:yyyyMMdd}-{Convert.ToHexString(hash)[..8]}";
  }
}
