using System.Collections.Generic;
using System.Linq;

namespace Mcrh.Domain;

public static class LifecyclePolicy
{
  private static readonly IReadOnlyDictionary<ComplaintLifecycle, ComplaintLifecycle[]> Allowed =
      new Dictionary<ComplaintLifecycle, ComplaintLifecycle[]>
      {
        [ComplaintLifecycle.Draft] = new[] { ComplaintLifecycle.Reported, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.Reported] = new[] { ComplaintLifecycle.Triage, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.Triage] = new[] { ComplaintLifecycle.Investigation, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.Investigation] = new[] { ComplaintLifecycle.CorrectiveAction, ComplaintLifecycle.CustomerResolution, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.CorrectiveAction] = new[] { ComplaintLifecycle.CustomerResolution, ComplaintLifecycle.Investigation, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.CustomerResolution] = new[] { ComplaintLifecycle.ClosureReview, ComplaintLifecycle.CorrectiveAction, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.ClosureReview] = new[] { ComplaintLifecycle.Closed, ComplaintLifecycle.CustomerResolution, ComplaintLifecycle.CorrectiveAction, ComplaintLifecycle.Cancelled },
        [ComplaintLifecycle.Closed] = new ComplaintLifecycle[0],
        [ComplaintLifecycle.Cancelled] = new ComplaintLifecycle[0],
      };

  public static bool IsAllowed(ComplaintLifecycle from, ComplaintLifecycle to)
  {
    return from == to || (Allowed.TryGetValue(from, out var destinations) && destinations.Contains(to));
  }

  public static void EnsureAllowed(ComplaintLifecycle from, ComplaintLifecycle to, bool readyForClosure)
  {
    if (!IsAllowed(from, to))
    {
      throw new DomainRuleException($"Complaint lifecycle transition from {from} to {to} is not allowed.");
    }

    if (from == ComplaintLifecycle.ClosureReview && to == ComplaintLifecycle.Closed && !readyForClosure)
    {
      throw new DomainRuleException("Complaint cannot be closed because one or more closure conditions are blocking it.");
    }
  }
}
