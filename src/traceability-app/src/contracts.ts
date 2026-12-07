/**
 * Dataverse logical names and choice values used by the workbench. They mirror
 * the MCRHCore solution (solution/MCRHCore) and src/Mcrh.Domain/Choices.cs.
 */

export const riskChoices = {
  Low: 100000000,
  Medium: 100000001,
  High: 100000002,
  Critical: 100000003,
} as const;

export const lifecycleChoices = {
  Draft: 100000000,
  Reported: 100000001,
  Triage: 100000002,
  Investigation: 100000003,
  CorrectiveAction: 100000004,
  CustomerResolution: 100000005,
  ClosureReview: 100000006,
  Closed: 100000007,
  Cancelled: 100000008,
} as const;

export const closureChoices = {
  Unknown: 100000000,
  Blocked: 100000001,
  Warning: 100000002,
  Ready: 100000003,
} as const;

export const integrationChoices = {
  NotRequired: 100000000,
  Pending: 100000001,
  InProgress: 100000002,
  Complete: 100000003,
  Failed: 100000004,
} as const;

export const investigationStatusChoices = {
  NotStarted: 100000000,
  InProgress: 100000001,
  Completed: 100000002,
  Cancelled: 100000003,
} as const;

export const qualityStatusChoices = {
  Available: 100000000,
  OnHold: 100000001,
  InvestigationRequired: 100000002,
  Released: 100000003,
} as const;

export const integrationOperationChoices = {
  EnrichProductBatch: 100000000,
  CreateQualityInvestigation: 100000001,
  CreateReplacementOrder: 100000002,
  Reconcile: 100000003,
} as const;

export const errorCategoryChoices = {
  Validation: 100000000,
  Authentication: 100000001,
  Authorization: 100000002,
  NotFound: 100000003,
  Throttling: 100000004,
  TransientPlatform: 100000005,
  PermanentContract: 100000006,
  Duplicate: 100000007,
  Unknown: 100000008,
} as const;

export const eventStateChoices = {
  Received: 100000000,
  Processed: 100000001,
  Ignored: 100000002,
  Failed: 100000003,
} as const;

export const eventDirectionChoices = {
  Inbound: 100000000,
  Outbound: 100000001,
} as const;

export type ChoiceLabel<T extends Record<string, number>> = keyof T;
export type RiskLevel = ChoiceLabel<typeof riskChoices>;
export type ComplaintLifecycle = ChoiceLabel<typeof lifecycleChoices>;
export type ClosureReadiness = ChoiceLabel<typeof closureChoices>;
export type IntegrationState = ChoiceLabel<typeof integrationChoices>;
export type InvestigationStatus = ChoiceLabel<
  typeof investigationStatusChoices
>;
export type QualityStatus = ChoiceLabel<typeof qualityStatusChoices>;
export type IntegrationOperation = ChoiceLabel<
  typeof integrationOperationChoices
>;
export type ErrorCategory = ChoiceLabel<typeof errorCategoryChoices>;
export type EventState = ChoiceLabel<typeof eventStateChoices>;
export type EventDirection = ChoiceLabel<typeof eventDirectionChoices>;

/** Header columns of mcrh_qualitycomplaint; the Power Apps wrapper reads these. */
export interface DataverseComplaintHeaderRecord {
  mcrh_name: string;
  mcrh_legalentity: string;
  mcrh_itemnumber: string;
  mcrh_serialnumber?: string;
  mcrh_batchnumber?: string;
  mcrh_calculatedrisk: number;
  mcrh_lifecycle: number;
  mcrh_closurereadiness: number;
  mcrh_blockercount?: number;
  mcrh_warningcount?: number;
  mcrh_closureevaluatedatutc?: string;
  mcrh_correlationid: string;
  mcrh_integrationstate: number;
}

