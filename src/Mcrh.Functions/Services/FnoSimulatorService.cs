using Azure;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Simulation;
using Mcrh.Functions.Validation;
using Microsoft.Extensions.Logging;

namespace Mcrh.Functions.Services;

public sealed class FnoSimulatorService
{
  private readonly ISimulatorDataRepository data;
  private readonly IIdempotencyStore idempotency;
  private readonly SimulationEngine simulation;
  private readonly IClock clock;
  private readonly McrhTelemetry telemetry;
  private readonly ILogger<FnoSimulatorService> logger;
  private readonly System.Collections.Concurrent.ConcurrentDictionary<string, byte> throttledCorrelations = new(StringComparer.Ordinal);

  public FnoSimulatorService(ISimulatorDataRepository data, IIdempotencyStore idempotency, SimulationEngine simulation, IClock clock, McrhTelemetry telemetry, ILogger<FnoSimulatorService> logger)
  {
    this.data = data;
    this.idempotency = idempotency;
    this.simulation = simulation;
    this.clock = clock;
    this.telemetry = telemetry;
    this.logger = logger;
  }

  public Task<ApiResult> GetProductAsync(string legalEntity, string itemNumber, string correlationId, SimulationMode mode, CancellationToken cancellationToken)
  {
    // Fixture-driven throttling: the first lookup of a "throttledOnce" product per correlation ID
    // gets a 429 with Retry-After, so the retry path can be shown without request headers.
    if (mode == SimulationMode.Success && data.IsThrottledOnce(legalEntity, itemNumber) && throttledCorrelations.TryAdd(correlationId, 0))
      mode = SimulationMode.Throttled;
    return ExecuteQueryAsync("getFnoProduct", correlationId, mode, () => data.GetProduct(legalEntity, itemNumber), cancellationToken);
  }

  public Task<ApiResult> GetBatchAsync(string legalEntity, string itemNumber, string batchNumber, string correlationId, SimulationMode mode, CancellationToken cancellationToken) =>
      ExecuteQueryAsync("getFnoBatch", correlationId, mode, () => data.GetBatch(legalEntity, itemNumber, batchNumber), cancellationToken);

  public async Task<ApiResult> GetTraceabilityAsync(string legalEntity, string serialNumber, string correlationId, SimulationMode mode, CancellationToken cancellationToken)
  {
    try
    {
      await ApplyQueryModeAsync(mode, cancellationToken);
      var fixture = data.GetTraceability(legalEntity, serialNumber) ?? throw SimulationEngine.NotFound();
      telemetry.RecordRequest("getFnoSerialTraceability", "success");
      return ApiResult.Success(200, new TraceabilityResponse(fixture.LegalEntity, fixture.SerialNumber, fixture.Nodes, fixture.Edges, clock.UtcNow), correlationId);
    }
    catch (PlatformException exception) { return HandleFailure("getFnoSerialTraceability", correlationId, exception); }
  }

  public Task<ApiResult> CreateQualityInvestigationAsync(string legalEntity, QualityInvestigationCommand request, string correlationId, string idempotencyKey, SimulationMode mode, CancellationToken cancellationToken) =>
      ExecuteCommandAsync("createFnoQualityInvestigation", "QI", legalEntity, idempotencyKey, correlationId, mode, RequestValidator.Validate(request), cancellationToken);

  public Task<ApiResult> CreateReplacementOrderAsync(string legalEntity, ReplacementOrderCommand request, string correlationId, string idempotencyKey, SimulationMode mode, CancellationToken cancellationToken) =>
      ExecuteCommandAsync("createFnoReplacementOrder", "RO", legalEntity, idempotencyKey, correlationId, mode, RequestValidator.Validate(request), cancellationToken);

  public async Task<ApiResult> SimulateEventAsync(SimulatedEventRequest request, string correlationId, string idempotencyKey, SimulationMode mode, CancellationToken cancellationToken)
  {
    var errors = RequestValidator.Validate(request);
    if (errors.Count > 0) return ValidationProblem(correlationId, errors);
    try
    {
      await ApplyCommandModeAsync(mode, cancellationToken);
      const string operation = "simulateFnoEvent";
      if (mode == SimulationMode.Duplicate || !await idempotency.TryAddAsync(operation, idempotencyKey, request.ExternalEventId!, cancellationToken))
        return ApiResult.Problem(409, FailureCategory.Duplicate, correlationId, "This event was already accepted.");

      telemetry.RecordRequest(operation, "accepted");
      logger.LogInformation("Synthetic event accepted. CorrelationId={CorrelationId} ExternalEventId={ExternalEventId} EventType={EventType}", correlationId, request.ExternalEventId, request.EventType);
      return ApiResult.Success(202, new EventAccepted(request.ExternalEventId!, correlationId, clock.UtcNow), correlationId);
    }
    catch (PlatformException exception) { return HandleFailure("simulateFnoEvent", correlationId, exception); }
    catch (RequestFailedException) { return HandleFailure("simulateFnoEvent", correlationId, IdempotencyUnavailable()); }
  }

