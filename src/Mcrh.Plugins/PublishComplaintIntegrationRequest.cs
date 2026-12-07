using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace Mcrh.Plugins;

public sealed class PublishComplaintIntegrationRequest : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(PublishComplaintIntegrationRequest));
    try
    {
      if (!string.Equals(runtime.Context.MessageName, "Create", StringComparison.OrdinalIgnoreCase) &&
          !string.Equals(runtime.Context.MessageName, "Update", StringComparison.OrdinalIgnoreCase))
      {
        throw new InvalidPluginExecutionException("PublishComplaintIntegrationRequest supports Create and Update only.");
      }

      runtime.RequirePipeline(runtime.Context.MessageName, 40, 1);
      if (runtime.SkipRecursion())
      {
        return;
      }

      var postImage = runtime.Image("PostImage", true);
      var complaintId = runtime.Context.PrimaryEntityId != Guid.Empty ? runtime.Context.PrimaryEntityId : postImage.Id;
      var complaintReference = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.Name), Columns.Name);
      var legalEntity = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.LegalEntity), Columns.LegalEntity);
      var itemNumber = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.ItemNumber), Columns.ItemNumber);
      var batchNumber = Normalization.Identifier(postImage.GetAttributeValue<string>(Columns.BatchNumber));
      var serialNumber = Normalization.Identifier(postImage.GetAttributeValue<string>(Columns.SerialNumber));
      var key = Idempotency.IntegrationRequestKey(complaintId, legalEntity, itemNumber, batchNumber, serialNumber);

      if (RequestExists(runtime.Service, key))
      {
        runtime.Trace("integration request already exists; skipped idempotently");
        return;
      }

      var request = new Entity(Tables.IntegrationRequest);
      request[Columns.Name] = complaintReference + "-ENRICH";
      request[Columns.Operation] = new OptionSetValue((int)IntegrationOperation.EnrichProductBatch);
      request[Columns.ComplaintId] = new EntityReference(Tables.Complaint, complaintId);
      request[Columns.State] = new OptionSetValue((int)IntegrationState.Pending);
      request[Columns.CorrelationId] = Correlation.Resolve(postImage.GetAttributeValue<string>(Columns.CorrelationId), runtime.Context.CorrelationId);
      request[Columns.IdempotencyKey] = key;
      request[Columns.LegalEntity] = legalEntity;
      request[Columns.AttemptCount] = 0;
      runtime.Service.Create(request);

      var complaint = new Entity(Tables.Complaint, complaintId);
      complaint[Columns.IntegrationState] = new OptionSetValue((int)IntegrationState.Pending);
      runtime.Service.Update(complaint);
      runtime.Trace("created pending integration request and reset complaint integration state");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static bool RequestExists(IOrganizationService service, string key)
  {
    var query = new QueryExpression(Tables.IntegrationRequest)
    {
      ColumnSet = new ColumnSet(false),
      TopCount = 1,
    };
    query.Criteria.AddCondition(Columns.IdempotencyKey, ConditionOperator.Equal, key);
    return service.RetrieveMultiple(query).Entities.Count > 0;
  }
}
