using Mcrh.Functions.Contracts;
using Mcrh.Functions.Dataverse;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Mcrh.Functions.Validation;
using Microsoft.Azure.Functions.Worker;
using Microsoft.Azure.Functions.Worker.Http;

namespace Mcrh.Functions.Functions;

public sealed class HttpApiFunctions
{
  private readonly IntakeService intake;
  private readonly IDataverseClient dataverse;
  private readonly FnoSimulatorService simulatorService;
  private readonly SimulationEngine simulation;

  public HttpApiFunctions(IntakeService intake, IDataverseClient dataverse, FnoSimulatorService simulatorService, SimulationEngine simulation)
  {
    this.intake = intake;
    this.dataverse = dataverse;
    this.simulatorService = simulatorService;
    this.simulation = simulation;
  }

  [Function("submitComplaint")]
  public async Task<HttpResponseData> SubmitComplaintAsync(
      [HttpTrigger(AuthorizationLevel.Anonymous, "post", Route = "intake/complaints")] HttpRequestData request,
      CancellationToken cancellationToken)
  {
    if (!HttpFunctionSupport.TryReadHeaders(request, true, out var correlationId, out var idempotencyKey, out var headerError))
      return await HttpFunctionSupport.CreateResponseAsync(request, headerError!, cancellationToken);
    var (body, bodyError) = await HttpFunctionSupport.ReadJsonAsync<PublicComplaintRequest>(request, correlationId, cancellationToken);
    var result = bodyError ?? await intake.SubmitAsync(body!, correlationId, idempotencyKey, cancellationToken);
    return await HttpFunctionSupport.CreateResponseAsync(request, result, cancellationToken);
  }

  /// <summary>Integration status of one complaint: state, attempts, last error and the F&amp;O snapshots.</summary>
  [Function("getComplaintStatus")]
  public async Task<HttpResponseData> GetComplaintStatusAsync(
      [HttpTrigger(AuthorizationLevel.Function, "get", Route = "complaints/{complaintReference}")] HttpRequestData request,
      string complaintReference,
      CancellationToken cancellationToken)
  {
    if (!HttpFunctionSupport.TryReadHeaders(request, false, out var correlationId, out _, out var headerError))
      return await HttpFunctionSupport.CreateResponseAsync(request, headerError!, cancellationToken);
    ApiResult result;
    try
    {
      var status = await dataverse.GetComplaintStatusAsync(complaintReference, cancellationToken);
      result = status is null
          ? ApiResult.Problem(404, FailureCategory.NotFound, correlationId, "The complaint was not found.")
          : ApiResult.Success(200, status, correlationId);
    }
    catch (PlatformException exception)
    {
      result = ApiResult.FromPlatformException(exception, correlationId);
    }
    return await HttpFunctionSupport.CreateResponseAsync(request, result, cancellationToken);
  }

  [Function("getFnoProduct")]
  public Task<HttpResponseData> GetProductAsync(
      [HttpTrigger(AuthorizationLevel.Function, "get", Route = "fno/{legalEntity}/products/{itemNumber}")] HttpRequestData request,
      string legalEntity,
      string itemNumber,
      CancellationToken cancellationToken) => QueryAsync(request, legalEntity, itemNumber, "itemNumber", (correlationId, mode) => simulatorService.GetProductAsync(legalEntity, itemNumber, correlationId, mode, cancellationToken), cancellationToken);

