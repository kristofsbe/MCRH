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
      runtime.RequirePipeline("Update", 10, 0);
      if (runtime.SkipRecursion())
      {
        return;
      }

      var target = runtime.TargetEntity();
      var preImage = runtime.Image("PreImage", false);
      var from = EntityValues.RequiredChoice<ComplaintLifecycle>(preImage, null, Columns.Lifecycle);
      var to = EntityValues.RequiredChoice<ComplaintLifecycle>(target, preImage, Columns.Lifecycle);

      if (!LifecyclePolicy.IsAllowed(from, to))
      {
        LifecyclePolicy.EnsureAllowed(from, to, false);
      }

      var readyForClosure = true;
      if (from == ComplaintLifecycle.ClosureReview && to == ComplaintLifecycle.Closed)
      {
        var complaintId = runtime.Context.PrimaryEntityId != Guid.Empty ? runtime.Context.PrimaryEntityId : target.Id;
        var evaluation = ClosureEvaluator.Evaluate(
            ClosureFactsLoader.Load(runtime.Service, complaintId, preImage, target),
            runtime.Context.OperationCreatedOn);
        readyForClosure = evaluation.ReadyForClosure;
        if (!readyForClosure)
        {
          var codes = string.Join(", ", evaluation.Blockers.Select(item => item.Code));
          throw new DomainRuleException($"Complaint cannot be closed. Resolve these blocking conditions: {codes}.");
        }
      }

      LifecyclePolicy.EnsureAllowed(from, to, readyForClosure);
      runtime.Trace($"allowed lifecycle transition {from} -> {to}");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }
}
