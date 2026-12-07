using System;
using System.Linq;
using Mcrh.Domain;
using Mcrh.Plugins;
using Microsoft.Xrm.Sdk;
using Xunit;

namespace Mcrh.Domain.Tests;

public sealed class PluginAdapterTests
{
  [Fact]
  public void PreOperation_create_normalizes_and_enriches_without_an_extra_update()
  {
    var service = new FakeOrganizationService();
    var target = new Entity("mcrh_qualitycomplaint");
    target["mcrh_reportername"] = " Synthetic  Reporter ";
    target["mcrh_reporteremail"] = " REPORTER@EXAMPLE.TEST ";
    target["mcrh_legalentity"] = " be01 ";
    target["mcrh_itemnumber"] = " pump-mx400 ";
    target["mcrh_description"] = " Synthetic complaint description. ";
    target["mcrh_customerimpact"] = " line stopped ";
    target["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Major);
    var harness = new PluginHarness(service, "Create", 20, 0, target);

    new EnrichComplaintCreate().Execute(harness.Provider);

    Assert.Equal("Synthetic Reporter", target["mcrh_reportername"]);
    Assert.Equal("reporter@example.test", target["mcrh_reporteremail"]);
    Assert.Equal("BE01", target["mcrh_legalentity"]);
    Assert.Equal("PUMP-MX400", target["mcrh_itemnumber"]);
    Assert.Equal("QC-20260713-11111111", target["mcrh_name"]);
    Assert.Equal((int)RiskLevel.Critical, target.GetAttributeValue<OptionSetValue>("mcrh_calculatedrisk").Value);
    Assert.Equal(harness.OperationCreatedOn.AddHours(4), target["mcrh_responsedueatutc"]);
    Assert.Equal((int)ComplaintLifecycle.Draft, target.GetAttributeValue<OptionSetValue>("mcrh_lifecycle").Value);
    Assert.Equal((int)ClosureReadiness.Unknown, target.GetAttributeValue<OptionSetValue>("mcrh_closurereadiness").Value);
    Assert.Equal((int)IntegrationState.Pending, target.GetAttributeValue<OptionSetValue>("mcrh_integrationstate").Value);
    Assert.Empty(service.Entities);
  }

  [Fact]
  public void Adapter_rejects_wrong_pipeline_and_skips_recursion()
  {
    var target = new Entity("mcrh_qualitycomplaint");
    var wrong = new PluginHarness(new FakeOrganizationService(), "Create", 40, 0, target);
    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EnrichComplaintCreate().Execute(wrong.Provider));
    Assert.Contains("registered for Create", exception.Message, StringComparison.Ordinal);

    target["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Minor);
    var recursive = new PluginHarness(new FakeOrganizationService(), "Create", 20, 0, target, depth: 2);
    new EnrichComplaintCreate().Execute(recursive.Provider);
    Assert.False(target.Contains("mcrh_calculatedrisk"));
  }

  [Fact]
  public void PreOperation_update_merges_preimage_and_recalculates_only_when_risk_inputs_change()
  {
    var target = new Entity("mcrh_qualitycomplaint", Guid.NewGuid());
    target["mcrh_customerimpact"] = " Production delayed ";
    target["mcrh_batchnumber"] = " batch-1 ";
    var pre = new Entity("mcrh_qualitycomplaint", target.Id);
    pre["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Moderate);
    pre["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.Medium);
    pre["mcrh_responsedueatutc"] = new DateTime(2026, 7, 16, 12, 0, 0, DateTimeKind.Utc);
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target, preImage: pre);

    new EnrichComplaintUpdate().Execute(harness.Provider);

    Assert.Equal("BATCH-1", target["mcrh_batchnumber"]);
    Assert.Equal((int)RiskLevel.High, target.GetAttributeValue<OptionSetValue>("mcrh_calculatedrisk").Value);
    Assert.Equal(harness.OperationCreatedOn.AddHours(24), target["mcrh_responsedueatutc"]);

    var identifierOnly = new Entity("mcrh_qualitycomplaint", target.Id);
    identifierOnly["mcrh_itemnumber"] = " motor-1 ";
    var secondHarness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, identifierOnly, preImage: pre);
    new EnrichComplaintUpdate().Execute(secondHarness.Provider);
    Assert.Equal("MOTOR-1", identifierOnly["mcrh_itemnumber"]);
    Assert.False(identifierOnly.Contains("mcrh_calculatedrisk"));
    Assert.False(identifierOnly.Contains("mcrh_responsedueatutc"));
  }

  [Fact]
  public void PostOperation_sync_create_initializes_one_investigation_and_three_tasks_idempotently()
  {
    var complaintId = Guid.NewGuid();
    var post = new Entity("mcrh_qualitycomplaint", complaintId);
    post["mcrh_name"] = "QC-20260713-11111111";
    post["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.High);
    post["mcrh_correlationid"] = "test-correlation";
    post["mcrh_responsedueatutc"] = new DateTime(2026, 7, 14, 12, 0, 0, DateTimeKind.Utc);
    var service = new FakeOrganizationService();
    var first = new PluginHarness(service, "Create", 40, 0, postImage: post, primaryEntityId: complaintId);

    new InitializeInvestigation().Execute(first.Provider);

    var investigation = Assert.Single(service.Entities, item => item.LogicalName == "mcrh_manufacturinginvestigation");
    Assert.Equal((int)InvestigationLevel.Enhanced, investigation.GetAttributeValue<OptionSetValue>("mcrh_level").Value);
    var tasks = service.Entities.Where(item => item.LogicalName == "mcrh_investigationtask").ToArray();
    Assert.Equal(3, tasks.Length);
    Assert.All(tasks, item => Assert.True(item.GetAttributeValue<bool>("mcrh_mandatory")));
    Assert.Equal(new[] { (int)TaskType.Containment, (int)TaskType.Traceability, (int)TaskType.RootCause },
        tasks.Select(item => item.GetAttributeValue<OptionSetValue>("mcrh_type").Value).ToArray());

    var second = new PluginHarness(service, "Create", 40, 0, postImage: post, primaryEntityId: complaintId);
    new InitializeInvestigation().Execute(second.Provider);
    Assert.Equal(4, service.Entities.Count);
  }

  [Fact]
  public void PostOperation_async_create_or_update_publishes_one_idempotent_request()
  {
    var complaintId = Guid.NewGuid();
    var post = new Entity("mcrh_qualitycomplaint", complaintId);
    post["mcrh_name"] = "QC-20260713-11111111";
    post["mcrh_legalentity"] = "BE01";
    post["mcrh_itemnumber"] = "PUMP-MX400";
    post["mcrh_batchnumber"] = "BATCH-1";
    post["mcrh_correlationid"] = "test-correlation";
    post["mcrh_integrationstate"] = new OptionSetValue((int)IntegrationState.Pending);
    var service = new FakeOrganizationService();
    service.Seed(post);

    new PublishComplaintIntegrationRequest().Execute(
        new PluginHarness(service, "Create", 40, 1, postImage: post, primaryEntityId: complaintId).Provider);
    new PublishComplaintIntegrationRequest().Execute(
        new PluginHarness(service, "Update", 40, 1, postImage: post, primaryEntityId: complaintId).Provider);

    var request = Assert.Single(service.Entities, item => item.LogicalName == "mcrh_integrationrequest");
    Assert.Equal((int)IntegrationOperation.EnrichProductBatch, request.GetAttributeValue<OptionSetValue>("mcrh_operation").Value);
    Assert.Equal((int)IntegrationState.Pending, request.GetAttributeValue<OptionSetValue>("mcrh_state").Value);
    Assert.Equal(0, request["mcrh_attemptcount"]);
    Assert.StartsWith("mcrh:enrich-product-batch:", request.GetAttributeValue<string>("mcrh_idempotencykey"), StringComparison.Ordinal);
  }

  [Theory]
  [InlineData(IntegrationState.Complete)]
  [InlineData(IntegrationState.Failed)]
  public void PostOperation_async_identity_change_resets_terminal_parent_state(IntegrationState terminalState)
  {
    var complaintId = Guid.NewGuid();
    var complaint = new Entity("mcrh_qualitycomplaint", complaintId);
    complaint["mcrh_integrationstate"] = new OptionSetValue((int)terminalState);
    var post = new Entity("mcrh_qualitycomplaint", complaintId);
    post["mcrh_name"] = "QC-20260713-11111111";
    post["mcrh_legalentity"] = "BE01";
    post["mcrh_itemnumber"] = "PUMP-MX400";
    post["mcrh_batchnumber"] = "BATCH-CHANGED";
    post["mcrh_correlationid"] = "test-correlation";
    post["mcrh_integrationstate"] = new OptionSetValue((int)terminalState);
    var service = new FakeOrganizationService();
    service.Seed(complaint);
    var harness = new PluginHarness(service, "Update", 40, 1, postImage: post, primaryEntityId: complaintId);

    new PublishComplaintIntegrationRequest().Execute(harness.Provider);

    var request = Assert.Single(service.Entities, item => item.LogicalName == "mcrh_integrationrequest");
    Assert.Equal((int)IntegrationState.Pending, request.GetAttributeValue<OptionSetValue>("mcrh_state").Value);
    Assert.Equal((int)IntegrationState.Pending, complaint.GetAttributeValue<OptionSetValue>("mcrh_integrationstate").Value);
  }

  [Fact]
  public void PreValidation_rejects_invalid_transition_before_related_reads()
  {
    var id = Guid.NewGuid();
    var target = LifecycleEntity(id, ComplaintLifecycle.Closed);
    var pre = LifecycleEntity(id, ComplaintLifecycle.Draft);
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 10, 0, target, preImage: pre, primaryEntityId: id);

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new ValidateComplaintTransition().Execute(harness.Provider));

    Assert.Contains("Draft to Closed", exception.Message, StringComparison.Ordinal);
  }