  [Function("getFnoBatch")]
  public async Task<HttpResponseData> GetBatchAsync(
      [HttpTrigger(AuthorizationLevel.Function, "get", Route = "fno/{legalEntity}/products/{itemNumber}/batches/{batchNumber}")] HttpRequestData request,
      string legalEntity,
      string itemNumber,
      string batchNumber,
      CancellationToken cancellationToken)
  {
    if (!HttpFunctionSupport.TryReadHeaders(request, false, out var correlationId, out _, out var headerError))
      return await HttpFunctionSupport.CreateResponseAsync(request, headerError!, cancellationToken);
    var errors = RequestValidator.ValidateLegalEntityAndKey(legalEntity, itemNumber, "itemNumber").Concat(RequestValidator.ValidateLegalEntityAndKey(legalEntity, batchNumber, "batchNumber").Skip(1)).ToArray();
    if (errors.Length > 0)
      return await HttpFunctionSupport.CreateResponseAsync(request, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "Route parameters are invalid.", string.Join(" ", errors)), cancellationToken);
    var result = await ExecuteWithSimulationAsync(request, correlationId, mode => simulatorService.GetBatchAsync(legalEntity, itemNumber, batchNumber, correlationId, mode, cancellationToken));
    return await HttpFunctionSupport.CreateResponseAsync(request, result, cancellationToken);
  }

  [Function("getFnoSerialTraceability")]
  public Task<HttpResponseData> GetSerialTraceabilityAsync(
      [HttpTrigger(AuthorizationLevel.Function, "get", Route = "fno/{legalEntity}/serials/{serialNumber}/traceability")] HttpRequestData request,
      string legalEntity,
      string serialNumber,
      CancellationToken cancellationToken) => QueryAsync(request, legalEntity, serialNumber, "serialNumber", (correlationId, mode) => simulatorService.GetTraceabilityAsync(legalEntity, serialNumber, correlationId, mode, cancellationToken), cancellationToken);

  [Function("createFnoQualityInvestigation")]
  public Task<HttpResponseData> CreateQualityInvestigationAsync(
      [HttpTrigger(AuthorizationLevel.Function, "post", Route = "fno/{legalEntity}/quality-investigations")] HttpRequestData request,
      string legalEntity,
      CancellationToken cancellationToken) => CommandAsync<QualityInvestigationCommand>(request, legalEntity, (body, correlationId, idempotencyKey, mode) => simulatorService.CreateQualityInvestigationAsync(legalEntity, body, correlationId, idempotencyKey, mode, cancellationToken), cancellationToken);

  [Function("createFnoReplacementOrder")]
  public Task<HttpResponseData> CreateReplacementOrderAsync(
      [HttpTrigger(AuthorizationLevel.Function, "post", Route = "fno/{legalEntity}/replacement-orders")] HttpRequestData request,
      string legalEntity,
      CancellationToken cancellationToken) => CommandAsync<ReplacementOrderCommand>(request, legalEntity, (body, correlationId, idempotencyKey, mode) => simulatorService.CreateReplacementOrderAsync(legalEntity, body, correlationId, idempotencyKey, mode, cancellationToken), cancellationToken);

  [Function("simulateFnoEvent")]
  public async Task<HttpResponseData> SimulateEventAsync(
      [HttpTrigger(AuthorizationLevel.Function, "post", Route = "fno/events/simulate")] HttpRequestData request,
      CancellationToken cancellationToken)
  {
    if (!HttpFunctionSupport.TryReadHeaders(request, true, out var correlationId, out var idempotencyKey, out var headerError))
      return await HttpFunctionSupport.CreateResponseAsync(request, headerError!, cancellationToken);
    var (body, bodyError) = await HttpFunctionSupport.ReadJsonAsync<SimulatedEventRequest>(request, correlationId, cancellationToken);
    if (bodyError is not null) return await HttpFunctionSupport.CreateResponseAsync(request, bodyError, cancellationToken);
    var result = await ExecuteWithSimulationAsync(request, correlationId, mode => simulatorService.SimulateEventAsync(body!, correlationId, idempotencyKey, mode, cancellationToken));
    return await HttpFunctionSupport.CreateResponseAsync(request, result, cancellationToken);
  }

  private async Task<HttpResponseData> QueryAsync(HttpRequestData request, string legalEntity, string key, string keyName, Func<string, SimulationMode, Task<ApiResult>> execute, CancellationToken cancellationToken)
  {
    if (!HttpFunctionSupport.TryReadHeaders(request, false, out var correlationId, out _, out var headerError))
      return await HttpFunctionSupport.CreateResponseAsync(request, headerError!, cancellationToken);
    var errors = RequestValidator.ValidateLegalEntityAndKey(legalEntity, key, keyName);
    if (errors.Count > 0)
      return await HttpFunctionSupport.CreateResponseAsync(request, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "Route parameters are invalid.", string.Join(" ", errors)), cancellationToken);
    var result = await ExecuteWithSimulationAsync(request, correlationId, mode => execute(correlationId, mode));
    return await HttpFunctionSupport.CreateResponseAsync(request, result, cancellationToken);
  }

  private async Task<HttpResponseData> CommandAsync<T>(HttpRequestData request, string legalEntity, Func<T, string, string, SimulationMode, Task<ApiResult>> execute, CancellationToken cancellationToken)
  {
    if (!HttpFunctionSupport.TryReadHeaders(request, true, out var correlationId, out var idempotencyKey, out var headerError))
      return await HttpFunctionSupport.CreateResponseAsync(request, headerError!, cancellationToken);
    var routeErrors = RequestValidator.ValidateLegalEntityAndKey(legalEntity, "x", "route").Take(1).ToArray();
    if (routeErrors.Length > 0)
      return await HttpFunctionSupport.CreateResponseAsync(request, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "Route parameters are invalid.", routeErrors[0]), cancellationToken);
    var (body, bodyError) = await HttpFunctionSupport.ReadJsonAsync<T>(request, correlationId, cancellationToken);
    if (bodyError is not null) return await HttpFunctionSupport.CreateResponseAsync(request, bodyError, cancellationToken);
    var result = await ExecuteWithSimulationAsync(request, correlationId, mode => execute(body!, correlationId, idempotencyKey, mode));
    return await HttpFunctionSupport.CreateResponseAsync(request, result, cancellationToken);
  }

  private async Task<ApiResult> ExecuteWithSimulationAsync(HttpRequestData request, string correlationId, Func<SimulationMode, Task<ApiResult>> execute)
  {
    try { return await execute(HttpFunctionSupport.ReadSimulationMode(request, simulation)); }
    catch (PlatformException exception) { return ApiResult.FromPlatformException(exception, correlationId); }
  }
}