export const complaintHeaderColumns: (keyof DataverseComplaintHeaderRecord)[] =
  [
    "mcrh_name",
    "mcrh_legalentity",
    "mcrh_itemnumber",
    "mcrh_serialnumber",
    "mcrh_batchnumber",
    "mcrh_calculatedrisk",
    "mcrh_lifecycle",
    "mcrh_closurereadiness",
    "mcrh_blockercount",
    "mcrh_warningcount",
    "mcrh_closureevaluatedatutc",
    "mcrh_correlationid",
    "mcrh_integrationstate",
  ];

export interface DataverseComplaintRecord extends DataverseComplaintHeaderRecord {
  mcrh_description: string;
  mcrh_customerimpact?: string;
  mcrh_rootcausecategory?: string;
  mcrh_rootcausesummary?: string;
}

export interface DataverseInvestigationRecord {
  mcrh_name: string;
  mcrh_status: number;
  mcrh_startedatutc?: string;
  mcrh_completedatutc?: string;
  mcrh_findings?: string;
  mcrh_rootcauseconfirmed: boolean;
  mcrh_externalfnoreference?: string;
}

export interface DataverseProductSnapshotRecord {
  mcrh_legalentity: string;
  mcrh_itemnumber: string;
  mcrh_productname: string;
  mcrh_productfamily?: string;
  mcrh_snapshotretrievedatutc: string;
}

export interface DataverseBatchSnapshotRecord {
  mcrh_legalentity: string;
  mcrh_itemnumber: string;
  mcrh_batchnumber: string;
  mcrh_productionordernumber?: string;
  mcrh_manufacturingdate?: string;
  mcrh_qualitystatus: number;
  mcrh_salesordernumber?: string;
  mcrh_customeraccountnumber?: string;
  mcrh_snapshotretrievedatutc: string;
}

export interface DataverseIntegrationRequestRecord {
  mcrh_name: string;
  mcrh_operation: number;
  mcrh_state: number;
  mcrh_correlationid: string;
  mcrh_attemptcount: number;
  mcrh_lastattemptatutc?: string;
  mcrh_completedatutc?: string;
}

export interface DataverseIntegrationEventRecord {
  mcrh_name: string;
  mcrh_eventtype: string;
  mcrh_direction: number;
  mcrh_occurredatutc: string;
  mcrh_state: number;
  mcrh_payloadsummary?: string;
}

export interface DataverseIntegrationFailureRecord {
  mcrh_name: string;
  mcrh_category: number;
  mcrh_retryable: boolean;
  mcrh_httpstatus?: number;
  mcrh_message: string;
  mcrh_lastoccurredatutc: string;
  mcrh_resolved: boolean;
}

export interface ClosureEvaluationResponse {
  ReadyForClosure: boolean;
  RiskLevel: number;
  BlockingConditionsJson: string;
  WarningsJson: string;
  EvaluatedAtUtc: string;
  EvaluationVersion: string;
}

export type TraceabilityNodeType =
  | "Serial"
  | "Batch"
  | "Item"
  | "ProductionOrder"
  | "SalesOrder"
  | "CustomerAccount";

export interface TraceabilityNodeDto {
  nodeId: string;
  nodeType: TraceabilityNodeType;
  label: string;
}

export interface TraceabilityEdgeDto {
  sourceNodeId: string;
  targetNodeId: string;
  relationship: string;
}

export interface TraceabilityResponseDto {
  legalEntity: string;
  serialNumber: string;
  nodes: TraceabilityNodeDto[];
  edges: TraceabilityEdgeDto[];
  retrievedAtUtc: string;
}

export interface RawWorkbenchComplaint {
  complaint: DataverseComplaintRecord;
  investigation?: DataverseInvestigationRecord;
  productSnapshot?: DataverseProductSnapshotRecord;
  batchSnapshot?: DataverseBatchSnapshotRecord;
  integrationRequests: DataverseIntegrationRequestRecord[];
  integrationEvents: DataverseIntegrationEventRecord[];
  integrationFailures: DataverseIntegrationFailureRecord[];
  closureEvaluation: ClosureEvaluationResponse;
  traceability: TraceabilityResponseDto;
}