  [Fact]
  public void PreValidation_close_reports_blocker_codes_and_allows_ready_close()
  {
    var blockedService = ClosureService(rootCauseSummary: null);
    var blockedComplaint = blockedService.Entities.Single(item => item.LogicalName == "mcrh_qualitycomplaint");
    var blockedTarget = LifecycleEntity(blockedComplaint.Id, ComplaintLifecycle.Closed);
    var blockedPre = PreImage(blockedComplaint, ComplaintLifecycle.ClosureReview);
    var blockedHarness = new PluginHarness(blockedService, "Update", 10, 0, blockedTarget, blockedPre, primaryEntityId: blockedComplaint.Id);

    var blocked = Assert.Throws<InvalidPluginExecutionException>(() => new ValidateComplaintTransition().Execute(blockedHarness.Provider));
    Assert.Contains(ClosureCodes.RootCauseMissing, blocked.Message, StringComparison.Ordinal);

    var readyService = ClosureService("Synthetic root cause.");
    var readyComplaint = readyService.Entities.Single(item => item.LogicalName == "mcrh_qualitycomplaint");
    var readyTarget = LifecycleEntity(readyComplaint.Id, ComplaintLifecycle.Closed);
    var readyPre = PreImage(readyComplaint, ComplaintLifecycle.ClosureReview);
    var readyHarness = new PluginHarness(readyService, "Update", 10, 0, readyTarget, readyPre, primaryEntityId: readyComplaint.Id);
    new ValidateComplaintTransition().Execute(readyHarness.Provider);
  }

