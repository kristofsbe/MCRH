using System;
using System.Linq;
using Mcrh.Domain;
using Mcrh.Plugins;
using Microsoft.Xrm.Sdk;
using Xunit;

namespace Mcrh.Domain.Tests;

public sealed class PluginAdapterTests
{
  private const string Complaint = "mcrh_qualitycomplaint";
  private const string Request = "mcrh_integrationrequest";

  [Fact]
  public void PreOperation_create_normalizes_and_enriches_without_an_extra_update()
  {
    var service = new FakeOrganizationService();
    var target = NewComplaint(Guid.Parse("1a2b3c4d-0000-0000-0000-000000000001"));
    target["mcrh_reportername"] = " Synthetic  Reporter ";
    target["mcrh_reporteremail"] = " REPORTER@EXAMPLE.TEST ";
    target["mcrh_description"] = " Synthetic complaint description. ";
    target["mcrh_customerimpact"] = " line stopped ";
    target["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Major);
    var harness = new PluginHarness(service, "Create", 20, 0, target);

    new EnrichComplaintCreate().Execute(harness.Provider);

    Assert.Equal("Synthetic Reporter", target["mcrh_reportername"]);
    Assert.Equal("reporter@example.test", target["mcrh_reporteremail"]);
    Assert.Equal("BE01", target["mcrh_legalentity"]);
    Assert.Equal("PUMP-MX400", target["mcrh_itemnumber"]);
    Assert.Equal("QC-20260713-1A2B3C4D", target["mcrh_name"]);
    Assert.Equal((int)RiskLevel.Critical, target.GetAttributeValue<OptionSetValue>("mcrh_calculatedrisk").Value);
    Assert.Equal(harness.OperationCreatedOn.AddHours(4), target["mcrh_responsedueatutc"]);
    Assert.Equal((int)ComplaintLifecycle.Draft, target.GetAttributeValue<OptionSetValue>("mcrh_lifecycle").Value);
    Assert.Equal((int)ClosureReadiness.Unknown, target.GetAttributeValue<OptionSetValue>("mcrh_closurereadiness").Value);
    Assert.Equal((int)IntegrationState.Pending, target.GetAttributeValue<OptionSetValue>("mcrh_integrationstate").Value);
    Assert.Empty(service.Entities);
  }

  [Fact]
  public void Creates_in_one_correlation_chain_get_different_references()
  {
    // Sync steps have an empty operation ID and share the correlation ID.
    var first = NewComplaint();
    var second = NewComplaint();
    var service = new FakeOrganizationService();

    new EnrichComplaintCreate().Execute(new PluginHarness(service, "Create", 20, 0, first).Provider);
    new EnrichComplaintCreate().Execute(new PluginHarness(service, "Create", 20, 0, second).Provider);

    Assert.Matches("^QC-20260713-[0-9A-F]{8}$", (string)first["mcrh_name"]);
    Assert.NotEqual(first["mcrh_name"], second["mcrh_name"]);
  }

  [Theory]
  [InlineData("mcrh_legalentity", "Legal entity is required.")]
  [InlineData("mcrh_itemnumber", "Item number is required.")]
  public void Create_requires_the_product_identifiers(string column, string message)
  {
    var target = NewComplaint();
    target[column] = "  ";

    var exception = Assert.Throws<InvalidPluginExecutionException>(() =>
        new EnrichComplaintCreate().Execute(new PluginHarness(new FakeOrganizationService(), "Create", 20, 0, target).Provider));

    Assert.Equal(message, exception.Message);
  }

  [Fact]
  public void Adapter_rejects_wrong_pipeline_and_still_runs_when_called_from_another_plugin()
  {
    var wrong = new PluginHarness(new FakeOrganizationService(), "Create", 40, 0, NewComplaint());
    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EnrichComplaintCreate().Execute(wrong.Provider));
    Assert.Contains("registered for Create", exception.Message, StringComparison.Ordinal);

    var nested = NewComplaint();
    new EnrichComplaintCreate().Execute(new PluginHarness(new FakeOrganizationService(), "Create", 20, 0, nested, depth: 2).Provider);
    Assert.True(nested.Contains("mcrh_calculatedrisk"));
  }

