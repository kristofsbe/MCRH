using System;
using System.Linq;
using Mcrh.Domain;
using Xunit;

namespace Mcrh.Domain.Tests;

public sealed class DomainRuleTests
{
  private static readonly DateTime Now = new DateTime(2026, 7, 13, 12, 0, 0, DateTimeKind.Utc);

  [Fact]
  public void Normalization_is_stable_and_culture_independent()
  {
    Assert.Equal("Line one\nLine two", Normalization.OptionalText("  Line\t one\r\n Line  two  "));
    Assert.Equal("BE01", Normalization.Identifier(" be01 "));
    Assert.Equal("reporter@example.test", Normalization.Email(" Reporter@Example.Test "));
    Assert.Null(Normalization.OptionalText(" \t\r\n "));
  }

  [Theory]
  [InlineData(PerceivedSeverity.Minor, null, RiskLevel.Low)]
  [InlineData(PerceivedSeverity.Moderate, null, RiskLevel.Medium)]
  [InlineData(PerceivedSeverity.Major, null, RiskLevel.High)]
  [InlineData(PerceivedSeverity.Severe, null, RiskLevel.Critical)]
  [InlineData(PerceivedSeverity.Minor, "Production stopped", RiskLevel.Medium)]
  [InlineData(PerceivedSeverity.Moderate, "Production stopped", RiskLevel.High)]
  [InlineData(PerceivedSeverity.Major, "Production stopped", RiskLevel.Critical)]
  [InlineData(PerceivedSeverity.Severe, "Production stopped", RiskLevel.Critical)]
  public void Risk_matrix_is_deterministic(PerceivedSeverity severity, string? impact, RiskLevel expected)
  {
    Assert.Equal(expected, ComplaintRules.CalculateRisk(severity, impact));
  }

  [Theory]
  [InlineData(RiskLevel.Low, 120)]
  [InlineData(RiskLevel.Medium, 72)]
  [InlineData(RiskLevel.High, 24)]
  [InlineData(RiskLevel.Critical, 4)]
  public void Due_date_matrix_uses_exact_elapsed_hours(RiskLevel risk, int hours)
  {
    Assert.Equal(Now.AddHours(hours), ComplaintRules.CalculateResponseDueAtUtc(Now, risk));
  }

  [Fact]
  public void References_and_correlation_are_repeatable()
  {
    var operation = Guid.Parse("11111111-2222-3333-4444-555555555555");

    Assert.Equal("QC-20260713-11111111", ComplaintReference.Generate(Now, operation));
    Assert.Equal("supplied-value", Correlation.Resolve(" supplied-value ", Guid.NewGuid()));
    Assert.Equal(operation.ToString("D"), Correlation.Resolve(null, operation));
  }

  [Fact]
  public void Integration_key_normalizes_input_and_changes_with_material_context()
  {
    var complaintId = Guid.Parse("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    var first = Idempotency.IntegrationRequestKey(complaintId, "be01", " pump-1 ", "batch-a", null);
    var normalized = Idempotency.IntegrationRequestKey(complaintId, "BE01", "PUMP-1", "BATCH-A", " ");
    var changed = Idempotency.IntegrationRequestKey(complaintId, "BE01", "PUMP-1", "BATCH-B", null);

    Assert.Equal(first, normalized);
    Assert.NotEqual(first, changed);
    Assert.Matches("^mcrh-enrich-product-batch-[0-9a-f]{64}$", first);
  }

  [Fact]
  public void Integration_key_differs_per_change_even_for_the_same_values()
  {
    var complaintId = Guid.Parse("aaaaaaaa-bbbb-cccc-dddd-eeeeeeeeeeee");
    var change = Guid.Parse("12345678-0000-0000-0000-000000000001");
    var creation = Idempotency.IntegrationRequestKey(complaintId, "BE01", "PUMP-1", "BATCH-A", null);
    var revert = Idempotency.IntegrationRequestKey(complaintId, "BE01", "PUMP-1", "BATCH-A", null, change);

    Assert.NotEqual(creation, revert);
    Assert.Equal(revert, Idempotency.IntegrationRequestKey(complaintId, "BE01", "PUMP-1", "BATCH-A", null, change));
  }

  [Theory]
  [InlineData(ComplaintLifecycle.Draft, ComplaintLifecycle.Reported)]
  [InlineData(ComplaintLifecycle.Draft, ComplaintLifecycle.Cancelled)]
  [InlineData(ComplaintLifecycle.Reported, ComplaintLifecycle.Triage)]
  [InlineData(ComplaintLifecycle.Triage, ComplaintLifecycle.Investigation)]
  [InlineData(ComplaintLifecycle.Investigation, ComplaintLifecycle.CorrectiveAction)]
  [InlineData(ComplaintLifecycle.Investigation, ComplaintLifecycle.CustomerResolution)]
  [InlineData(ComplaintLifecycle.CorrectiveAction, ComplaintLifecycle.CustomerResolution)]
  [InlineData(ComplaintLifecycle.CorrectiveAction, ComplaintLifecycle.Investigation)]
  [InlineData(ComplaintLifecycle.CustomerResolution, ComplaintLifecycle.ClosureReview)]
  [InlineData(ComplaintLifecycle.CustomerResolution, ComplaintLifecycle.CorrectiveAction)]
  [InlineData(ComplaintLifecycle.ClosureReview, ComplaintLifecycle.Closed)]
  [InlineData(ComplaintLifecycle.ClosureReview, ComplaintLifecycle.CustomerResolution)]
  [InlineData(ComplaintLifecycle.ClosureReview, ComplaintLifecycle.CorrectiveAction)]
  public void Contract_transitions_are_allowed(ComplaintLifecycle from, ComplaintLifecycle to)
  {
    Assert.True(LifecyclePolicy.IsAllowed(from, to));
  }

  [Fact]
  public void Invalid_transition_has_a_readable_error()
  {
    var invalid = Assert.Throws<DomainRuleException>(() =>
        LifecyclePolicy.EnsureAllowed(ComplaintLifecycle.Draft, ComplaintLifecycle.Closed));

    Assert.Contains("Draft to Closed", invalid.Message, StringComparison.Ordinal);
    LifecyclePolicy.EnsureAllowed(ComplaintLifecycle.ClosureReview, ComplaintLifecycle.Closed);
  }

  [Fact]
  public void Terminal_states_have_no_forward_transition()
  {
    Assert.False(LifecyclePolicy.IsAllowed(ComplaintLifecycle.Closed, ComplaintLifecycle.Draft));
    Assert.False(LifecyclePolicy.IsAllowed(ComplaintLifecycle.Cancelled, ComplaintLifecycle.Draft));
  }

  [Fact]
  public void Investigation_level_tracks_risk()
  {
    Assert.Equal(InvestigationLevel.Standard, ComplaintRules.InvestigationLevelFor(RiskLevel.Low));
    Assert.Equal(InvestigationLevel.Standard, ComplaintRules.InvestigationLevelFor(RiskLevel.Medium));
    Assert.Equal(InvestigationLevel.Enhanced, ComplaintRules.InvestigationLevelFor(RiskLevel.High));
    Assert.Equal(InvestigationLevel.Critical, ComplaintRules.InvestigationLevelFor(RiskLevel.Critical));
  }
}
