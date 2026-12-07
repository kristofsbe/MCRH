using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

public sealed class EnrichComplaintUpdate : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(EnrichComplaintUpdate));
    try
    {
      runtime.RequirePipeline("Update", 20, 0);
      if (runtime.SkipRecursion())
      {
        return;
      }

      var target = runtime.TargetEntity();
      var preImage = runtime.Image("PreImage", false);
      EnrichComplaintCreate.NormalizeChanged(target);

      if (target.Contains(Columns.PerceivedSeverity) || target.Contains(Columns.CustomerImpact))
      {
        var severity = EntityValues.RequiredChoice<PerceivedSeverity>(target, preImage, Columns.PerceivedSeverity);
        var impact = EntityValues.Text(target, preImage, Columns.CustomerImpact);
        var risk = ComplaintRules.CalculateRisk(severity, impact);
        target[Columns.CalculatedRisk] = new OptionSetValue((int)risk);
        target[Columns.ResponseDueAtUtc] = ComplaintRules.CalculateResponseDueAtUtc(runtime.Context.OperationCreatedOn, risk);
        runtime.Trace($"recalculated update; risk={(int)risk}");
      }
      else
      {
        runtime.Trace("normalized update; risk unchanged");
      }
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }
}
