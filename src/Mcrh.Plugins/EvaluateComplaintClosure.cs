using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

public sealed class EvaluateComplaintClosure : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(EvaluateComplaintClosure));
    try
    {
      runtime.RequirePipeline("mcrh_EvaluateComplaintClosure", 30, 0);
      if (runtime.SkipRecursion())
      {
        return;
      }

      var complaintId = BoundComplaintId(runtime.Context);
      var evaluation = ClosureEvaluator.Evaluate(
          ClosureFactsLoader.Load(runtime.Service, complaintId),
          runtime.Context.OperationCreatedOn);

      runtime.Context.OutputParameters["ReadyForClosure"] = evaluation.ReadyForClosure;
      runtime.Context.OutputParameters["RiskLevel"] = (int)evaluation.Risk;
      runtime.Context.OutputParameters["BlockingConditionsJson"] = ClosureJson.Serialize(evaluation.Blockers);
      runtime.Context.OutputParameters["WarningsJson"] = ClosureJson.Serialize(evaluation.Warnings);
      runtime.Context.OutputParameters["EvaluatedAtUtc"] = evaluation.EvaluatedAtUtc;
      runtime.Context.OutputParameters["EvaluationVersion"] = ClosureEvaluation.EvaluationVersion;

      var cache = new Entity(Tables.Complaint, complaintId);
      cache[Columns.ClosureReadiness] = new OptionSetValue((int)evaluation.Readiness);
      cache[Columns.BlockerCount] = evaluation.Blockers.Count;
      cache[Columns.WarningCount] = evaluation.Warnings.Count;
      cache[Columns.ClosureEvaluatedAtUtc] = evaluation.EvaluatedAtUtc;
      runtime.Service.Update(cache);
      runtime.Trace($"evaluated closure; readiness={(int)evaluation.Readiness}; blockers={evaluation.Blockers.Count}; warnings={evaluation.Warnings.Count}");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static Guid BoundComplaintId(IPluginExecutionContext context)
  {
    if (context.PrimaryEntityId != Guid.Empty)
    {
      return context.PrimaryEntityId;
    }

    if (context.InputParameters.Contains("Target"))
    {
      if (context.InputParameters["Target"] is EntityReference reference && reference.Id != Guid.Empty)
      {
        return reference.Id;
      }

      if (context.InputParameters["Target"] is Entity entity && entity.Id != Guid.Empty)
      {
        return entity.Id;
      }
    }

    throw new DomainRuleException("The bound Quality Complaint identifier is required.");
  }
}
