using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace Mcrh.Plugins;

public sealed class EvaluateComplaintClosure : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(EvaluateComplaintClosure));
    try
    {
      runtime.RequirePipeline(30, 0, "mcrh_EvaluateComplaintClosure");
      var complaintId = BoundComplaintId(runtime.Context);

      // Reading the cached values as the caller also checks that the caller can see the complaint.
      var cached = runtime.Service.Retrieve(Tables.Complaint, complaintId,
          new ColumnSet(Columns.ClosureReadiness, Columns.BlockerCount, Columns.WarningCount));
      var evaluation = ClosureEvaluator.Evaluate(
          ClosureFactsLoader.Load(runtime.SystemService, complaintId),
          runtime.Context.OperationCreatedOn);

      runtime.Context.OutputParameters["ReadyForClosure"] = evaluation.ReadyForClosure;
      runtime.Context.OutputParameters["RiskLevel"] = (int)evaluation.Risk;
      runtime.Context.OutputParameters["BlockingConditionsJson"] = ClosureJson.Serialize(evaluation.Blockers);
      runtime.Context.OutputParameters["WarningsJson"] = ClosureJson.Serialize(evaluation.Warnings);
      runtime.Context.OutputParameters["EvaluatedAtUtc"] = evaluation.EvaluatedAtUtc;
      runtime.Context.OutputParameters["EvaluationVersion"] = ClosureEvaluation.EvaluationVersion;

      // The cache columns are audited, so they are only written when the result changes.
      if (cached.GetAttributeValue<OptionSetValue>(Columns.ClosureReadiness)?.Value == (int)evaluation.Readiness &&
          cached.GetAttributeValue<int?>(Columns.BlockerCount) == evaluation.Blockers.Count &&
          cached.GetAttributeValue<int?>(Columns.WarningCount) == evaluation.Warnings.Count)
      {
        runtime.Trace($"evaluated closure; readiness={(int)evaluation.Readiness}; cache unchanged");
        return;
      }

      var cache = new Entity(Tables.Complaint, complaintId);
      cache[Columns.ClosureReadiness] = new OptionSetValue((int)evaluation.Readiness);
      cache[Columns.BlockerCount] = evaluation.Blockers.Count;
      cache[Columns.WarningCount] = evaluation.Warnings.Count;
      cache[Columns.ClosureEvaluatedAtUtc] = evaluation.EvaluatedAtUtc;
      runtime.SystemService.Update(cache);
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

    if (context.InputParameters.Contains("Target") &&
        context.InputParameters["Target"] is EntityReference reference && reference.Id != Guid.Empty)
    {
      return reference.Id;
    }

    throw new DomainRuleException("The bound Quality Complaint identifier is required.");
  }
}
