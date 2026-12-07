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
      runtime.RequirePipeline(40, 1, "Create", "Update");
      var isUpdate = string.Equals(runtime.Context.MessageName, "Update", StringComparison.OrdinalIgnoreCase);
      var postImage = runtime.Image("PostImage", true);
      if (isUpdate && SameIdentifiers(runtime.Image("PreImage", false), postImage))
      {
        runtime.Trace("identifiers sent unchanged; no integration request needed");
        return;
      }

      var complaintId = runtime.ComplaintId(postImage);
      var legalEntity = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.LegalEntity), Columns.LegalEntity);
      var itemNumber = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.ItemNumber), Columns.ItemNumber);
      var batchNumber = Normalization.Identifier(postImage.GetAttributeValue<string>(Columns.BatchNumber));
      var serialNumber = Normalization.Identifier(postImage.GetAttributeValue<string>(Columns.SerialNumber));

      // An async run keeps its operation ID when the platform retries it, so the key finds the
      // row from an earlier attempt. Each later identifier change has its own operation ID and
      // gets a new row, also when it restores values an older request already used.
      var changeId = isUpdate ? RequireOperationId(runtime) : Guid.Empty;
      var key = Idempotency.IntegrationRequestKey(complaintId, legalEntity, itemNumber, batchNumber, serialNumber, changeId);

      // The outbox is maintained for the user, who may have no access to it, so SYSTEM writes it.
      var service = runtime.SystemService;
      if (RequestExists(service, key))
      {
        runtime.Trace("integration request already exists; skipped idempotently");
        return;
      }

      // Pending is set before the request exists, so the dispatcher cannot finish the request
      // first and then have its Complete overwritten. A new complaint is already Pending.
      if (isUpdate || postImage.GetAttributeValue<OptionSetValue>(Columns.IntegrationState)?.Value != (int)IntegrationState.Pending)
      {
        var complaint = new Entity(Tables.Complaint, complaintId);
        complaint[Columns.IntegrationState] = new OptionSetValue((int)IntegrationState.Pending);
        service.Update(complaint);
      }

      var request = new Entity(Tables.IntegrationRequest);
      request[Columns.Name] = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.Name), Columns.Name) + "-ENRICH";
      request[Columns.Operation] = new OptionSetValue((int)IntegrationOperation.EnrichProductBatch);
      request[Columns.ComplaintId] = new EntityReference(Tables.Complaint, complaintId);
      request[Columns.State] = new OptionSetValue((int)IntegrationState.Pending);
      request[Columns.CorrelationId] = Correlation.Resolve(postImage.GetAttributeValue<string>(Columns.CorrelationId), runtime.Context.CorrelationId);
      request[Columns.IdempotencyKey] = key;
      request[Columns.LegalEntity] = legalEntity;
      request[Columns.AttemptCount] = 0;
      service.Create(request);
      runtime.Trace("created pending integration request");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static bool SameIdentifiers(Entity before, Entity after)
  {
    foreach (var column in ComplaintNormalizer.IdentifierColumns)
    {
      if (!string.Equals(
              Normalization.Identifier(before.GetAttributeValue<string>(column)),
              Normalization.Identifier(after.GetAttributeValue<string>(column)),
              StringComparison.Ordinal))
      {
        return false;
      }
    }

    return true;
  }

  private static Guid RequireOperationId(PluginRuntime runtime)
  {
    return runtime.Context.OperationId != Guid.Empty
        ? runtime.Context.OperationId
        : throw new InvalidPluginExecutionException("PublishComplaintIntegrationRequest must run asynchronously so that it has an operation ID.");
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
