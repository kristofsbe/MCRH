using Mcrh.Functions.Contracts;
using Mcrh.Functions.Validation;

namespace Mcrh.Functions.Tests;

public sealed class RequestValidatorTests
{
  [Fact]
  public void Complaint_accepts_the_complete_canonical_request()
  {
    Assert.Empty(RequestValidator.Validate(TestData.ValidComplaint()));
  }

  [Fact]
  public void Complaint_reports_every_missing_required_field()
  {
    var request = new PublicComplaintRequest(
        null, null, null, null, null, null, null, null, null, null, false, null);

    var errors = RequestValidator.Validate(request);

    Assert.Collection(
        errors,
        error => Assert.StartsWith("reporterName ", error, StringComparison.Ordinal),
        error => Assert.StartsWith("reporterEmail ", error, StringComparison.Ordinal),
        error => Assert.StartsWith("legalEntity ", error, StringComparison.Ordinal),
        error => Assert.StartsWith("itemNumber ", error, StringComparison.Ordinal),
        error => Assert.StartsWith("description ", error, StringComparison.Ordinal),
        error => Assert.Equal("perceivedSeverity is required.", error),
        error => Assert.Equal("consentAccepted must be true.", error),
        error => Assert.StartsWith("sourcePage ", error, StringComparison.Ordinal));
  }

  [Theory]
  [InlineData("B", false)]
  [InlineData("BELGIUM001", false)]
  [InlineData("be01", false)]
  [InlineData("BE-01", false)]
  [InlineData("BE01", true)]
  [InlineData("NL123456", true)]
  public void Complaint_enforces_the_canonical_legal_entity_pattern(string legalEntity, bool valid)
  {
    var errors = RequestValidator.Validate(TestData.ValidComplaint() with { LegalEntity = legalEntity });

    Assert.Equal(valid, errors.All(error => !error.StartsWith("legalEntity ", StringComparison.Ordinal)));
  }

  [Theory]
  [InlineData("not-an-email")]
  [InlineData("reporter@example.test ")]
  [InlineData("reporter@@example.test")]
  public void Complaint_rejects_invalid_email_addresses(string email)
  {
    var errors = RequestValidator.Validate(TestData.ValidComplaint() with { ReporterEmail = email });

    Assert.Contains(errors, error => error.StartsWith("reporterEmail ", StringComparison.Ordinal));
  }

  [Fact]
  public void Complaint_enforces_public_string_limits()
  {
    var request = TestData.ValidComplaint() with
    {
      ReporterName = new string('r', 121),
      Company = new string('c', 161),
      ItemNumber = new string('i', 51),
      SerialNumber = new string('s', 51),
      BatchNumber = new string('b', 51),
      Description = new string('d', 4001),
      CustomerImpact = new string('x', 2001),
      SourcePage = new string('p', 201),
    };

    var errors = RequestValidator.Validate(request);

    Assert.Equal(8, errors.Count);
  }

  [Fact]
  public void Complaint_description_must_have_ten_characters()
  {
    var errors = RequestValidator.Validate(TestData.ValidComplaint() with { Description = "123456789" });

    Assert.Contains("description must contain between 10 and 2000 characters.", errors);
  }

  [Fact]
  public void Quality_investigation_accepts_canonical_command()
  {
    Assert.Empty(RequestValidator.Validate(TestData.ValidInvestigation()));
  }

  [Fact]
  public void Quality_investigation_rejects_missing_required_values_and_oversized_reason()
  {
    var request = TestData.ValidInvestigation() with
    {
      ComplaintReference = null,
      ItemNumber = null,
      Reason = new string('r', 2001),
      RequestedAtUtc = null,
    };

    var errors = RequestValidator.Validate(request);

    Assert.Equal(4, errors.Count);
    Assert.Contains(errors, error => error.StartsWith("complaintReference ", StringComparison.Ordinal));
    Assert.Contains(errors, error => error.StartsWith("itemNumber ", StringComparison.Ordinal));
    Assert.Contains(errors, error => error.StartsWith("reason ", StringComparison.Ordinal));
    Assert.Contains("requestedAtUtc is required.", errors);
  }

