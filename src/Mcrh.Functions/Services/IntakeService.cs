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
  private readonly McrhTelemetry telemetry;
  private readonly ILogger<IntakeService> logger;

  public IntakeService(IDataverseClient dataverse, IClock clock, McrhTelemetry telemetry, ILogger<IntakeService> logger)
  {
    this.dataverse = dataverse;
    this.clock = clock;
    this.telemetry = telemetry;
    this.logger = logger;
  }

  public async Task<ApiResult> SubmitAsync(PublicComplaintRequest request, string correlationId, string idempotencyKey, CancellationToken cancellationToken)
  {
    var errors = RequestValidator.Validate(request);
    if (errors.Count > 0)
      return ApiResult.Problem(400, FailureCategory.Validation, correlationId, "The complaint request is invalid.", string.Join(" ", errors));

    var acceptedAt = clock.UtcNow;
    var reference = $"QC-{acceptedAt:yyyyMMdd}-{SimulationEngine.DeterministicReference(string.Empty, idempotencyKey).TrimStart('-')[..8]}";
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
      if (result.Duplicate)
      {
        telemetry.RecordRequest("submitComplaint", "duplicate");
        logger.LogInformation("Public intake duplicate rejected. CorrelationId={CorrelationId}", correlationId);
        return ApiResult.Problem(409, FailureCategory.Duplicate, correlationId, "This complaint submission was already accepted.");
      }

      telemetry.RecordRequest("submitComplaint", "accepted");
      logger.LogInformation("Public intake accepted. CorrelationId={CorrelationId} ComplaintReference={ComplaintReference}", correlationId, result.ComplaintReference);
      return ApiResult.Success(202, new PublicComplaintAccepted(result.ComplaintReference, correlationId, acceptedAt), correlationId);
    }
    catch (SimulationException exception)
    {
      telemetry.RecordFailure("submitComplaint", exception.Category, exception.Retryable);
      logger.LogWarning("Public intake Dataverse operation failed safely. CorrelationId={CorrelationId} Category={Category} Retryable={Retryable}", correlationId, exception.Category, exception.Retryable);
      return ApiResult.FromSimulationException(exception, correlationId);
    }
    catch (Exception exception)
    {
      telemetry.RecordFailure("submitComplaint", FailureCategory.Unknown, true);
      logger.LogError("Unexpected public intake failure. CorrelationId={CorrelationId} ExceptionType={ExceptionType}", correlationId, exception.GetType().Name);
      return ApiResult.Problem(500, FailureCategory.Unknown, correlationId, "The complaint could not be accepted at this time.");
    }
  }
}
