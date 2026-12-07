namespace Mcrh.Plugins;

internal static class Tables
{
  internal const string Complaint = "mcrh_qualitycomplaint";
  internal const string Investigation = "mcrh_manufacturinginvestigation";
  internal const string Task = "mcrh_investigationtask";
  internal const string Action = "mcrh_correctiveaction";
  internal const string Resolution = "mcrh_customerresolution";
  internal const string ProductSnapshot = "mcrh_productsnapshot";
  internal const string BatchSnapshot = "mcrh_batchsnapshot";
  internal const string IntegrationRequest = "mcrh_integrationrequest";
}

internal static class Columns
{
  internal const string Name = "mcrh_name";
  internal const string Owner = "ownerid";
  internal const string ReporterName = "mcrh_reportername";
  internal const string ReporterEmail = "mcrh_reporteremail";
  internal const string Company = "mcrh_company";
  internal const string LegalEntity = "mcrh_legalentity";
  internal const string ItemNumber = "mcrh_itemnumber";
  internal const string SerialNumber = "mcrh_serialnumber";
  internal const string BatchNumber = "mcrh_batchnumber";
  internal const string Description = "mcrh_description";
  internal const string PerceivedSeverity = "mcrh_perceivedseverity";
  internal const string CalculatedRisk = "mcrh_calculatedrisk";
  internal const string ResponseDueAtUtc = "mcrh_responsedueatutc";
  internal const string CustomerImpact = "mcrh_customerimpact";
  internal const string Lifecycle = "mcrh_lifecycle";
  internal const string RootCauseCategory = "mcrh_rootcausecategory";
  internal const string RootCauseSummary = "mcrh_rootcausesummary";
  internal const string LastCustomerCommunicationAtUtc = "mcrh_lastcustomercommunicationatutc";
  internal const string ClosureReadiness = "mcrh_closurereadiness";
  internal const string BlockerCount = "mcrh_blockercount";
  internal const string WarningCount = "mcrh_warningcount";
  internal const string ClosureEvaluatedAtUtc = "mcrh_closureevaluatedatutc";
  internal const string CorrelationId = "mcrh_correlationid";
  internal const string IntegrationState = "mcrh_integrationstate";
  internal const string ProductSnapshotId = "mcrh_productsnapshotid";
  internal const string BatchSnapshotId = "mcrh_batchsnapshotid";
  internal const string ComplaintId = "mcrh_qualitycomplaintid";
  internal const string Status = "mcrh_status";
  internal const string Level = "mcrh_level";
  internal const string StartedAtUtc = "mcrh_startedatutc";
  internal const string RootCauseConfirmed = "mcrh_rootcauseconfirmed";
  internal const string InvestigationId = "mcrh_manufacturinginvestigationid";
  internal const string Type = "mcrh_type";
  internal const string Mandatory = "mcrh_mandatory";
  internal const string DueAtUtc = "mcrh_dueatutc";
  internal const string Criticality = "mcrh_criticality";
  internal const string ApprovalStatus = "mcrh_approvalstatus";
  internal const string SnapshotRetrievedAtUtc = "mcrh_snapshotretrievedatutc";
  internal const string Operation = "mcrh_operation";
  internal const string State = "mcrh_state";
  internal const string IdempotencyKey = "mcrh_idempotencykey";
  internal const string AttemptCount = "mcrh_attemptcount";
}
