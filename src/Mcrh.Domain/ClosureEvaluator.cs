using System;
using System.Collections.Generic;
using System.Linq;

namespace Mcrh.Domain;

public static class ClosureCodes
{
  public const string InvestigationIncomplete = "INVESTIGATION_INCOMPLETE";
  public const string MandatoryTaskOpen = "MANDATORY_TASK_OPEN";
  public const string CriticalActionUnverified = "CRITICAL_ACTION_UNVERIFIED";
  public const string RootCauseMissing = "ROOT_CAUSE_MISSING";
  public const string ResolutionNotApproved = "RESOLUTION_NOT_APPROVED";
  public const string CustomerCommunicationStale = "CUSTOMER_COMMUNICATION_STALE";
  public const string RelatedBatchThresholdExceeded = "RELATED_BATCH_THRESHOLD_EXCEEDED";
  public const string ErpSnapshotStale = "ERP_SNAPSHOT_STALE";
}

public sealed class ClosureCondition
{
  public ClosureCondition(string code, string message)
  {
    Code = code;
    Message = message;
  }

  public string Code { get; }

  public string Message { get; }
}

public sealed class InvestigationFact
{
  public InvestigationFact(InvestigationStatus status) => Status = status;

  public InvestigationStatus Status { get; }
}

public sealed class InvestigationTaskFact
{
  public InvestigationTaskFact(bool mandatory, TaskStatus status)
  {
    Mandatory = mandatory;
    Status = status;
  }

  public bool Mandatory { get; }

  public TaskStatus Status { get; }
}

public sealed class CorrectiveActionFact
{
  public CorrectiveActionFact(ActionCriticality criticality, ActionStatus status)
  {
    Criticality = criticality;
    Status = status;
  }

  public ActionCriticality Criticality { get; }

  public ActionStatus Status { get; }
}

public sealed class CustomerResolutionFact
{
  public CustomerResolutionFact(ApprovalStatus approvalStatus) => ApprovalStatus = approvalStatus;

  public ApprovalStatus ApprovalStatus { get; }
}

public sealed class ComplaintClosureFacts
{
  public RiskLevel Risk { get; set; }

  public string? RootCauseCategory { get; set; }

  public string? RootCauseSummary { get; set; }

  public DateTime? LastCustomerCommunicationAtUtc { get; set; }

  public DateTime? ProductSnapshotRetrievedAtUtc { get; set; }

  public DateTime? BatchSnapshotRetrievedAtUtc { get; set; }

  public int RelatedNonCancelledBatchComplaintCount { get; set; }

  public IReadOnlyCollection<InvestigationFact> Investigations { get; set; } = Array.Empty<InvestigationFact>();

  public IReadOnlyCollection<InvestigationTaskFact> Tasks { get; set; } = Array.Empty<InvestigationTaskFact>();

  public IReadOnlyCollection<CorrectiveActionFact> Actions { get; set; } = Array.Empty<CorrectiveActionFact>();

  public IReadOnlyCollection<CustomerResolutionFact> Resolutions { get; set; } = Array.Empty<CustomerResolutionFact>();
}

public sealed class ClosureEvaluation
{
  /// <summary>Version of the closure rules, returned by the Custom API. Raise it when a rule changes.</summary>
  public const string EvaluationVersion = "1.1.0";

  public ClosureEvaluation(DateTime evaluatedAtUtc, RiskLevel risk, IReadOnlyList<ClosureCondition> blockers, IReadOnlyList<ClosureCondition> warnings)
  {
    EvaluatedAtUtc = ComplaintRules.Utc(evaluatedAtUtc);
    Risk = risk;
    Blockers = blockers;
    Warnings = warnings;
    Readiness = blockers.Count > 0
        ? ClosureReadiness.Blocked
        : warnings.Count > 0 ? ClosureReadiness.Warning : ClosureReadiness.Ready;
  }

  public DateTime EvaluatedAtUtc { get; }

  public RiskLevel Risk { get; }

  public IReadOnlyList<ClosureCondition> Blockers { get; }

  public IReadOnlyList<ClosureCondition> Warnings { get; }

  public ClosureReadiness Readiness { get; }

  public bool ReadyForClosure => Blockers.Count == 0;
}

public static class ClosureEvaluator
{
  public static ClosureEvaluation Evaluate(ComplaintClosureFacts facts, DateTime evaluatedAtUtc)
  {
    if (facts == null)
    {
      throw new ArgumentNullException(nameof(facts));
    }

    var now = ComplaintRules.Utc(evaluatedAtUtc);
    var blockers = new List<ClosureCondition>();
    var warnings = new List<ClosureCondition>();

    // Cancelled investigations, tasks and actions never block closure. At least one investigation
    // must be completed, so cancelling every investigation does not skip the rule.
    var investigations = facts.Investigations.Where(item => item.Status != InvestigationStatus.Cancelled).ToArray();
    if (investigations.Length == 0 || investigations.Any(item => item.Status != InvestigationStatus.Completed))
    {
      blockers.Add(new ClosureCondition(ClosureCodes.InvestigationIncomplete, "No completed investigation, or a related investigation is still open."));
    }

    if (facts.Tasks.Any(item => item.Mandatory && item.Status != TaskStatus.Completed && item.Status != TaskStatus.Cancelled))
    {
      blockers.Add(new ClosureCondition(ClosureCodes.MandatoryTaskOpen, "At least one mandatory investigation task is still open."));
    }

    if (facts.Actions.Any(item => item.Criticality == ActionCriticality.Critical && item.Status != ActionStatus.Verified && item.Status != ActionStatus.Cancelled))
    {
      blockers.Add(new ClosureCondition(ClosureCodes.CriticalActionUnverified, "At least one critical corrective action is not verified."));
    }

    if (Normalization.OptionalText(facts.RootCauseCategory) == null || Normalization.OptionalText(facts.RootCauseSummary) == null)
    {
      blockers.Add(new ClosureCondition(ClosureCodes.RootCauseMissing, "Root cause category and summary are required."));
    }

    if ((facts.Risk == RiskLevel.High || facts.Risk == RiskLevel.Critical) &&
        !facts.Resolutions.Any(item => item.ApprovalStatus == ApprovalStatus.Approved))
    {
      blockers.Add(new ClosureCondition(ClosureCodes.ResolutionNotApproved, "A high or critical complaint requires an approved customer resolution."));
    }

    if (facts.LastCustomerCommunicationAtUtc.HasValue &&
        now - ComplaintRules.Utc(facts.LastCustomerCommunicationAtUtc.Value) > TimeSpan.FromDays(7))
    {
      warnings.Add(new ClosureCondition(ClosureCodes.CustomerCommunicationStale, "The last customer communication is older than seven days."));
    }

    if (facts.RelatedNonCancelledBatchComplaintCount > 3)
    {
      warnings.Add(new ClosureCondition(ClosureCodes.RelatedBatchThresholdExceeded, "More than three non-cancelled complaints reference this legal entity, item and batch."));
    }

    if (IsStale(facts.ProductSnapshotRetrievedAtUtc, now) || IsStale(facts.BatchSnapshotRetrievedAtUtc, now))
    {
      warnings.Add(new ClosureCondition(ClosureCodes.ErpSnapshotStale, "A related ERP snapshot is older than 24 hours."));
    }

    return new ClosureEvaluation(now, facts.Risk, blockers, warnings);
  }

  private static bool IsStale(DateTime? timestamp, DateTime now)
  {
    return timestamp.HasValue && now - ComplaintRules.Utc(timestamp.Value) > TimeSpan.FromHours(24);
  }
}
