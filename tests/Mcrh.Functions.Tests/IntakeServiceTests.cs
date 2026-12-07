using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;
using Mcrh.Functions.Services;
using Mcrh.Functions.Simulation;
using Microsoft.Extensions.Logging.Abstractions;

namespace Mcrh.Functions.Tests;

public sealed class IntakeServiceTests
{
  private static readonly DateTimeOffset Now = new(2026, 7, 13, 21, 30, 0, TimeSpan.Zero);

  [Fact]
  public async Task Valid_intake_is_normalized_persisted_and_returns_only_public_acceptance()
  {
    var dataverse = new RecordingDataverseClient
    {
      ComplaintResult = new ComplaintCreateResult("QC-20260713-ABCDEF12", false),
    };
    var service = CreateService(dataverse);
    var request = TestData.ValidComplaint() with
    {
      ReporterName = "  Synthetic Reporter  ",
      ReporterEmail = "synthetic.reporter@example.test",
      Company = "  Synthetic Manufacturing  ",
      Description = "  A synthetic pump seal failed during the local demonstration.  ",
    };

    var result = await service.SubmitAsync(request, "correlation-intake-001", "intake-key-001", CancellationToken.None);

    Assert.Equal(202, result.StatusCode);
    var accepted = Assert.IsType<PublicComplaintAccepted>(result.Body);
    Assert.Equal("QC-20260713-ABCDEF12", accepted.ComplaintReference);
    Assert.Equal("correlation-intake-001", accepted.CorrelationId);
    Assert.Equal(Now, accepted.AcceptedAtUtc);
    var created = Assert.IsType<ComplaintCreateModel>(dataverse.CreatedComplaint);
    Assert.Equal("Synthetic Reporter", created.ReporterName);
    Assert.Equal("Synthetic Manufacturing", created.Company);
    Assert.Equal("A synthetic pump seal failed during the local demonstration.", created.Description);
    Assert.Equal("correlation-intake-001", created.CorrelationId);
    Assert.Equal("intake-key-001", created.IdempotencyKey);
    Assert.Matches("^QC-20260713-[A-F0-9]{8}$", created.ComplaintReference);
  }

  [Fact]
  public async Task Invalid_intake_returns_validation_problem_without_calling_dataverse()
  {
    var dataverse = new RecordingDataverseClient();
    var service = CreateService(dataverse);

    var result = await service.SubmitAsync(
        TestData.ValidComplaint() with { ConsentAccepted = false, Description = "short" },
        "correlation-validation",
        "intake-key-validation",
        CancellationToken.None);

    Assert.Equal(400, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal("VALIDATION", problem.Code);
    Assert.Equal("correlation-validation", problem.CorrelationId);
    Assert.Contains("description", problem.Detail, StringComparison.Ordinal);
    Assert.Contains("consentAccepted", problem.Detail, StringComparison.Ordinal);
    Assert.Null(dataverse.CreatedComplaint);
  }

  [Fact]
  public async Task Duplicate_intake_returns_409_without_leaking_existing_internal_data()
  {
    var dataverse = new RecordingDataverseClient
    {
      ComplaintResult = new ComplaintCreateResult("QC-EXISTING", true),
    };
    var service = CreateService(dataverse);

    var result = await service.SubmitAsync(
        TestData.ValidComplaint(),
        "correlation-duplicate",
        "same-key",
        CancellationToken.None);

    Assert.Equal(409, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal("DUPLICATE", problem.Code);
    Assert.DoesNotContain("QC-EXISTING", problem.Title, StringComparison.Ordinal);
    Assert.Null(problem.Detail);
  }

  [Theory]
  [InlineData(FailureCategory.Throttling, true, 429, "THROTTLED")]
  [InlineData(FailureCategory.Authentication, false, 401, "AUTHENTICATION")]
  [InlineData(FailureCategory.Authorization, false, 403, "AUTHORIZATION")]
  [InlineData(FailureCategory.TransientPlatform, true, 500, "TRANSIENT_PLATFORM")]
  [InlineData(FailureCategory.PermanentContract, false, 500, "PERMANENT_CONTRACT")]
  public async Task Known_platform_failure_preserves_safe_classification(
      FailureCategory category,
      bool retryable,
      int status,
      string expectedCode)
  {
    var dataverse = new RecordingDataverseClient
    {
      CreateComplaintException = new SimulationException(category, retryable, status, "Safe public message.", 12),
    };
    var service = CreateService(dataverse);

    var result = await service.SubmitAsync(TestData.ValidComplaint(), "correlation-platform", "key", CancellationToken.None);

    Assert.Equal(status, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal(expectedCode, problem.Code);
    Assert.Equal("Safe public message.", problem.Title);
    Assert.Equal(12, problem.RetryAfterSeconds);
  }

  [Fact]
  public async Task Unexpected_exception_is_sanitized()
  {
    var dataverse = new RecordingDataverseClient
    {
      CreateComplaintException = new InvalidOperationException("SECRET internal endpoint https://private.example"),
    };
    var service = CreateService(dataverse);

    var result = await service.SubmitAsync(TestData.ValidComplaint(), "correlation-unknown", "key", CancellationToken.None);

    Assert.Equal(500, result.StatusCode);
    var problem = Assert.IsType<ProblemDetails>(result.Body);
    Assert.Equal("UNKNOWN", problem.Code);
    Assert.DoesNotContain("SECRET", problem.Title, StringComparison.Ordinal);
    Assert.DoesNotContain("private.example", problem.Title, StringComparison.Ordinal);
    Assert.Null(problem.Detail);
  }

  private static IntakeService CreateService(RecordingDataverseClient dataverse) => new(
      dataverse,
      new FakeClock(Now),
      new McrhTelemetry(),
      NullLogger<IntakeService>.Instance);
}
