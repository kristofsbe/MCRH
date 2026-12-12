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
      runtime.RequirePipeline(20, 0, "Update");
      var target = runtime.TargetEntity();
      var preImage = runtime.Image("PreImage", false);
      ComplaintNormalizer.Normalize(target);
      ComplaintNormalizer.RequireProductIdentifiers(target, onlyWhenPresent: true);

      // A corrected identifier invalidates the old lookup even if enrichment later fails.
      var productChanged = Changed(Columns.LegalEntity) || Changed(Columns.ItemNumber);
      if (productChanged)
      {
        target[Columns.ProductSnapshotId] = null;
      }

      if (productChanged || Changed(Columns.BatchNumber))
      {
        target[Columns.BatchSnapshotId] = null;
      }

      bool Changed(string column) => target.Contains(column) &&
          target.GetAttributeValue<string>(column) != Normalization.Identifier(preImage.GetAttributeValue<string>(column));

      // Ignore client-supplied risk even when the update only resends unchanged inputs.
      target.Attributes.Remove(Columns.CalculatedRisk);
      if (!target.Contains(Columns.PerceivedSeverity) && !target.Contains(Columns.CustomerImpact))
      {
        runtime.Trace("normalized update; risk inputs not in target");
        return;
      }

      // Clients may send risk inputs unchanged, so the due date only restarts when risk changes.
      var risk = ComplaintRules.CalculateRisk(
          EntityValues.RequiredChoice<PerceivedSeverity>(target, preImage, Columns.PerceivedSeverity),
          EntityValues.Value<string>(target, preImage, Columns.CustomerImpact));
      if (preImage.GetAttributeValue<OptionSetValue>(Columns.CalculatedRisk)?.Value == (int)risk)
      {
        runtime.Trace("normalized update; risk unchanged");
        return;
      }

      target[Columns.CalculatedRisk] = new OptionSetValue((int)risk);
      target[Columns.ResponseDueAtUtc] = ComplaintRules.CalculateResponseDueAtUtc(runtime.Context.OperationCreatedOn, risk);
      runtime.Trace($"recalculated update; risk={(int)risk}");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }
}
