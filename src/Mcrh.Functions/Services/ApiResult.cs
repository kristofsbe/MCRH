using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Services;

public sealed record ApiResult(int StatusCode, object Body, string CorrelationId, string ContentType = "application/json", int? RetryAfterSeconds = null)
{
  public IReadOnlyDictionary<string, string>? Headers { get; init; }

  public static ApiResult Success<T>(int statusCode, T body, string correlationId) where T : notnull =>
      new(statusCode, body, correlationId);

  public static ApiResult Problem(int statusCode, FailureCategory category, string correlationId, string title, string? detail = null, int? retryAfterSeconds = null) =>
      new(statusCode, new ProblemDetails(
          $"urn:mcrh:error:{Code(category).ToLowerInvariant().Replace('_', '-')}",
          title,
          statusCode,
          Code(category),
          correlationId,
          detail,
          retryAfterSeconds), correlationId, "application/problem+json", retryAfterSeconds);

  public static ApiResult FromPlatformException(PlatformException exception, string correlationId) =>
      Problem(exception.StatusCode, exception.Category, correlationId, exception.SafeMessage, retryAfterSeconds: exception.RetryAfterSeconds);

  private static string Code(FailureCategory category) => category switch
  {
    FailureCategory.Validation => "VALIDATION",
    FailureCategory.Authentication => "AUTHENTICATION",
    FailureCategory.Authorization => "AUTHORIZATION",
    FailureCategory.NotFound => "NOT_FOUND",
    FailureCategory.Throttling => "THROTTLED",
    FailureCategory.TransientPlatform => "TRANSIENT_PLATFORM",
    FailureCategory.PermanentContract => "PERMANENT_CONTRACT",
    FailureCategory.Duplicate => "DUPLICATE",
    _ => "UNKNOWN",
  };
}
