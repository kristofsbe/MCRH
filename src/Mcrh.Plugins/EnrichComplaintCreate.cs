using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

public sealed class EnrichComplaintCreate : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(EnrichComplaintCreate));
    try
    {
      runtime.RequirePipeline(20, 0, "Create");
      var target = runtime.TargetEntity();
      ComplaintNormalizer.Normalize(target);
      ComplaintNormalizer.RequireProductIdentifiers(target, onlyWhenPresent: false);

      // Only an update from Closure Review can evaluate the related investigation and tasks.
      if (target.GetAttributeValue<OptionSetValue>(Columns.Lifecycle)?.Value == (int)ComplaintLifecycle.Closed)
      {
        throw new DomainRuleException("A new complaint cannot be Closed. Complete the investigation and closure review first.");
      }

      var severity = EntityValues.RequiredChoice<PerceivedSeverity>(target, null, Columns.PerceivedSeverity);
      var risk = ComplaintRules.CalculateRisk(severity, target.GetAttributeValue<string>(Columns.CustomerImpact));
      var operationTime = ComplaintRules.Utc(runtime.Context.OperationCreatedOn);

      // Sync steps have no operation ID and the correlation ID is shared by every create in one
      // request chain, so the reference suffix comes from the record ID or a fresh GUID.
      target[Columns.Name] = Normalization.Identifier(target.GetAttributeValue<string>(Columns.Name))
          ?? ComplaintReference.Generate(operationTime, target.Id != Guid.Empty ? target.Id : Guid.NewGuid());
      target[Columns.CorrelationId] = Correlation.Resolve(target.GetAttributeValue<string>(Columns.CorrelationId), runtime.Context.CorrelationId);
      target[Columns.CalculatedRisk] = new OptionSetValue((int)risk);
      target[Columns.ResponseDueAtUtc] = ComplaintRules.CalculateResponseDueAtUtc(operationTime, risk);
      SetDefault(target, Columns.Lifecycle, new OptionSetValue((int)ComplaintLifecycle.Draft));
      SetDefault(target, Columns.ClosureReadiness, new OptionSetValue((int)ClosureReadiness.Unknown));
      SetDefault(target, Columns.IntegrationState, new OptionSetValue((int)IntegrationState.Pending));
      SetDefault(target, Columns.BlockerCount, 0);
      SetDefault(target, Columns.WarningCount, 0);
      runtime.Trace($"enriched create; risk={(int)risk}");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static void SetDefault(Entity target, string column, object value)
  {
    if (!target.Contains(column))
    {
      target[column] = value;
    }
  }
}
