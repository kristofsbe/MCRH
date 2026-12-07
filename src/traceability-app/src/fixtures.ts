import {
  closureChoices,
  errorCategoryChoices,
  eventDirectionChoices,
  eventStateChoices,
  integrationChoices,
  integrationOperationChoices,
  investigationStatusChoices,
  lifecycleChoices,
  qualityStatusChoices,
  riskChoices,
  type RawWorkbenchComplaint,
  type TraceabilityNodeDto,
} from "./contracts";

interface FixtureOptions {
  reference: string;
  legalEntity: "BE01" | "NL01";
  itemNumber: string;
  serialNumber: string;
  batchNumber: string;
  risk: keyof typeof riskChoices;
  lifecycle: keyof typeof lifecycleChoices;
  closure: keyof typeof closureChoices;
  integration: keyof typeof integrationChoices;
  blockers?: string[];
  warnings?: string[];
  productName: string;
  productFamily: string;
  productionOrder: string;
  salesOrder: string;
  customerAccount: string;
  qualityStatus: keyof typeof qualityStatusChoices;
  description: string;
  customerImpact: string;
  rootCauseCategory?: string;
  rootCauseSummary?: string;
  investigationStatus?: keyof typeof investigationStatusChoices;
  attempts?: number;
  includeFailure?: boolean;
  failureResolved?: boolean;
}

function reason(code: string): { code: string; message: string } {
  const messages: Record<string, string> = {
    INVESTIGATION_INCOMPLETE:
      "Manufacturing investigation is still in progress.",
    MANDATORY_TASK_OPEN: "A mandatory traceability task remains open.",
    CRITICAL_ACTION_UNVERIFIED:
      "A critical corrective action has not been verified.",
    ROOT_CAUSE_MISSING: "Root cause details are incomplete.",
    RESOLUTION_NOT_APPROVED:
      "The high-risk customer resolution has not been approved.",
    CUSTOMER_COMMUNICATION_STALE:
      "The last customer communication is older than seven days.",
    RELATED_BATCH_THRESHOLD_EXCEEDED:
      "More than three active complaints reference this batch.",
    ERP_SNAPSHOT_STALE: "The ERP snapshot is older than 24 hours.",
  };
  return { code, message: messages[code] ?? code };
}

function traceNodes(options: FixtureOptions): TraceabilityNodeDto[] {
  return [
    {
      nodeId: `serial:${options.serialNumber}`,
      nodeType: "Serial",
      label: options.serialNumber,
    },
    {
      nodeId: `batch:${options.batchNumber}`,
      nodeType: "Batch",
      label: options.batchNumber,
    },
    {
      nodeId: `item:${options.itemNumber}`,
      nodeType: "Item",
      label: options.itemNumber,
    },
    {
      nodeId: `production:${options.productionOrder}`,
      nodeType: "ProductionOrder",
      label: options.productionOrder,
    },
    {
      nodeId: `sales:${options.salesOrder}`,
      nodeType: "SalesOrder",
      label: options.salesOrder,
    },
    {
      nodeId: `customer:${options.customerAccount}`,
      nodeType: "CustomerAccount",
      label: options.customerAccount,
    },
  ];
}

