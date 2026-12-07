using System;
using System.Linq;
using Mcrh.Domain;
using Xunit;

namespace Mcrh.Domain.Tests;

public sealed class ClosureEvaluatorTests
{
  private static readonly DateTime Now = new DateTime(2026, 7, 13, 12, 0, 0, DateTimeKind.Utc);

  [Fact]
  public void Complete_low_risk_complaint_is_ready()
  {
    var result = ClosureEvaluator.Evaluate(ReadyFacts(), Now);

    Assert.True(result.ReadyForClosure);
    Assert.Equal(ClosureReadiness.Ready, result.Readiness);
    Assert.Empty(result.Blockers);
    Assert.Empty(result.Warnings);
    Assert.Equal("1.0.0", ClosureEvaluation.EvaluationVersion);
  }

  [Theory]
  [InlineData("investigation", ClosureCodes.InvestigationIncomplete)]
  [InlineData("task", ClosureCodes.MandatoryTaskOpen)]
  [InlineData("action", ClosureCodes.CriticalActionUnverified)]
  [InlineData("root", ClosureCodes.RootCauseMissing)]
  [InlineData("resolution", ClosureCodes.ResolutionNotApproved)]
  public void Each_contract_blocker_is_evaluated(string scenario, string expectedCode)
  {
    var facts = ReadyFacts();
    switch (scenario)
    {
      case "investigation":
        facts.Investigations = new[] { new InvestigationFact(InvestigationStatus.InProgress) };
        break;
      case "task":
        facts.Tasks = new[] { new InvestigationTaskFact(true, TaskStatus.Open) };
        break;
      case "action":
        facts.Actions = new[] { new CorrectiveActionFact(ActionCriticality.Critical, ActionStatus.Implemented) };
        break;
      case "root":
        facts.RootCauseSummary = " ";
        break;
      case "resolution":
        facts.Risk = RiskLevel.High;
        facts.Resolutions = new[] { new CustomerResolutionFact(ApprovalStatus.Pending) };
        break;
    }

    var result = ClosureEvaluator.Evaluate(facts, Now);

    Assert.False(result.ReadyForClosure);
    Assert.Equal(ClosureReadiness.Blocked, result.Readiness);
    Assert.Contains(result.Blockers, blocker => blocker.Code == expectedCode);
  }

  [Fact]
  public void Cancelled_mandatory_task_does_not_block_but_cancelled_investigation_does()
  {
    var tasks = ReadyFacts();
    tasks.Tasks = new[] { new InvestigationTaskFact(true, TaskStatus.Cancelled) };
    Assert.DoesNotContain(ClosureEvaluator.Evaluate(tasks, Now).Blockers, item => item.Code == ClosureCodes.MandatoryTaskOpen);

    var investigation = ReadyFacts();
    investigation.Investigations = new[] { new InvestigationFact(InvestigationStatus.Cancelled) };
    Assert.Contains(ClosureEvaluator.Evaluate(investigation, Now).Blockers, item => item.Code == ClosureCodes.InvestigationIncomplete);
  }

  [Theory]
  [InlineData("communication", ClosureCodes.CustomerCommunicationStale)]
  [InlineData("batch", ClosureCodes.RelatedBatchThresholdExceeded)]
  [InlineData("snapshot", ClosureCodes.ErpSnapshotStale)]
  public void Each_contract_warning_is_evaluated_without_blocking_closure(string scenario, string expectedCode)
  {
    var facts = ReadyFacts();
    switch (scenario)
    {
      case "communication":
        facts.LastCustomerCommunicationAtUtc = Now.AddDays(-7).AddTicks(-1);
        break;
      case "batch":
        facts.RelatedNonCancelledBatchComplaintCount = 4;
        break;
      case "snapshot":
        facts.BatchSnapshotRetrievedAtUtc = Now.AddHours(-24).AddTicks(-1);
        break;
    }

    var result = ClosureEvaluator.Evaluate(facts, Now);

    Assert.True(result.ReadyForClosure);
    Assert.Equal(ClosureReadiness.Warning, result.Readiness);
    Assert.Contains(result.Warnings, warning => warning.Code == expectedCode);
  }

  [Fact]
  public void Warning_thresholds_are_strict_and_missing_snapshots_are_not_stale()
  {
    var facts = ReadyFacts();
    facts.LastCustomerCommunicationAtUtc = Now.AddDays(-7);
    facts.ProductSnapshotRetrievedAtUtc = Now.AddHours(-24);
    facts.BatchSnapshotRetrievedAtUtc = null;
    facts.RelatedNonCancelledBatchComplaintCount = 3;

    Assert.Empty(ClosureEvaluator.Evaluate(facts, Now).Warnings);
  }

  [Fact]
  public void Multiple_conditions_are_returned_in_contract_order()
  {
    var facts = ReadyFacts();
    facts.Investigations = new[] { new InvestigationFact(InvestigationStatus.NotStarted) };
    facts.Tasks = new[] { new InvestigationTaskFact(true, TaskStatus.Open) };
    facts.Actions = new[] { new CorrectiveActionFact(ActionCriticality.Critical, ActionStatus.Proposed) };
    facts.RootCauseCategory = null;
    facts.Risk = RiskLevel.Critical;
    facts.Resolutions = Array.Empty<CustomerResolutionFact>();

    var codes = ClosureEvaluator.Evaluate(facts, Now).Blockers.Select(item => item.Code).ToArray();

    Assert.Equal(new[]
    {
            ClosureCodes.InvestigationIncomplete,
            ClosureCodes.MandatoryTaskOpen,
            ClosureCodes.CriticalActionUnverified,
            ClosureCodes.RootCauseMissing,
            ClosureCodes.ResolutionNotApproved,
        }, codes);
  }

  private static ComplaintClosureFacts ReadyFacts()
  {
    return new ComplaintClosureFacts
    {
      Risk = RiskLevel.Low,
      RootCauseCategory = "Assembly",
      RootCauseSummary = "Synthetic fastener torque scenario.",
      LastCustomerCommunicationAtUtc = Now,
      ProductSnapshotRetrievedAtUtc = Now,
      BatchSnapshotRetrievedAtUtc = Now,
      RelatedNonCancelledBatchComplaintCount = 1,
      Investigations = new[] { new InvestigationFact(InvestigationStatus.Completed) },
      Tasks = new[] { new InvestigationTaskFact(true, TaskStatus.Completed) },
      Actions = new[] { new CorrectiveActionFact(ActionCriticality.Critical, ActionStatus.Verified) },
      Resolutions = new[] { new CustomerResolutionFact(ApprovalStatus.Approved) },
    };
  }
}
