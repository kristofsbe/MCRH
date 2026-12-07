using System.Net;
using System.Diagnostics;
using System.Text.Json;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Mcrh.Functions.Validation;
using Microsoft.Azure.Functions.Worker.Http;

namespace Mcrh.Functions.Functions;

internal static class HttpFunctionSupport
{
  private const int MaximumBodyCharacters = 32_768;

  public static bool TryReadHeaders(HttpRequestData request, bool needsIdempotency, out string correlationId, out string idempotencyKey, out ApiResult? error)
  {
    var rawCorrelation = Header(request, "x-correlation-id");
    correlationId = string.IsNullOrWhiteSpace(rawCorrelation) || rawCorrelation.Length > 100 ? $"corr-{ActivityTraceId.CreateRandom()}" : rawCorrelation;
    idempotencyKey = Header(request, "Idempotency-Key") ?? string.Empty;
    var errors = new List<string>();
    var correlationError = RequestValidator.ValidateOpaqueHeader(rawCorrelation, "x-correlation-id");
    if (correlationError is not null) errors.Add(correlationError);
    if (needsIdempotency)
    {
      var idempotencyError = RequestValidator.ValidateOpaqueHeader(idempotencyKey, "Idempotency-Key");
      if (idempotencyError is not null) errors.Add(idempotencyError);
    }

    error = errors.Count == 0
        ? null
        : ApiResult.Problem(400, FailureCategory.Validation, correlationId, "Required request headers are invalid.", string.Join(" ", errors));
    return error is null;
  }

  public static SimulationMode ReadSimulationMode(HttpRequestData request, SimulationEngine simulation) =>
      simulation.ParseAndValidate(Header(request, "x-mcrh-simulation-mode"));

  public static async Task<(T? Value, ApiResult? Error)> ReadJsonAsync<T>(HttpRequestData request, string correlationId, CancellationToken cancellationToken)
  {
    if (request.Headers.TryGetValues("Content-Type", out var values) && !values.Any(x => x.StartsWith("application/json", StringComparison.OrdinalIgnoreCase)))
      return (default, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "Content-Type must be application/json."));

    if (request.Headers.TryGetValues("Content-Length", out var lengths) && long.TryParse(lengths.FirstOrDefault(), out var declared) && declared > MaximumBodyCharacters * 4L)
      return (default, ApiResult.Problem(413, FailureCategory.Validation, correlationId, "The JSON request body is too large."));

    try
    {
      // Read at most one character more than allowed, so an oversized body is never buffered whole.
      using var reader = new StreamReader(request.Body, leaveOpen: true);
      var buffer = new char[MaximumBodyCharacters + 1];
      var length = 0;
      int read;
      while (length < buffer.Length && (read = await reader.ReadAsync(buffer.AsMemory(length), cancellationToken)) > 0)
        length += read;
      if (length == 0 || length > MaximumBodyCharacters)
        return (default, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "The JSON request body is missing or too large."));
      var value = JsonSerializer.Deserialize<T>(buffer.AsSpan(0, length), McrhJson.Options);
      return value is null
          ? (default, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "The JSON request body is invalid."))
          : (value, null);
    }
    catch (JsonException)
    {
      return (default, ApiResult.Problem(400, FailureCategory.Validation, correlationId, "The JSON request body is invalid or contains unsupported fields."));
    }
  }

  public static async Task<HttpResponseData> CreateResponseAsync(HttpRequestData request, ApiResult result, CancellationToken cancellationToken)
  {
    var response = request.CreateResponse((HttpStatusCode)result.StatusCode);
    response.Headers.Add("Content-Type", result.ContentType);
    response.Headers.Add("x-correlation-id", result.CorrelationId);
    if (result.RetryAfterSeconds is { } retryAfter) response.Headers.Add("Retry-After", retryAfter.ToString(System.Globalization.CultureInfo.InvariantCulture));
    foreach (var (name, value) in result.Headers ?? new Dictionary<string, string>()) response.Headers.Add(name, value);
    await response.WriteStringAsync(JsonSerializer.Serialize(result.Body, McrhJson.Options), cancellationToken);
    return response;
  }

  public static string? Header(HttpRequestData request, string name) =>
      request.Headers.TryGetValues(name, out var values) ? values.FirstOrDefault() : null;
}