function createFixture(options: FixtureOptions): RawWorkbenchComplaint {
  const timestamp = "2026-07-13T18:30:00.000Z";
  const blockers = options.blockers ?? [];
  const warnings = options.warnings ?? [];
  const investigationStatus = options.investigationStatus ?? "InProgress";
  const nodes = traceNodes(options);

  return {
    complaint: {
      mcrh_name: options.reference,
      mcrh_legalentity: options.legalEntity,
      mcrh_itemnumber: options.itemNumber,
      mcrh_serialnumber: options.serialNumber,
      mcrh_batchnumber: options.batchNumber,
      mcrh_description: options.description,
      mcrh_calculatedrisk: riskChoices[options.risk],
      mcrh_lifecycle: lifecycleChoices[options.lifecycle],
      mcrh_customerimpact: options.customerImpact,
      mcrh_rootcausecategory: options.rootCauseCategory,
      mcrh_rootcausesummary: options.rootCauseSummary,
      mcrh_closurereadiness: closureChoices[options.closure],
      mcrh_blockercount: blockers.length,
      mcrh_warningcount: warnings.length,
      mcrh_closureevaluatedatutc: timestamp,
      mcrh_correlationid: `demo-${options.reference.toLowerCase()}`,
      mcrh_integrationstate: integrationChoices[options.integration],
    },
    investigation: {
      mcrh_name: `INV-${options.reference.replace("QC-", "")}`,
      mcrh_status: investigationStatusChoices[investigationStatus],
      mcrh_startedatutc: "2026-07-12T10:00:00.000Z",
      mcrh_completedatutc:
        investigationStatus === "Completed"
          ? "2026-07-13T14:00:00.000Z"
          : undefined,
      mcrh_findings:
        investigationStatus === "Completed"
          ? "Synthetic inspection completed; findings linked to batch context."
          : "Synthetic inspection and traceability review are in progress.",
      mcrh_rootcauseconfirmed: Boolean(options.rootCauseCategory),
      mcrh_externalfnoreference: `QI-${options.productionOrder}`,
    },
    productSnapshot: {
      mcrh_legalentity: options.legalEntity,
      mcrh_itemnumber: options.itemNumber,
      mcrh_productname: options.productName,
      mcrh_productfamily: options.productFamily,
      mcrh_snapshotretrievedatutc: "2026-07-13T17:55:00.000Z",
    },
    batchSnapshot: {
      mcrh_legalentity: options.legalEntity,
      mcrh_itemnumber: options.itemNumber,
      mcrh_batchnumber: options.batchNumber,
      mcrh_productionordernumber: options.productionOrder,
      mcrh_manufacturingdate: "2026-04-21",
      mcrh_qualitystatus: qualityStatusChoices[options.qualityStatus],
      mcrh_salesordernumber: options.salesOrder,
      mcrh_customeraccountnumber: options.customerAccount,
      mcrh_snapshotretrievedatutc: "2026-07-13T17:55:00.000Z",
    },
    integrationRequests: [
      {
        mcrh_name: `REQ-${options.reference.replace("QC-", "")}`,
        mcrh_operation: integrationOperationChoices.EnrichProductBatch,
        mcrh_state: integrationChoices[options.integration],
        mcrh_correlationid: `demo-${options.reference.toLowerCase()}`,
        mcrh_attemptcount: options.attempts ?? 1,
        mcrh_lastattemptatutc: "2026-07-13T17:55:00.000Z",
        mcrh_completedatutc:
          options.integration === "Complete"
            ? "2026-07-13T17:55:03.000Z"
            : undefined,
      },
    ],
    integrationEvents: [
      {
        mcrh_name: `EVT-${options.reference.replace("QC-", "")}-1`,
        mcrh_eventtype: "ProductBatchSnapshotUpdated",
        mcrh_direction: eventDirectionChoices.Inbound,
        mcrh_occurredatutc: "2026-07-13T17:55:03.000Z",
        mcrh_state:
          options.integration === "Failed"
            ? eventStateChoices.Failed
            : eventStateChoices.Processed,
        mcrh_payloadsummary:
          "Synthetic product and batch metadata synchronized.",
      },
      {
        mcrh_name: `EVT-${options.reference.replace("QC-", "")}-2`,
        mcrh_eventtype: "QualityInvestigationRequested",
        mcrh_direction: eventDirectionChoices.Outbound,
        mcrh_occurredatutc: "2026-07-12T10:00:02.000Z",
        mcrh_state: eventStateChoices.Processed,
        mcrh_payloadsummary:
          "Synthetic quality investigation command accepted.",
      },
    ],
    integrationFailures: options.includeFailure
      ? [
          {
            mcrh_name: `FAIL-${options.reference.replace("QC-", "")}`,
            mcrh_category: errorCategoryChoices.Throttling,
            mcrh_retryable: true,
            mcrh_httpstatus: 429,
            mcrh_message:
              "Synthetic provider throttled the first attempt; retry policy applied.",
            mcrh_lastoccurredatutc: "2026-07-13T17:54:30.000Z",
            mcrh_resolved: options.failureResolved ?? false,
          },
        ]
      : [],
    closureEvaluation: {
      ReadyForClosure: blockers.length === 0,
      RiskLevel: riskChoices[options.risk],
      BlockingConditionsJson: JSON.stringify(blockers.map(reason)),
      WarningsJson: JSON.stringify(warnings.map(reason)),
      EvaluatedAtUtc: timestamp,
      EvaluationVersion: "1.0.0",
    },
    traceability: {
      legalEntity: options.legalEntity,
      serialNumber: options.serialNumber,
      nodes,
      edges: [
        {
          sourceNodeId: nodes[0].nodeId,
          targetNodeId: nodes[1].nodeId,
          relationship: "belongs to batch",
        },
        {
          sourceNodeId: nodes[1].nodeId,
          targetNodeId: nodes[2].nodeId,
          relationship: "contains item",
        },
        {
          sourceNodeId: nodes[3].nodeId,
          targetNodeId: nodes[1].nodeId,
          relationship: "produced batch",
        },
        {
          sourceNodeId: nodes[4].nodeId,
          targetNodeId: nodes[0].nodeId,
          relationship: "shipped serial",
        },
        {
          sourceNodeId: nodes[5].nodeId,
          targetNodeId: nodes[4].nodeId,
          relationship: "placed order",
        },
      ],
      retrievedAtUtc: "2026-07-13T17:55:03.000Z",
    },
  };
}

