using System;
using Mcrh.Domain;
using Microsoft.Xrm.Sdk;

namespace Mcrh.Plugins;

public sealed class InitializeInvestigation : IPlugin
{
  public void Execute(IServiceProvider serviceProvider)
  {
    var runtime = PluginRuntime.Create(serviceProvider, nameof(InitializeInvestigation));
    try
    {
      runtime.RequirePipeline(40, 0, "Create");
      var postImage = runtime.Image("PostImage", true);
      var complaintId = runtime.ComplaintId(postImage);
      var complaintReference = Normalization.RequiredIdentifier(postImage.GetAttributeValue<string>(Columns.Name), Columns.Name);
      var risk = EntityValues.RequiredChoice<RiskLevel>(postImage, null, Columns.CalculatedRisk);
      var startedAt = ComplaintRules.Utc(runtime.Context.OperationCreatedOn);
      var dueAt = postImage.GetAttributeValue<DateTime?>(Columns.ResponseDueAtUtc)
          ?? ComplaintRules.CalculateResponseDueAtUtc(startedAt, risk);

      // Created as SYSTEM because intake users (the integration application user, quality
      // representatives) may not create investigations themselves. The rows are owned by the
      // complaint's owner so that visibility follows the complaint.
      var owner = postImage.GetAttributeValue<EntityReference>(Columns.Owner);
      var service = runtime.SystemService;

      var investigation = new Entity(Tables.Investigation);
      investigation[Columns.Name] = complaintReference + "-INV";
      investigation[Columns.ComplaintId] = new EntityReference(Tables.Complaint, complaintId);
      investigation[Columns.Status] = new OptionSetValue((int)InvestigationStatus.NotStarted);
      investigation[Columns.Level] = new OptionSetValue((int)ComplaintRules.InvestigationLevelFor(risk));
      investigation[Columns.StartedAtUtc] = startedAt;
      investigation[Columns.RootCauseConfirmed] = false;
      investigation[Columns.CorrelationId] = Correlation.Resolve(postImage.GetAttributeValue<string>(Columns.CorrelationId), runtime.Context.CorrelationId);
      SetOwner(investigation, owner);
      var investigationId = service.Create(investigation);

      CreateTask(service, investigationId, owner, complaintReference, "CONTAINMENT", TaskType.Containment, dueAt);
      CreateTask(service, investigationId, owner, complaintReference, "TRACEABILITY", TaskType.Traceability, dueAt);
      CreateTask(service, investigationId, owner, complaintReference, "ROOT-CAUSE", TaskType.RootCause, dueAt);
      runtime.Trace("created investigation and three mandatory tasks");
    }
    catch (Exception exception)
    {
      throw runtime.Failure(exception);
    }
  }

  private static void CreateTask(IOrganizationService service, Guid investigationId, EntityReference? owner, string complaintReference, string suffix, TaskType type, DateTime dueAt)
  {
    var task = new Entity(Tables.Task);
    task[Columns.Name] = complaintReference + "-TASK-" + suffix;
    task[Columns.InvestigationId] = new EntityReference(Tables.Investigation, investigationId);
    task[Columns.Type] = new OptionSetValue((int)type);
    task[Columns.Mandatory] = true;
    task[Columns.Status] = new OptionSetValue((int)TaskStatus.Open);
    task[Columns.DueAtUtc] = ComplaintRules.Utc(dueAt);
    SetOwner(task, owner);
    service.Create(task);
  }

  private static void SetOwner(Entity entity, EntityReference? owner)
  {
    if (owner != null)
    {
      entity[Columns.Owner] = owner;
    }
  }
}
