using System;

namespace Mcrh.Domain;

public static class ComplaintRules
{
  public static RiskLevel CalculateRisk(PerceivedSeverity severity, string? customerImpact)
  {
    var baseRisk = severity switch
    {
      PerceivedSeverity.Minor => RiskLevel.Low,
      PerceivedSeverity.Moderate => RiskLevel.Medium,
      PerceivedSeverity.Major => RiskLevel.High,
      PerceivedSeverity.Severe => RiskLevel.Critical,
      _ => throw new DomainRuleException($"Unsupported perceived severity value: {(int)severity}.")
    };

    if (Normalization.OptionalText(customerImpact) == null || baseRisk == RiskLevel.Critical)
    {
      return baseRisk;
    }

    return (RiskLevel)((int)baseRisk + 1);
  }

  public static DateTime CalculateResponseDueAtUtc(DateTime evaluatedAtUtc, RiskLevel risk)
  {
    var utc = Utc(evaluatedAtUtc);
    return risk switch
    {
      RiskLevel.Low => utc.AddDays(5),
      RiskLevel.Medium => utc.AddDays(3),
      RiskLevel.High => utc.AddHours(24),
      RiskLevel.Critical => utc.AddHours(4),
      _ => throw new DomainRuleException($"Unsupported risk value: {(int)risk}.")
    };
  }

  public static InvestigationLevel InvestigationLevelFor(RiskLevel risk)
  {
    return risk switch
    {
      RiskLevel.Low => InvestigationLevel.Standard,
      RiskLevel.Medium => InvestigationLevel.Standard,
      RiskLevel.High => InvestigationLevel.Enhanced,
      RiskLevel.Critical => InvestigationLevel.Critical,
      _ => throw new DomainRuleException($"Unsupported risk value: {(int)risk}.")
    };
  }

  public static DateTime Utc(DateTime value)
  {
    if (value.Kind == DateTimeKind.Utc)
    {
      return value;
    }

    if (value.Kind == DateTimeKind.Local)
    {
      return value.ToUniversalTime();
    }

    return DateTime.SpecifyKind(value, DateTimeKind.Utc);
  }
}
