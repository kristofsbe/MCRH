using System;
using System.Linq;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

public sealed class ValidateComplaintTransition : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(ValidateComplaintTransition));
    try
    {
      runtime.RequirePipeline(10, 0, "Update");
      var target = runtime.TargetEntity();
      var preImage = runtime.Image("PreImage", false);
      var from = EntityValues.RequiredChoice<ComplaintLifecycle>(preImage, null, Columns.Lifecycle);
      var to = EntityValues.RequiredChoice<ComplaintLifecycle>(target, preImage, Columns.Lifecycle);
      LifecyclePolicy.EnsureAllowed(from, to);

      if (from == ComplaintLifecycle.ClosureReview && to == ComplaintLifecycle.Closed)
      {
        var evaluation = ClosureEvaluator.Evaluate(
            ClosureFactsLoader.Load(runtime.SystemService, runtime.ComplaintId(target), PendingValues(target, preImage)),
            runtime.Context.OperationCreatedOn);
        if (!evaluation.ReadyForClosure)
        {
          var codes = string.Join(", ", evaluation.Blockers.Select(item => item.Code));
          throw new DomainRuleException($"Complaint cannot be closed. Resolve these blocking conditions: {codes}.");
        }
      }

      runtime.Trace($"allowed lifecycle transition {from} -> {to}");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  /// <summary>
  /// The values this update will write. PreValidation runs before EnrichComplaintUpdate, so when
  /// the same update changes severity or customer impact the stored risk is out of date and is
  /// recalculated here.
  /// </summary>
  private static Entity PendingValues(Entity target, Entity preImage)
  {
    var pending = new Entity(Tables.Complaint, target.Id);
    foreach (var attribute in target.Attributes)
    {
      pending[attribute.Key] = attribute.Value;
    }

    // EnrichComplaintUpdate ignores direct edits to calculated risk.
    pending.Attributes.Remove(Columns.CalculatedRisk);
    if (target.Contains(Columns.PerceivedSeverity) || target.Contains(Columns.CustomerImpact))
    {
      var risk = ComplaintRules.CalculateRisk(
          EntityValues.RequiredChoice<PerceivedSeverity>(target, preImage, Columns.PerceivedSeverity),
          EntityValues.Value<string>(target, preImage, Columns.CustomerImpact));
      pending[Columns.CalculatedRisk] = new OptionSetValue((int)risk);
    }

    return pending;
  }
}
