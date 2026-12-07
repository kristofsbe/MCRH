using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;

namespace Mcrh.Functions.Tests;

public sealed class ApiResultTests
{
  [Theory]
  [InlineData(FailureCategory.Validation, "VALIDATION")]
  [InlineData(FailureCategory.Authentication, "AUTHENTICATION")]
  [InlineData(FailureCategory.Authorization, "AUTHORIZATION")]
  [InlineData(FailureCategory.NotFound, "NOT_FOUND")]
  [InlineData(FailureCategory.Throttling, "THROTTLED")]
  [InlineData(FailureCategory.TransientPlatform, "TRANSIENT_PLATFORM")]
  [InlineData(FailureCategory.PermanentContract, "PERMANENT_CONTRACT")]
  [InlineData(FailureCategory.Duplicate, "DUPLICATE")]
  [InlineData(FailureCategory.Unknown, "UNKNOWN")]
  public void Problem_maps_every_retry_category_to_canonical_code(FailureCategory category, string expectedCode)
  {
    var result = ApiResult.Problem(500, category, "correlation-001", "Safe title");

    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal(expectedCode, problem.Code);
    Assert.Equal($"urn:mcrh:error:{expectedCode.ToLowerInvariant().Replace('_', '-')}", problem.Type);
    Assert.Equal("correlation-001", result.CorrelationId);
    Assert.Equal("correlation-001", problem.CorrelationId);
    Assert.Equal("application/problem+json", result.ContentType);
  }

  [Fact]
  public void Simulation_exception_preserves_safe_retry_metadata()
  {
    var exception = new PlatformException(
        FailureCategory.Throttling,
        retryable: true,
        statusCode: 429,
        safeMessage: "The synthetic service is throttled.",
        retryAfterSeconds: 30);

    var result = ApiResult.FromPlatformException(exception, "correlation-429");

    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal(429, result.StatusCode);
    Assert.Equal("THROTTLED", problem.Code);
    Assert.Equal("The synthetic service is throttled.", problem.Title);
    Assert.Equal(30, problem.RetryAfterSeconds);
    Assert.Equal(30, result.RetryAfterSeconds);
    Assert.Null(problem.Detail);
  }

  [Fact]
  public void Success_keeps_body_and_correlation()
  {
    var body = new EventAccepted("EVT-SYNTH-001", "correlation-202", TestData.RequestedAtUtc);

    var result = ApiResult.Success(202, body, "correlation-202");

    Assert.Equal(202, result.StatusCode);
    Assert.Same(body, result.Body);
    Assert.Equal("correlation-202", result.CorrelationId);
    Assert.Equal("application/json", result.ContentType);
    Assert.Null(result.RetryAfterSeconds);
  }
}