  [Fact]
  public void CustomApi_returns_frozen_outputs_and_updates_cached_readiness()
  {
    var service = ClosureService("Synthetic root cause.", communicationAtUtc: new DateTime(2026, 7, 1, 12, 0, 0, DateTimeKind.Utc));
    var complaint = service.Entities.Single(item => item.LogicalName == "mcrh_qualitycomplaint");
    var harness = new PluginHarness(service, "mcrh_EvaluateComplaintClosure", 30, 0, primaryEntityId: complaint.Id);

    new EvaluateComplaintClosure().Execute(harness.Provider);

    Assert.True((bool)harness.OutputParameters["ReadyForClosure"]);
    Assert.Equal((int)RiskLevel.Low, harness.OutputParameters["RiskLevel"]);
    Assert.Equal("[]", harness.OutputParameters["BlockingConditionsJson"]);
    Assert.Contains(ClosureCodes.CustomerCommunicationStale, (string)harness.OutputParameters["WarningsJson"], StringComparison.Ordinal);
    Assert.Equal("1.0.0", harness.OutputParameters["EvaluationVersion"]);
    Assert.Equal((int)ClosureReadiness.Warning, complaint.GetAttributeValue<OptionSetValue>("mcrh_closurereadiness").Value);
    Assert.Equal(0, complaint["mcrh_blockercount"]);
    Assert.Equal(1, complaint["mcrh_warningcount"]);
  }

