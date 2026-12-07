using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;
using Microsoft.Xrm.Sdk.Query;

namespace Mcrh.Plugins;

public sealed class InitializeInvestigation : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(InitializeInvestigation));
    try
    {
      runtime.RequirePipeline("Create", 40, 0);
      if (runtime.SkipRecursion())
      {
        return;
      }

      var postImage = runtime.Image("PostImage", true);
      var complaintId = runtime.Context.PrimaryEntityId != Guid.Empty ? runtime.Context.PrimaryEntityId : postImage.Id;
      if (complaintId == Guid.Empty)
      {
        throw new DomainRuleException("The created complaint identifier is required to initialize an investigation.");
      }

      var complaintReference = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.Name), Columns.Name);
      var investigationName = complaintReference + "-INV";
      if (InvestigationExists(runtime.Service, investigationName))
      {
        runtime.Trace("investigation already exists; skipped idempotently");
        return;
      }

      var risk = EntityValues.RequiredChoice<RiskLevel>(postImage, null, Columns.CalculatedRisk);
      var correlationId = Correlation.Resolve(postImage.GetAttributeValue<string>(Columns.CorrelationId), runtime.Context.CorrelationId);
      var startedAt = ComplaintRules.Utc(runtime.Context.OperationCreatedOn);
      var dueAt = postImage.GetAttributeValue<DateTime?>(Columns.ResponseDueAtUtc)
          ?? ComplaintRules.CalculateResponseDueAtUtc(startedAt, risk);

      var investigation = new Entity(Tables.Investigation);
      investigation[Columns.Name] = investigationName;
      investigation[Columns.ComplaintId] = new EntityReference(Tables.Complaint, complaintId);
      investigation[Columns.Status] = new OptionSetValue((int)InvestigationStatus.NotStarted);
      investigation[Columns.Level] = new OptionSetValue((int)ComplaintRules.InvestigationLevelFor(risk));
      investigation[Columns.StartedAtUtc] = startedAt;
      investigation[Columns.RootCauseConfirmed] = false;
      investigation[Columns.CorrelationId] = correlationId;
      var investigationId = runtime.Service.Create(investigation);

      CreateTask(runtime.Service, investigationId, complaintReference, "CONTAINMENT", TaskType.Containment, dueAt);
      CreateTask(runtime.Service, investigationId, complaintReference, "TRACEABILITY", TaskType.Traceability, dueAt);
      CreateTask(runtime.Service, investigationId, complaintReference, "ROOT-CAUSE", TaskType.RootCause, dueAt);
      runtime.Trace("created investigation and three mandatory tasks");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static bool InvestigationExists(IOrganizationService service, string name)
  {
    var query = new QueryExpression(Tables.Investigation)
    {
      ColumnSet = new ColumnSet(false),
      TopCount = 1,
    };
    query.Criteria.AddCondition(Columns.Name, ConditionOperator.Equal, name);
    return service.RetrieveMultiple(query).Entities.Count > 0;
  }

  private static void CreateTask(IOrganizationService service, Guid investigationId, string complaintReference, string suffix, TaskType type, DateTime dueAt)
  {
    var task = new Entity(Tables.Task);
    task[Columns.Name] = complaintReference + "-TASK-" + suffix;
    task[Columns.InvestigationId] = new EntityReference(Tables.Investigation, investigationId);
    task[Columns.Type] = new OptionSetValue((int)type);
    task[Columns.Mandatory] = true;
    task[Columns.Status] = new OptionSetValue((int)TaskStatus.Open);
    task[Columns.DueAtUtc] = ComplaintRules.Utc(dueAt);
    service.Create(task);
  }
}