  [Theory]
  [InlineData(1, "BE", true)]
  [InlineData(0.01, "NL", true)]
  [InlineData(0, "BE", false)]
  [InlineData(-1, "BE", false)]
  [InlineData(1, "be", false)]
  [InlineData(1, "BEL", false)]
  public void Replacement_order_enforces_positive_quantity_and_country_code(decimal quantity, string country, bool valid)
  {
    var errors = RequestValidator.Validate(TestData.ValidReplacement() with
    {
      Quantity = quantity,
      ShipToCountryCode = country,
    });

    Assert.Equal(valid, errors.Count == 0);
  }

  [Theory]
  [InlineData("QualityOrderUpdated", true)]
  [InlineData("BatchStatusChanged", true)]
  [InlineData("ReplacementOrderUpdated", true)]
  [InlineData("qualityOrderUpdated", false)]
  [InlineData("Unknown", false)]
  public void Event_supports_only_canonical_event_types(string eventType, bool valid)
  {
    var errors = RequestValidator.Validate(TestData.ValidEvent() with { EventType = eventType });

    Assert.Equal(valid, errors.Count == 0);
  }

  [Fact]
  public void Event_payload_must_be_an_object()
  {
    var request = TestData.ValidEvent() with { Payload = null };

    Assert.Contains("payload must be an object.", RequestValidator.Validate(request));
  }

  [Theory]
  [InlineData(null, "x-correlation-id is required.")]
  [InlineData("", "x-correlation-id is required.")]
  [InlineData("correlation-001", null)]
  public void Opaque_header_validation_handles_required_values(string? value, string? expected)
  {
    Assert.Equal(expected, RequestValidator.ValidateOpaqueHeader(value, "x-correlation-id"));
  }

  [Theory]
  [InlineData("9b2f0c1e-4d6a-4f0e-9a51-1f3e2d4c5b6a", true)]
  [InlineData("intake.retry_01", true)]
  [InlineData("has:colon", false)]
  [InlineData("has/slash", false)]
  [InlineData("has space", false)]
  public void Opaque_headers_allow_only_characters_safe_in_dataverse_key_urls(string value, bool valid)
  {
    Assert.Equal(valid, RequestValidator.ValidateOpaqueHeader(value, "Idempotency-Key") is null);
    Assert.NotNull(RequestValidator.ValidateOpaqueHeader(new string('x', 101), "Idempotency-Key"));
  }

  [Theory]
  [InlineData("description", 2001)]
  [InlineData("reporterName", 101)]
  [InlineData("company", 101)]
  [InlineData("sourcePage", 101)]
  public void Complaint_text_limits_match_the_dataverse_columns(string field, int length)
  {
    var text = new string('a', length);
    var complaint = field switch
    {
      "description" => TestData.ValidComplaint() with { Description = text },
      "reporterName" => TestData.ValidComplaint() with { ReporterName = text },
      "company" => TestData.ValidComplaint() with { Company = text },
      _ => TestData.ValidComplaint() with { SourcePage = text },
    };

    Assert.Contains(RequestValidator.Validate(complaint), error => error.StartsWith(field, StringComparison.Ordinal));
  }

  [Fact]
  public void A_description_padded_with_spaces_does_not_reach_the_minimum()
  {
    Assert.NotEmpty(RequestValidator.Validate(TestData.ValidComplaint() with { Description = "short     " }));
  }

  [Theory]
  [InlineData("PUMP-MX400", true)]
  [InlineData("BATCH 2026.04_A", true)]
  [InlineData("A/B", false)]
  [InlineData("A:B", false)]
  public void Item_and_batch_numbers_are_restricted_to_url_safe_characters(string value, bool valid)
  {
    Assert.Equal(valid, RequestValidator.ValidateRoute("BE01", (value, "batchNumber")).Count == 0);
  }

  [Fact]
  public void Route_validation_reports_a_bad_batch_number_when_the_legal_entity_is_valid()
  {
    var errors = RequestValidator.ValidateRoute("BE01", ("PUMP-MX400", "itemNumber"), (new string('B', 80), "batchNumber"));

    Assert.Single(errors);
  }
}
