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
      runtime.RequirePipeline("Create", 20, 0);
      if (runtime.SkipRecursion())
      {
        return;
      }

      var target = runtime.TargetEntity();
      Normalize(target);

      var severity = EntityValues.RequiredChoice<PerceivedSeverity>(target, null, Columns.PerceivedSeverity);
      var risk = ComplaintRules.CalculateRisk(severity, target.GetAttributeValue<string>(Columns.CustomerImpact));
      var operationTime = ComplaintRules.Utc(runtime.Context.OperationCreatedOn);
      var operationId = runtime.Context.OperationId == Guid.Empty ? runtime.Context.CorrelationId : runtime.Context.OperationId;

      var suppliedReference = Normalization.Identifier(target.GetAttributeValue<string>(Columns.Name));
      if (suppliedReference == null)
      {
        target[Columns.Name] = ComplaintReference.Generate(operationTime, operationId);
      }
      else
      {
        target[Columns.Name] = suppliedReference;
      }

      target[Columns.CorrelationId] = Correlation.Resolve(target.GetAttributeValue<string>(Columns.CorrelationId), runtime.Context.CorrelationId);
      target[Columns.CalculatedRisk] = new OptionSetValue((int)risk);
      target[Columns.ResponseDueAtUtc] = ComplaintRules.CalculateResponseDueAtUtc(operationTime, risk);
      SetDefault(target, Columns.Lifecycle, (int)ComplaintLifecycle.Draft);
      SetDefault(target, Columns.ClosureReadiness, (int)ClosureReadiness.Unknown);
      SetDefault(target, Columns.IntegrationState, (int)IntegrationState.Pending);
      if (!target.Contains(Columns.BlockerCount))
      {
        target[Columns.BlockerCount] = 0;
      }

      if (!target.Contains(Columns.WarningCount))
      {
        target[Columns.WarningCount] = 0;
      }

      runtime.Trace($"enriched create; risk={(int)risk}");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static void Normalize(Entity target)
  {
    NormalizeText(target, Columns.ReporterName, false);
    NormalizeEmail(target, Columns.ReporterEmail);
    NormalizeText(target, Columns.Company, false);
    NormalizeText(target, Columns.LegalEntity, true);
    NormalizeText(target, Columns.ItemNumber, true);
    NormalizeText(target, Columns.SerialNumber, true);
    NormalizeText(target, Columns.BatchNumber, true);
    NormalizeText(target, Columns.Description, false);
    NormalizeText(target, Columns.CustomerImpact, false);
    NormalizeText(target, Columns.RootCauseCategory, false);
    NormalizeText(target, Columns.RootCauseSummary, false);
  }

  internal static void NormalizeChanged(Entity target)
  {
    NormalizeText(target, Columns.LegalEntity, true);
    NormalizeText(target, Columns.ItemNumber, true);
    NormalizeText(target, Columns.SerialNumber, true);
    NormalizeText(target, Columns.BatchNumber, true);
    NormalizeText(target, Columns.CustomerImpact, false);
  }

  private static void NormalizeText(Entity target, string column, bool identifier)
  {
    if (!target.Contains(column))
    {
      return;
    }

    var current = target.GetAttributeValue<string>(column);
    target[column] = identifier ? Normalization.Identifier(current) : Normalization.OptionalText(current);
  }

  private static void NormalizeEmail(Entity target, string column)
  {
    if (target.Contains(column))
    {
      target[column] = Normalization.Email(target.GetAttributeValue<string>(column));
    }
  }

  private static void SetDefault(Entity target, string column, int value)
  {
    if (!target.Contains(column))
    {
      target[column] = new OptionSetValue(value);
    }
  }
}