  [Fact]
  public void PreOperation_update_recalculates_when_risk_changes()
  {
    var target = new Entity(Complaint, Guid.NewGuid());
    target["mcrh_customerimpact"] = " Production delayed ";
    target["mcrh_batchnumber"] = " batch-1 ";
    target["mcrh_description"] = "  Updated   description ";
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target, preImage: RiskPreImage(target.Id, PerceivedSeverity.Moderate, null));

    new EnrichComplaintUpdate().Execute(harness.Provider);

    Assert.Equal("BATCH-1", target["mcrh_batchnumber"]);
    Assert.Equal("Updated description", target["mcrh_description"]);
    Assert.Equal((int)RiskLevel.High, target.GetAttributeValue<OptionSetValue>("mcrh_calculatedrisk").Value);
    Assert.Equal(harness.OperationCreatedOn.AddHours(24), target["mcrh_responsedueatutc"]);
  }

  [Fact]
  public void PreOperation_update_keeps_due_date_when_risk_inputs_are_absent_or_unchanged()
  {
    var id = Guid.NewGuid();
    var pre = RiskPreImage(id, PerceivedSeverity.Moderate, "Production delayed");

    var identifierOnly = new Entity(Complaint, id);
    identifierOnly["mcrh_itemnumber"] = " motor-1 ";
    new EnrichComplaintUpdate().Execute(new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, identifierOnly, preImage: pre).Provider);
    Assert.Equal("MOTOR-1", identifierOnly["mcrh_itemnumber"]);
    Assert.False(identifierOnly.Contains("mcrh_responsedueatutc"));

    var resent = new Entity(Complaint, id);
    resent["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Moderate);
    resent["mcrh_customerimpact"] = "Production delayed";
    new EnrichComplaintUpdate().Execute(new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, resent, preImage: pre).Provider);
    Assert.False(resent.Contains("mcrh_calculatedrisk"));
    Assert.False(resent.Contains("mcrh_responsedueatutc"));
  }

  [Theory]
  [InlineData("mcrh_batchnumber", " batch-1 ", false, false)]
  [InlineData("mcrh_batchnumber", null, false, true)]
  [InlineData("mcrh_legalentity", "NL01", true, true)]
  [InlineData("mcrh_itemnumber", "SENSOR-S200", true, true)]
  public void Correcting_identifiers_detaches_obsolete_snapshots(string column, string? value, bool clearProduct, bool clearBatch)
  {
    var pre = IdentifierImage(Guid.NewGuid(), "BATCH-1");
    var target = new Entity(Complaint, pre.Id);
    target[column] = value;

    new EnrichComplaintUpdate().Execute(new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target, preImage: pre).Provider);

    Assert.Equal(clearProduct, target.Contains("mcrh_productsnapshotid"));
    Assert.Equal(clearBatch, target.Contains("mcrh_batchsnapshotid"));
    Assert.Null(target.GetAttributeValue<EntityReference>("mcrh_productsnapshotid"));
    Assert.Null(target.GetAttributeValue<EntityReference>("mcrh_batchsnapshotid"));
  }

  [Fact]
  public void Clearing_customer_impact_lowers_risk()
  {
    var target = new Entity(Complaint, Guid.NewGuid());
    target["mcrh_customerimpact"] = "   ";
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target,
        preImage: RiskPreImage(target.Id, PerceivedSeverity.Moderate, "Production delayed"));

    new EnrichComplaintUpdate().Execute(harness.Provider);

    Assert.Null(target["mcrh_customerimpact"]);
    Assert.Equal((int)RiskLevel.Medium, target.GetAttributeValue<OptionSetValue>("mcrh_calculatedrisk").Value);
    Assert.Equal(harness.OperationCreatedOn.AddDays(3), target["mcrh_responsedueatutc"]);
  }

  [Fact]
  public void Update_cannot_clear_the_legal_entity()
  {
    var target = new Entity(Complaint, Guid.NewGuid());
    target["mcrh_legalentity"] = null;
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target,
        preImage: RiskPreImage(target.Id, PerceivedSeverity.Minor, null));

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EnrichComplaintUpdate().Execute(harness.Provider));

    Assert.Equal("Legal entity is required.", exception.Message);
  }

  [Fact]
  public void PostOperation_sync_create_initializes_investigation_and_tasks_as_system_for_the_complaint_owner()
  {
    var complaintId = Guid.NewGuid();
    var owner = new EntityReference("systemuser", Guid.NewGuid());
    var post = new Entity(Complaint, complaintId);
    post["mcrh_name"] = "QC-20260713-11111111";
    post["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.High);
    post["mcrh_correlationid"] = "test-correlation";
    post["mcrh_responsedueatutc"] = new DateTime(2026, 7, 14, 12, 0, 0, DateTimeKind.Utc);
    post["ownerid"] = owner;
    var service = new FakeOrganizationService();

    // The harness gives the caller no create privilege, so this only passes when SYSTEM writes.
    new InitializeInvestigation().Execute(new PluginHarness(service, "Create", 40, 0, postImage: post, primaryEntityId: complaintId).Provider);

    var investigation = Assert.Single(service.Entities, item => item.LogicalName == "mcrh_manufacturinginvestigation");
    Assert.Equal("QC-20260713-11111111-INV", investigation["mcrh_name"]);
    Assert.Equal((int)InvestigationLevel.Enhanced, investigation.GetAttributeValue<OptionSetValue>("mcrh_level").Value);
    var tasks = service.Entities.Where(item => item.LogicalName == "mcrh_investigationtask").ToArray();
    Assert.Equal(new[] { (int)TaskType.Containment, (int)TaskType.Traceability, (int)TaskType.RootCause },
        tasks.Select(item => item.GetAttributeValue<OptionSetValue>("mcrh_type").Value).ToArray());
    Assert.All(tasks, item => Assert.True(item.GetAttributeValue<bool>("mcrh_mandatory")));
    Assert.All(tasks.Append(investigation), item => Assert.Equal(owner, item["ownerid"]));
  }

  [Fact]
  public void Async_create_publishes_one_request_and_leaves_the_pending_complaint_alone()
  {
    var (service, complaint) = PublishedComplaint(IntegrationState.Pending);
    var post = IdentifierImage(complaint.Id, "BATCH-1");

    new PublishComplaintIntegrationRequest().Execute(new PluginHarness(service, "Create", 40, 1, postImage: post).Provider);
    new PublishComplaintIntegrationRequest().Execute(new PluginHarness(service, "Create", 40, 1, postImage: post).Provider);

    var request = Assert.Single(service.Entities, item => item.LogicalName == Request);
    Assert.Equal((int)IntegrationOperation.EnrichProductBatch, request.GetAttributeValue<OptionSetValue>("mcrh_operation").Value);
    Assert.Equal((int)IntegrationState.Pending, request.GetAttributeValue<OptionSetValue>("mcrh_state").Value);
    Assert.Equal("QC-20260713-11111111-ENRICH", request["mcrh_name"]);
    Assert.Equal(0, request["mcrh_attemptcount"]);
    Assert.Equal(Idempotency.IntegrationRequestKey(complaint.Id, "BE01", "PUMP-MX400", "BATCH-1", null), request["mcrh_idempotencykey"]);
    Assert.Equal(0, service.UpdateCount);
  }

  [Fact]
  public void Async_update_with_unchanged_identifiers_publishes_nothing()
  {
    var (service, complaint) = PublishedComplaint(IntegrationState.Complete);
    var image = IdentifierImage(complaint.Id, "BATCH-1");

    new PublishComplaintIntegrationRequest().Execute(new PluginHarness(service, "Update", 40, 1, preImage: image, postImage: image).Provider);

    Assert.DoesNotContain(service.Entities, item => item.LogicalName == Request);
    Assert.Equal((int)IntegrationState.Complete, complaint.GetAttributeValue<OptionSetValue>("mcrh_integrationstate").Value);
  }

  [Fact]
  public void Changing_back_to_earlier_identifiers_publishes_a_new_request()
  {
    var (service, complaint) = PublishedComplaint(IntegrationState.Pending);
    var batchA = IdentifierImage(complaint.Id, "BATCH-A");
    var batchB = IdentifierImage(complaint.Id, "BATCH-B");

    new PublishComplaintIntegrationRequest().Execute(new PluginHarness(service, "Create", 40, 1, postImage: batchA).Provider);
    complaint["mcrh_integrationstate"] = new OptionSetValue((int)IntegrationState.Complete);
    new PublishComplaintIntegrationRequest().Execute(
        new PluginHarness(service, "Update", 40, 1, preImage: batchA, postImage: batchB, operationId: Guid.NewGuid()).Provider);
    complaint["mcrh_integrationstate"] = new OptionSetValue((int)IntegrationState.Complete);
    var revert = new PluginHarness(service, "Update", 40, 1, preImage: batchB, postImage: batchA, operationId: Guid.NewGuid());
    new PublishComplaintIntegrationRequest().Execute(revert.Provider);
    // A platform retry of the same async operation does not add a row.
    new PublishComplaintIntegrationRequest().Execute(
        new PluginHarness(service, "Update", 40, 1, preImage: batchB, postImage: batchA, operationId: revert.OperationId).Provider);

    var requests = service.Entities.Where(item => item.LogicalName == Request).ToArray();
    Assert.Equal(3, requests.Length);
    Assert.Equal(3, requests.Select(item => item["mcrh_idempotencykey"]).Distinct().Count());
    Assert.Equal((int)IntegrationState.Pending, complaint.GetAttributeValue<OptionSetValue>("mcrh_integrationstate").Value);
  }

  [Theory]
  [InlineData(IntegrationState.Complete)]
  [InlineData(IntegrationState.Failed)]
  public void Async_identifier_change_resets_terminal_complaint_state(IntegrationState terminalState)
  {
    var (service, complaint) = PublishedComplaint(terminalState);
    var harness = new PluginHarness(service, "Update", 40, 1,
        preImage: IdentifierImage(complaint.Id, "BATCH-1"), postImage: IdentifierImage(complaint.Id, "BATCH-CHANGED"));

    new PublishComplaintIntegrationRequest().Execute(harness.Provider);

    var request = Assert.Single(service.Entities, item => item.LogicalName == Request);
    Assert.Equal((int)IntegrationState.Pending, request.GetAttributeValue<OptionSetValue>("mcrh_state").Value);
    Assert.Equal((int)IntegrationState.Pending, complaint.GetAttributeValue<OptionSetValue>("mcrh_integrationstate").Value);
  }

  [Fact]
  public void A_new_complaint_cannot_skip_closure_review_by_starting_closed()
  {
    var target = NewComplaint();
    target["mcrh_lifecycle"] = new OptionSetValue((int)ComplaintLifecycle.Closed);
    var harness = new PluginHarness(new FakeOrganizationService(), "Create", 20, 0, target);

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EnrichComplaintCreate().Execute(harness.Provider));

    Assert.Contains("Closed", exception.Message, StringComparison.Ordinal);
  }

  [Fact]
  public void Direct_risk_edits_cannot_skip_approval_before_or_during_close()
  {
    var service = ClosureService("Synthetic root cause.", resolution: ApprovalStatus.Pending);
    var complaint = service.Entities.Single(item => item.LogicalName == Complaint);
    complaint["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Severe);
    complaint["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.Critical);

    var exception = Assert.Throws<InvalidPluginExecutionException>(() =>
        Close(service, target => target["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.Low)));
    Assert.Contains(ClosureCodes.ResolutionNotApproved, exception.Message, StringComparison.Ordinal);

    var edit = new Entity(Complaint, complaint.Id);
    edit["mcrh_calculatedrisk"] = new OptionSetValue((int)RiskLevel.Low);
    new EnrichComplaintUpdate().Execute(new PluginHarness(service, "Update", 20, 0, edit, preImage: complaint).Provider);
    Assert.False(edit.Contains("mcrh_calculatedrisk"));
    Assert.False(edit.Contains("mcrh_responsedueatutc"));
  }

  [Fact]
  public void PreValidation_rejects_invalid_transition()
  {
    var id = Guid.NewGuid();
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 10, 0,
        LifecycleEntity(id, ComplaintLifecycle.Closed), preImage: LifecycleEntity(id, ComplaintLifecycle.Draft), primaryEntityId: id);

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new ValidateComplaintTransition().Execute(harness.Provider));

    Assert.Contains("Draft to Closed", exception.Message, StringComparison.Ordinal);
  }

  [Fact]
  public void PreValidation_close_reports_blocker_codes_and_allows_ready_close()
  {
    var blocked = Assert.Throws<InvalidPluginExecutionException>(() => Close(ClosureService(rootCauseSummary: null)));
    Assert.Contains(ClosureCodes.RootCauseMissing, blocked.Message, StringComparison.Ordinal);

    Close(ClosureService("Synthetic root cause."));
    Close(ClosureService("Synthetic root cause."), depth: 2);
  }

  [Fact]
  public void PreValidation_close_uses_the_risk_the_same_update_raises()
  {
    // Low risk needs no approved resolution; raising severity to Major in the closing update makes it High.
    Close(ClosureService("Synthetic root cause.", resolution: ApprovalStatus.Pending));

    var service = ClosureService("Synthetic root cause.", resolution: ApprovalStatus.Pending);
    var exception = Assert.Throws<InvalidPluginExecutionException>(() =>
        Close(service, target => target["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Major)));

    Assert.Contains(ClosureCodes.ResolutionNotApproved, exception.Message, StringComparison.Ordinal);
  }

  [Fact]
  public void CustomApi_returns_all_outputs_and_updates_cached_readiness_only_when_it_changes()
  {
    var service = ClosureService("Synthetic root cause.", communicationAtUtc: new DateTime(2026, 7, 1, 12, 0, 0, DateTimeKind.Utc));
    var complaint = service.Entities.Single(item => item.LogicalName == Complaint);
    var harness = new PluginHarness(service, "mcrh_EvaluateComplaintClosure", 30, 0, primaryEntityId: complaint.Id);

    new EvaluateComplaintClosure().Execute(harness.Provider);

    Assert.True((bool)harness.OutputParameters["ReadyForClosure"]);
    Assert.Equal((int)RiskLevel.Low, harness.OutputParameters["RiskLevel"]);
    Assert.Equal("[]", harness.OutputParameters["BlockingConditionsJson"]);
    Assert.Contains(ClosureCodes.CustomerCommunicationStale, (string)harness.OutputParameters["WarningsJson"], StringComparison.Ordinal);
    Assert.Equal(harness.OperationCreatedOn, harness.OutputParameters["EvaluatedAtUtc"]);
    Assert.Equal(ClosureEvaluation.EvaluationVersion, harness.OutputParameters["EvaluationVersion"]);
    Assert.Equal((int)ClosureReadiness.Warning, complaint.GetAttributeValue<OptionSetValue>("mcrh_closurereadiness").Value);
    Assert.Equal(0, complaint["mcrh_blockercount"]);
    Assert.Equal(1, complaint["mcrh_warningcount"]);
    Assert.Equal(1, service.UpdateCount);

    new EvaluateComplaintClosure().Execute(new PluginHarness(service, "mcrh_EvaluateComplaintClosure", 30, 0, primaryEntityId: complaint.Id).Provider);
    Assert.Equal(1, service.UpdateCount);
  }

  [Fact]
  public void CustomApi_reads_the_bound_complaint_from_the_target_reference()
  {
    var service = ClosureService("Synthetic root cause.");
    var complaint = service.Entities.Single(item => item.LogicalName == Complaint);
    var harness = new PluginHarness(service, "mcrh_EvaluateComplaintClosure", 30, 0);
    harness.InputParameters["Target"] = new EntityReference(Complaint, complaint.Id);

    new EvaluateComplaintClosure().Execute(harness.Provider);

    Assert.True((bool)harness.OutputParameters["ReadyForClosure"]);
  }

  [Fact]
  public void Unexpected_failures_hide_details_from_the_user_and_trace_them_in_full()
  {
    var harness = new PluginHarness(new FakeOrganizationService(), "mcrh_EvaluateComplaintClosure", 30, 0, primaryEntityId: Guid.NewGuid());

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EvaluateComplaintClosure().Execute(harness.Provider));

    Assert.Contains("Use correlation", exception.Message, StringComparison.Ordinal);
    Assert.Contains(harness.Traces, line => line.Contains("System.InvalidOperationException", StringComparison.Ordinal) &&
        line.Contains(" at ", StringComparison.Ordinal));
  }

  [Fact]
  public void Required_registration_image_failure_is_readable()
  {
    var target = new Entity(Complaint, Guid.NewGuid());
    target["mcrh_itemnumber"] = "ITEM-1";
    var harness = new PluginHarness(new FakeOrganizationService(), "Update", 20, 0, target);

    var exception = Assert.Throws<InvalidPluginExecutionException>(() => new EnrichComplaintUpdate().Execute(harness.Provider));

    Assert.Contains("requires the PreImage image", exception.Message, StringComparison.Ordinal);
  }

  private static Entity NewComplaint(Guid id = default)
  {
    var target = new Entity(Complaint, id);
    target["mcrh_legalentity"] = " be01 ";
    target["mcrh_itemnumber"] = " pump-mx400 ";
    target["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Minor);
    return target;
  }

  private static Entity RiskPreImage(Guid id, PerceivedSeverity severity, string? impact)
  {
    var pre = new Entity(Complaint, id);
    pre["mcrh_perceivedseverity"] = new OptionSetValue((int)severity);
    pre["mcrh_customerimpact"] = impact;
    pre["mcrh_calculatedrisk"] = new OptionSetValue((int)ComplaintRules.CalculateRisk(severity, impact));
    return pre;
  }

  private static (FakeOrganizationService Service, Entity Complaint) PublishedComplaint(IntegrationState state)
  {
    var complaint = new Entity(Complaint, Guid.NewGuid());
    complaint["mcrh_integrationstate"] = new OptionSetValue((int)state);
    var service = new FakeOrganizationService();
    service.Seed(complaint);
    return (service, complaint);
  }

  private static Entity IdentifierImage(Guid complaintId, string batchNumber)
  {
    var image = new Entity(Complaint, complaintId);
    image["mcrh_name"] = "QC-20260713-11111111";
    image["mcrh_legalentity"] = "BE01";
    image["mcrh_itemnumber"] = "PUMP-MX400";
    image["mcrh_batchnumber"] = batchNumber;
    image["mcrh_correlationid"] = "test-correlation";
    image["mcrh_integrationstate"] = new OptionSetValue((int)IntegrationState.Pending);
    return image;
  }

  private static Entity LifecycleEntity(Guid id, ComplaintLifecycle lifecycle)
  {
    var entity = new Entity(Complaint, id);
    entity["mcrh_lifecycle"] = new OptionSetValue((int)lifecycle);
    return entity;
  }

  /// <summary>Runs the PreValidation step for ClosureReview → Closed against the seeded complaint.</summary>
  private static void Close(FakeOrganizationService service, Action<Entity>? change = null, int depth = 1)
  {
    var complaint = service.Entities.Single(item => item.LogicalName == Complaint);
    var target = LifecycleEntity(complaint.Id, ComplaintLifecycle.Closed);
    change?.Invoke(target);
    var pre = LifecycleEntity(complaint.Id, ComplaintLifecycle.ClosureReview);
    pre["mcrh_perceivedseverity"] = complaint["mcrh_perceivedseverity"];
    new ValidateComplaintTransition().Execute(new PluginHarness(service, "Update", 10, 0, target, pre, depth: depth).Provider);
  }

  internal static FakeOrganizationService ClosureService(
      string? rootCauseSummary,
      DateTime? communicationAtUtc = null,
      ApprovalStatus resolution = ApprovalStatus.Approved)
  {
    var service = new FakeOrganizationService();
    var complaintId = Guid.NewGuid();
    var investigationId = Guid.NewGuid();
    var complaint = new Entity(Complaint, complaintId);
    complaint["mcrh_perceivedseverity"] = new OptionSetValue((int)PerceivedSeverity.Minor);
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
    investigation["mcrh_qualitycomplaintid"] = new EntityReference(Complaint, complaintId);
    investigation["mcrh_status"] = new OptionSetValue((int)InvestigationStatus.Completed);
    var task = new Entity("mcrh_investigationtask", Guid.NewGuid());
    task["mcrh_manufacturinginvestigationid"] = new EntityReference("mcrh_manufacturinginvestigation", investigationId);
    task["mcrh_mandatory"] = true;
    task["mcrh_status"] = new OptionSetValue((int)TaskStatus.Completed);
    var action = new Entity("mcrh_correctiveaction", Guid.NewGuid());
    action["mcrh_qualitycomplaintid"] = new EntityReference(Complaint, complaintId);
    action["mcrh_criticality"] = new OptionSetValue((int)ActionCriticality.Critical);
    action["mcrh_status"] = new OptionSetValue((int)ActionStatus.Verified);
    var approval = new Entity("mcrh_customerresolution", Guid.NewGuid());
    approval["mcrh_qualitycomplaintid"] = new EntityReference(Complaint, complaintId);
    approval["mcrh_approvalstatus"] = new OptionSetValue((int)resolution);
    service.Seed(complaint, investigation, task, action, approval);
    return service;
  }
}
