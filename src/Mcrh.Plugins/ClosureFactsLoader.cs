using System;
using System.Collections.Generic;
using System.Linq;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace Mcrh.Plugins;

internal static class ClosureFactsLoader
{
  private static readonly string[] ComplaintColumns =
  {
        Columns.CalculatedRisk,
        Columns.RootCauseCategory,
        Columns.RootCauseSummary,
        Columns.LastCustomerCommunicationAtUtc,
        Columns.LegalEntity,
        Columns.ItemNumber,
        Columns.BatchNumber,
        Columns.ProductSnapshotId,
        Columns.BatchSnapshotId,
    };

  internal static ComplaintClosureFacts Load(IOrganizationService service, Guid complaintId, params Entity[] overlays)
  {
    if (complaintId == Guid.Empty)
    {
      throw new DomainRuleException("A complaint identifier is required for closure evaluation.");
    }

    var complaint = service.Retrieve(Tables.Complaint, complaintId, new ColumnSet(ComplaintColumns));
    foreach (var overlay in overlays.Where(item => item != null))
    {
      foreach (var attribute in overlay.Attributes)
      {
        complaint[attribute.Key] = attribute.Value;
      }
    }

    var investigations = LoadInvestigations(service, complaintId);
    return new ComplaintClosureFacts
    {
      Risk = EntityValues.RequiredChoice<RiskLevel>(complaint, null, Columns.CalculatedRisk),
      RootCauseCategory = complaint.GetAttributeValue<string>(Columns.RootCauseCategory),
      RootCauseSummary = complaint.GetAttributeValue<string>(Columns.RootCauseSummary),
      LastCustomerCommunicationAtUtc = complaint.GetAttributeValue<DateTime?>(Columns.LastCustomerCommunicationAtUtc),
      ProductSnapshotRetrievedAtUtc = SnapshotTime(service, complaint.GetAttributeValue<EntityReference>(Columns.ProductSnapshotId), Tables.ProductSnapshot),
      BatchSnapshotRetrievedAtUtc = SnapshotTime(service, complaint.GetAttributeValue<EntityReference>(Columns.BatchSnapshotId), Tables.BatchSnapshot),
      RelatedNonCancelledBatchComplaintCount = RelatedBatchComplaintCount(service, complaint),
      Investigations = investigations.Select(item => new InvestigationFact(Choice<InvestigationStatus>(item, Columns.Status))).ToArray(),
      Tasks = LoadTasks(service, investigations.Select(item => item.Id)).Select(item =>
          new InvestigationTaskFact(item.GetAttributeValue<bool>(Columns.Mandatory), Choice<TaskStatus>(item, Columns.Status))).ToArray(),
      Actions = LoadRelated(service, Tables.Action, complaintId, Columns.Criticality, Columns.Status).Select(item =>
          new CorrectiveActionFact(Choice<ActionCriticality>(item, Columns.Criticality), Choice<ActionStatus>(item, Columns.Status))).ToArray(),
      Resolutions = LoadRelated(service, Tables.Resolution, complaintId, Columns.ApprovalStatus).Select(item =>
          new CustomerResolutionFact(Choice<ApprovalStatus>(item, Columns.ApprovalStatus))).ToArray(),
    };
  }

  private static IReadOnlyList<Entity> LoadInvestigations(IOrganizationService service, Guid complaintId)
  {
    return LoadRelated(service, Tables.Investigation, complaintId, Columns.Status);
  }

  private static IReadOnlyList<Entity> LoadTasks(IOrganizationService service, IEnumerable<Guid> investigationIds)
  {
    var ids = investigationIds.Where(id => id != Guid.Empty).Select(id => (object)id).ToArray();
    if (ids.Length == 0)
    {
      return Array.Empty<Entity>();
    }

    var query = new QueryExpression(Tables.Task)
    {
      ColumnSet = new ColumnSet(Columns.Mandatory, Columns.Status),
    };
    query.Criteria.AddCondition(Columns.InvestigationId, ConditionOperator.In, ids);
    return service.RetrieveMultiple(query).Entities.ToArray();
  }

  private static IReadOnlyList<Entity> LoadRelated(IOrganizationService service, string table, Guid complaintId, params string[] columns)
  {
    var query = new QueryExpression(table)
    {
      ColumnSet = new ColumnSet(columns),
    };
    query.Criteria.AddCondition(Columns.ComplaintId, ConditionOperator.Equal, complaintId);
    return service.RetrieveMultiple(query).Entities.ToArray();
  }

  private static int RelatedBatchComplaintCount(IOrganizationService service, Entity complaint)
  {
    var legalEntity = Normalization.Identifier(complaint.GetAttributeValue<string>(Columns.LegalEntity));
    var itemNumber = Normalization.Identifier(complaint.GetAttributeValue<string>(Columns.ItemNumber));
    var batchNumber = Normalization.Identifier(complaint.GetAttributeValue<string>(Columns.BatchNumber));
    if (legalEntity == null || itemNumber == null || batchNumber == null)
    {
      return 0;
    }

    var query = new QueryExpression(Tables.Complaint)
    {
      ColumnSet = new ColumnSet(false),
      TopCount = 4,
    };
    query.Criteria.AddCondition(Columns.LegalEntity, ConditionOperator.Equal, legalEntity);
    query.Criteria.AddCondition(Columns.ItemNumber, ConditionOperator.Equal, itemNumber);
    query.Criteria.AddCondition(Columns.BatchNumber, ConditionOperator.Equal, batchNumber);
    query.Criteria.AddCondition(Columns.Lifecycle, ConditionOperator.NotEqual, (int)ComplaintLifecycle.Cancelled);
    return service.RetrieveMultiple(query).Entities.Count;
  }

  private static DateTime? SnapshotTime(IOrganizationService service, EntityReference? reference, string expectedTable)
  {
    if (reference == null)
    {
      return null;
    }

    if (!string.Equals(reference.LogicalName, expectedTable, StringComparison.OrdinalIgnoreCase))
    {
      throw new DomainRuleException($"Snapshot lookup expected {expectedTable} but received {reference.LogicalName}.");
    }

    var snapshot = service.Retrieve(expectedTable, reference.Id, new ColumnSet(Columns.SnapshotRetrievedAtUtc));
    return snapshot.GetAttributeValue<DateTime?>(Columns.SnapshotRetrievedAtUtc);
  }

  private static TEnum Choice<TEnum>(Entity entity, string column)
      where TEnum : struct
  {
    var option = entity.GetAttributeValue<OptionSetValue>(column)
        ?? throw new DomainRuleException($"{column} is required on {entity.LogicalName} for closure evaluation.");
    return (TEnum)Enum.ToObject(typeof(TEnum), option.Value);
  }
}