  private async Task<ApiResult> ExecuteQueryAsync<T>(string operation, string correlationId, SimulationMode mode, Func<T?> lookup, CancellationToken cancellationToken) where T : class
  {
    try
    {
      await ApplyQueryModeAsync(mode, cancellationToken);
      var result = lookup() ?? throw SimulationEngine.NotFound();
      telemetry.RecordRequest(operation, "success");
      return ApiResult.Success(200, result, correlationId);
    }
    catch (PlatformException exception) { return HandleFailure(operation, correlationId, exception); }
    catch (RequestFailedException) { return HandleFailure(operation, correlationId, IdempotencyUnavailable()); }
  }

  private async Task<ApiResult> ExecuteCommandAsync(string operation, string prefix, string legalEntity, string idempotencyKey, string correlationId, SimulationMode mode, IReadOnlyList<string> errors, CancellationToken cancellationToken)
  {
    if (errors.Count > 0) return ValidationProblem(correlationId, errors);
    try
    {
      await ApplyCommandModeAsync(mode, cancellationToken);
      var idempotencyScope = CommandIdempotencyScope(operation, legalEntity);
      var existingReference = await idempotency.GetAsync(idempotencyScope, idempotencyKey, cancellationToken);
      if (existingReference is not null || mode == SimulationMode.Duplicate)
      {
        existingReference ??= SimulationEngine.DeterministicReference(prefix, $"{legalEntity}:{idempotencyKey}");
        telemetry.RecordRequest(operation, "duplicate");
        return ApiResult.Success(200, new CommandAccepted(existingReference, correlationId, "Duplicate", clock.UtcNow), correlationId);
      }

      var reference = SimulationEngine.DeterministicReference(prefix, $"{legalEntity}:{idempotencyKey}");
      if (!await idempotency.TryAddAsync(idempotencyScope, idempotencyKey, reference, cancellationToken))
      {
        var concurrentReference = await idempotency.GetAsync(idempotencyScope, idempotencyKey, cancellationToken);
        telemetry.RecordRequest(operation, "duplicate");
        return ApiResult.Success(200, new CommandAccepted(concurrentReference ?? reference, correlationId, "Duplicate", clock.UtcNow), correlationId);
      }
      telemetry.RecordRequest(operation, "accepted");
      return ApiResult.Success(201, new CommandAccepted(reference, correlationId, "Accepted", clock.UtcNow), correlationId);
    }
    catch (PlatformException exception) { return HandleFailure(operation, correlationId, exception); }
    catch (RequestFailedException) { return HandleFailure(operation, correlationId, IdempotencyUnavailable()); }
  }

  private static string CommandIdempotencyScope(string operation, string legalEntity) => $"{operation}:{legalEntity}";

  private async Task ApplyQueryModeAsync(SimulationMode mode, CancellationToken cancellationToken)
  {
    if (mode == SimulationMode.Duplicate) return;
    await simulation.ApplyBeforeResultAsync(mode, cancellationToken);
  }

  private async Task ApplyCommandModeAsync(SimulationMode mode, CancellationToken cancellationToken)
  {
    if (mode is SimulationMode.Duplicate) return;
    if (mode is SimulationMode.NotFound)
      throw new PlatformException(FailureCategory.NotFound, false, 400, "A referenced synthetic record was not found.");
    await simulation.ApplyBeforeResultAsync(mode, cancellationToken);
  }

  private ApiResult HandleFailure(string operation, string correlationId, PlatformException exception)
  {
    telemetry.RecordFailure(operation, exception.Category, exception.Retryable);
    logger.LogWarning("Simulator operation failed deterministically. Operation={Operation} CorrelationId={CorrelationId} Category={Category} Retryable={Retryable}", operation, correlationId, exception.Category, exception.Retryable);
    return ApiResult.FromPlatformException(exception, correlationId);
  }

  private static ApiResult ValidationProblem(string correlationId, IReadOnlyList<string> errors) =>
      ApiResult.Problem(400, FailureCategory.Validation, correlationId, "The request is invalid.", string.Join(" ", errors));

  private static PlatformException IdempotencyUnavailable() =>
      new(FailureCategory.TransientPlatform, true, 500, "The simulator idempotency store is temporarily unavailable.");
}