export const rawSyntheticComplaints: RawWorkbenchComplaint[] = [
  createFixture({
    reference: "QC-DEMO-CRITICAL",
    legalEntity: "BE01",
    itemNumber: "PUMP-MX400",
    serialNumber: "SN-MX400-0042",
    batchNumber: "BATCH-260421",
    risk: "Critical",
    lifecycle: "Investigation",
    closure: "Blocked",
    integration: "Complete",
    blockers: [
      "INVESTIGATION_INCOMPLETE",
      "MANDATORY_TASK_OPEN",
      "CRITICAL_ACTION_UNVERIFIED",
      "RESOLUTION_NOT_APPROVED",
    ],
    warnings: ["CUSTOMER_COMMUNICATION_STALE"],
    productName: "MX400 Process Pump",
    productFamily: "Industrial Pumps",
    productionOrder: "PROD-2604118",
    salesOrder: "SO-DEM-1042",
    customerAccount: "CUST-SYN-014",
    qualityStatus: "InvestigationRequired",
    description:
      "Synthetic seal pressure deviation reported during commissioning.",
    customerImpact:
      "Synthetic production line remains on controlled reduced throughput.",
    attempts: 1,
  }),
  createFixture({
    reference: "QC-DEMO-READY",
    legalEntity: "BE01",
    itemNumber: "VALVE-V100",
    serialNumber: "SN-V100-0188",
    batchNumber: "BATCH-260510",
    risk: "Medium",
    lifecycle: "ClosureReview",
    closure: "Ready",
    integration: "Complete",
    productName: "V100 Control Valve",
    productFamily: "Flow Control",
    productionOrder: "PROD-2605022",
    salesOrder: "SO-DEM-1188",
    customerAccount: "CUST-SYN-008",
    qualityStatus: "Released",
    description:
      "Synthetic actuator calibration variance resolved after inspection.",
    customerImpact: "No remaining synthetic operational impact.",
    rootCauseCategory: "Calibration",
    rootCauseSummary:
      "Synthetic assembly calibration step was performed with an outdated fixture setting.",
    investigationStatus: "Completed",
  }),
  createFixture({
    reference: "QC-DEMO-BATCH",
    legalEntity: "NL01",
    itemNumber: "PUMP-MX400",
    serialNumber: "SN-MX400-0067",
    batchNumber: "BATCH-260421",
    risk: "High",
    lifecycle: "CustomerResolution",
    closure: "Warning",
    integration: "Complete",
    warnings: ["RELATED_BATCH_THRESHOLD_EXCEEDED"],
    productName: "MX400 Process Pump",
    productFamily: "Industrial Pumps",
    productionOrder: "PROD-2604118",
    salesOrder: "SO-DEM-1067",
    customerAccount: "CUST-SYN-021",
    qualityStatus: "OnHold",
    description:
      "Synthetic complaint associated with the named batch-cluster scenario.",
    customerImpact: "Synthetic maintenance window was extended by two hours.",
    rootCauseCategory: "Supplier material",
    rootCauseSummary:
      "Synthetic seal lot variability isolated to the named production batch.",
    investigationStatus: "Completed",
  }),
  createFixture({
    reference: "QC-DEMO-THROTTLE",
    legalEntity: "BE01",
    itemNumber: "SENSOR-S200",
    serialNumber: "SN-S200-0202",
    batchNumber: "BATCH-260601",
    risk: "Low",
    lifecycle: "Triage",
    closure: "Warning",
    integration: "Complete",
    warnings: ["ERP_SNAPSHOT_STALE"],
    productName: "S200 Pressure Sensor",
    productFamily: "Instrumentation",
    productionOrder: "PROD-2605901",
    salesOrder: "SO-DEM-1202",
    customerAccount: "CUST-SYN-003",
    qualityStatus: "Available",
    description:
      "Synthetic throttling scenario recovered on the second integration attempt.",
    customerImpact: "No synthetic production interruption reported.",
    attempts: 2,
    includeFailure: true,
    failureResolved: true,
  }),
  createFixture({
    reference: "QC-DEMO-DUPLICATE",
    legalEntity: "NL01",
    itemNumber: "MOTOR-M300",
    serialNumber: "SN-M300-0330",
    batchNumber: "BATCH-260602",
    risk: "Medium",
    lifecycle: "CorrectiveAction",
    closure: "Blocked",
    integration: "Failed",
    blockers: ["ROOT_CAUSE_MISSING"],
    productName: "M300 Drive Motor",
    productFamily: "Drive Systems",
    productionOrder: "PROD-2605930",
    salesOrder: "SO-DEM-1330",
    customerAccount: "CUST-SYN-017",
    qualityStatus: "InvestigationRequired",
    description:
      "Synthetic duplicate intake was deduplicated; one complaint remains.",
    customerImpact: "Synthetic replacement assessment is pending.",
    includeFailure: true,
  }),
];