  [Fact]
  public void Required_registration_image_failure_is_readable()
  {
    var target = new Entity("mcrh_qualitycomplaint", Guid.NewGuid());
    target["mcrh_itemnumber"] = "ITEM-1";
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target);

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EnrichComplaintUpdate().Execute(harness.Provider));

    Assert.Contains("requires the PreImage image", exception.Message, StringComparison.Ordinal);
  }

  private static Entity LifecycleEntity(Guid id, ComplaintLifecycle lifecycle)
  {
    var entity = new Entity("mcrh_qualitycomplaint", id);
    entity["mcrh_lifecycle"] = new OptionSetValue((int)lifecycle);
    return entity;
  }

  private static Entity PreImage(Entity complaint, ComplaintLifecycle lifecycle)
  {
    var image = LifecycleEntity(complaint.Id, lifecycle);
    image["mcrh_calculatedrisk"] = complaint["mcrh_calculatedrisk"];
    image["mcrh_rootcausecategory"] = complaint["mcrh_rootcausecategory"];
    image["mcrh_rootcausesummary"] = complaint.Attributes.TryGetValue("mcrh_rootcausesummary", out var summary) ? summary : null;
    return image;
  }

  private static FakeOrganizationService ClosureService(string? rootCauseSummary, DateTime? communicationAtUtc = null)
  {
    var service = new FakeOrganizationService();
    var complaintId = Guid.NewGuid();
    var investigationId = Guid.NewGuid();
    var complaint = new Entity("mcrh_qualitycomplaint", complaintId);
    complaint["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.Low);
    complaint["mcrh_rootcausecategory"] = "Assembly";
    if (rootCauseSummary != null)
    {
      complaint["mcrh_rootcausesummary"] = rootCauseSummary;
    }

    complaint["mcrh_lastcustomercommunicationatutc"] = communicationAtUtc ?? new DateTime(2026, 7, 13, 12, 0, 0, DateTimeKind.Utc);
    complaint["mcrh_legalentity"] = "BE01";
    complaint["mcrh_itemnumber"] = "ITEM-1";
    complaint["mcrh_batchnumber"] = "BATCH-1";
    complaint["mcrh_lifecycle"] = new OptionSetValue((int)ComplaintLifecycle.ClosureReview);

    var investigation = new Entity("mcrh_manufacturinginvestigation", investigationId);
    investigation["mcrh_qualitycomplaintid"] = new EntityReference("mcrh_qualitycomplaint", complaintId);
    investigation["mcrh_status"] = new OptionSetValue((int)InvestigationStatus.Completed);
    var task = new Entity("mcrh_investigationtask", Guid.NewGuid());
    task["mcrh_manufacturinginvestigationid"] = new EntityReference("mcrh_manufacturinginvestigation", investigationId);
    task["mcrh_mandatory"] = true;
    task["mcrh_status"] = new OptionSetValue((int)TaskStatus.Completed);
    var action = new Entity("mcrh_correctiveaction", Guid.NewGuid());
    action["mcrh_qualitycomplaintid"] = new EntityReference("mcrh_qualitycomplaint", complaintId);
    action["mcrh_criticality"] = new OptionSetValue((int)ActionCriticality.Critical);
    action["mcrh_status"] = new OptionSetValue((int)ActionStatus.Verified);
    var resolution = new Entity("mcrh_customerresolution", Guid.NewGuid());
    resolution["mcrh_qualitycomplaintid"] = new EntityReference("mcrh_qualitycomplaint", complaintId);
    resolution["mcrh_approvalstatus"] = new OptionSetValue((int)ApprovalStatus.Approved);
    service.Seed(complaint, investigation, task, action, resolution);
    return service;
  }
}
