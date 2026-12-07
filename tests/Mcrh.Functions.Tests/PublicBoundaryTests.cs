using System.Text.Json;
using Mcrh.Functions.Contracts;
using Mcrh.Functions.Infrastructure;

namespace Mcrh.Functions.Tests;

public sealed class PublicBoundaryTests
{
  private static readonly string[] ForbiddenNames =
  [
      "id", "guid", "owner", "tenant", "subscription", "environment", "dataverse", "url", "token", "secret", "key",
    ];

  [Fact]
  public void Accepted_response_serializes_only_the_three_frozen_public_fields()
  {
    var response = new PublicComplaintAccepted(
        "QC-DEMO-ACCEPTED",
        "correlation-public-001",
        TestData.RequestedAtUtc);

    using var json = JsonDocument.Parse(JsonSerializer.Serialize(response, McrhJson.Options));
    var names = json.RootElement.EnumerateObject().Select(property => property.Name).ToArray();

    Assert.Equal(["complaintReference", "correlationId", "acceptedAtUtc"], names);
    Assert.DoesNotContain(names, IsForbiddenInternalName);
  }

  [Fact]
  public void Accepted_response_contains_no_guid_or_environment_url()
  {
    var response = new PublicComplaintAccepted(
        "QC-DEMO-ACCEPTED",
        "correlation-public-001",
        TestData.RequestedAtUtc);
    var json = JsonSerializer.Serialize(response, McrhJson.Options);

    Assert.DoesNotContain("00000000-0000-0000-0000-000000000000", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("https://", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("dynamics.com", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("azurewebsites.net", json, StringComparison.OrdinalIgnoreCase);
  }

  [Fact]
  public void Public_request_rejects_unknown_internal_fields()
  {
    const string json = """
            {
              "reporterName":"Synthetic Reporter",
              "reporterEmail":"synthetic.reporter@example.test",
              "legalEntity":"BE01",
              "itemNumber":"PUMP-MX400",
              "description":"A synthetic complaint description.",
              "perceivedSeverity":"major",
              "consentAccepted":true,
              "sourcePage":"/support/quality",
              "dataverseId":"00000000-0000-0000-0000-000000000000"
            }
            """;

    Assert.Throws<JsonException>(() =>
        JsonSerializer.Deserialize<PublicComplaintRequest>(json, McrhJson.Options));
  }

  [Fact]
  public void Public_request_disallows_numeric_enum_values()
  {
    const string json = """
            {
              "reporterName":"Synthetic Reporter",
              "reporterEmail":"synthetic.reporter@example.test",
              "legalEntity":"BE01",
              "itemNumber":"PUMP-MX400",
              "description":"A synthetic complaint description.",
              "perceivedSeverity":2,
              "consentAccepted":true,
              "sourcePage":"/support/quality"
            }
            """;

    Assert.Throws<JsonException>(() =>
        JsonSerializer.Deserialize<PublicComplaintRequest>(json, McrhJson.Options));
  }

  [Fact]
  public void Problem_details_omit_null_optional_fields_and_remain_sanitized()
  {
    var problem = new ProblemDetails(
        "/problems/validation",
        "Request validation failed.",
        400,
        "VALIDATION",
        "correlation-public-001");

    var json = JsonSerializer.Serialize(problem, McrhJson.Options);

    Assert.DoesNotContain("detail", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("retryAfterSeconds", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("exception", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("stack", json, StringComparison.OrdinalIgnoreCase);
    Assert.DoesNotContain("dynamics.com", json, StringComparison.OrdinalIgnoreCase);
  }

  private static bool IsForbiddenInternalName(string name) =>
      ForbiddenNames.Any(forbidden =>
          name.Contains(forbidden, StringComparison.OrdinalIgnoreCase) &&
          !name.Equals("correlationId", StringComparison.OrdinalIgnoreCase));
}
