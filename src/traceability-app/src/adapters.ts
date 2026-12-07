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
  type ChoiceLabel,
  type DataverseComplaintHeaderRecord,
  type RawWorkbenchComplaint,
  type TraceabilityNodeDto,
} from "./contracts";
import type {
  ClosureEvaluation,
  ComplaintHeader,
  ComplaintWorkbenchItem,
  Reason,
  TimelineEvent,
  WorkbenchEdge,
  WorkbenchNode,
} from "./types";

export class ContractAdapterError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "ContractAdapterError";
  }
}

function labelForChoice<T extends Record<string, number>>(
  choices: T,
  value: number,
  field: string,
): ChoiceLabel<T> {
  const match = Object.entries(choices).find(
    ([, numeric]) => numeric === value,
  );
  if (!match) {
    throw new ContractAdapterError(
      `Unsupported numeric choice for ${field}; the record was rejected.`,
    );
  }
  return match[0] as ChoiceLabel<T>;
}

function required(value: string | undefined, field: string): string {
  if (!value?.trim()) {
    throw new ContractAdapterError(`Missing required field ${field}.`);
  }
  return value;
}

function isoDate(value: string, field: string): string {
  if (Number.isNaN(Date.parse(value))) {
    throw new ContractAdapterError(`Invalid date-time in ${field}.`);
  }
  return value;
}

function parseReasons(value: string, field: string): Reason[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(value);
  } catch {
    throw new ContractAdapterError(`${field} must contain valid JSON.`);
  }

  if (!Array.isArray(parsed)) {
    throw new ContractAdapterError(`${field} must contain a JSON array.`);
  }

  return parsed.map((item) => {
    if (typeof item === "string" && item.trim()) {
      return { code: item, message: humanizeCode(item) };
    }
    if (
      typeof item === "object" &&
      item !== null &&
      "code" in item &&
      typeof item.code === "string" &&
      item.code.trim()
    ) {
      const message =
        "message" in item && typeof item.message === "string"
          ? item.message
          : humanizeCode(item.code);
      return { code: item.code, message };
    }
    throw new ContractAdapterError(`${field} contains an invalid reason.`);
  });
}

function humanizeCode(code: string): string {
  return code
    .toLowerCase()
    .split("_")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join(" ");
}

export function adaptClosureEvaluation(
  raw: RawWorkbenchComplaint["closureEvaluation"],
): ClosureEvaluation {
  const blockers = parseReasons(
    raw.BlockingConditionsJson,
    "BlockingConditionsJson",
  );
  const warnings = parseReasons(raw.WarningsJson, "WarningsJson");
  const riskLevel = labelForChoice(riskChoices, raw.RiskLevel, "RiskLevel");
  const state = blockers.length
    ? "Blocked"
    : warnings.length
      ? "Warning"
      : raw.ReadyForClosure
        ? "Ready"
        : "Unknown";

  return {
    readyForClosure: raw.ReadyForClosure,
    state,
    riskLevel,
    blockers,
    warnings,
    evaluatedAtUtc: isoDate(raw.EvaluatedAtUtc, "EvaluatedAtUtc"),
    evaluationVersion: required(raw.EvaluationVersion, "EvaluationVersion"),
  };
}

const traceabilityNodeTypes = new Set([
  "Serial",
  "Batch",
  "Item",
  "ProductionOrder",
  "SalesOrder",
  "CustomerAccount",
]);

function adaptTraceNode(raw: TraceabilityNodeDto): WorkbenchNode {
  if (!traceabilityNodeTypes.has(raw.nodeType)) {
    throw new ContractAdapterError("Unsupported TraceabilityNode.nodeType.");
  }
  return {
    id: required(raw.nodeId, "TraceabilityNode.nodeId"),
    type: raw.nodeType,
    label: required(raw.label, "TraceabilityNode.label"),
  };
}

function buildGraph(raw: RawWorkbenchComplaint): {
  nodes: WorkbenchNode[];
  edges: WorkbenchEdge[];
  retrievedAtUtc: string;
} {
  const trace = raw.traceability;
  const nodes = trace.nodes.map(adaptTraceNode);
  const nodeIds = new Set(nodes.map((node) => node.id));
  const edges = trace.edges.map((edge) => {
    if (!nodeIds.has(edge.sourceNodeId) || !nodeIds.has(edge.targetNodeId)) {
      throw new ContractAdapterError(
        "Traceability edge references a node absent from the response.",
      );
    }
    return {
      source: edge.sourceNodeId,
      target: edge.targetNodeId,
      relationship: required(
        edge.relationship,
        "TraceabilityEdge.relationship",
      ),
    };
  });

  const complaintNode: WorkbenchNode = {
    id: `complaint:${raw.complaint.mcrh_name}`,
    type: "Complaint",
    label: raw.complaint.mcrh_name,
  };
  const graphNodes = [complaintNode, ...nodes];
  const graphEdges = [...edges];
  const serialNode = nodes.find((node) => node.type === "Serial");
  const itemNode = nodes.find((node) => node.type === "Item");
  if (serialNode ?? itemNode) {
    graphEdges.unshift({
      source: complaintNode.id,
      target: (serialNode ?? itemNode)!.id,
      relationship: "reported against",
    });
  }

  if (raw.investigation) {
    const investigationNode: WorkbenchNode = {
      id: `investigation:${raw.investigation.mcrh_name}`,
      type: "Investigation",
      label: raw.investigation.mcrh_name,
    };
    graphNodes.push(investigationNode);
    graphEdges.push({
      source: complaintNode.id,
      target: investigationNode.id,
      relationship: "investigated by",
    });
  }

  return {
    nodes: graphNodes,
    edges: graphEdges,
    retrievedAtUtc: isoDate(trace.retrievedAtUtc, "retrievedAtUtc"),
  };
}

function buildTimeline(raw: RawWorkbenchComplaint): TimelineEvent[] {
  const events: TimelineEvent[] = raw.integrationEvents.map((event) => ({
    id: event.mcrh_name,
    occurredAtUtc: isoDate(event.mcrh_occurredatutc, "mcrh_occurredatutc"),
    title: event.mcrh_eventtype,
    detail: event.mcrh_payloadsummary ?? "Integration event recorded.",
    state: labelForChoice(
      eventStateChoices,
      event.mcrh_state,
      "mcrh_integrationevent.mcrh_state",
    ),
    direction: labelForChoice(
      eventDirectionChoices,
      event.mcrh_direction,
      "mcrh_integrationevent.mcrh_direction",
    ),
  }));

  if (raw.investigation?.mcrh_startedatutc) {
    events.push({
      id: `${raw.investigation.mcrh_name}:started`,
      occurredAtUtc: isoDate(
        raw.investigation.mcrh_startedatutc,
        "mcrh_startedatutc",
      ),
      title: "Manufacturing investigation started",
      detail: raw.investigation.mcrh_name,
      state: labelForChoice(
        investigationStatusChoices,
        raw.investigation.mcrh_status,
        "mcrh_manufacturinginvestigation.mcrh_status",
      ),
    });
  }

  if (raw.batchSnapshot) {
    events.push({
      id: `${raw.batchSnapshot.mcrh_batchnumber}:snapshot`,
      occurredAtUtc: isoDate(
        raw.batchSnapshot.mcrh_snapshotretrievedatutc,
        "mcrh_batchsnapshot.mcrh_snapshotretrievedatutc",
      ),
      title: "Batch snapshot refreshed",
      detail: `${raw.batchSnapshot.mcrh_legalentity} · ${raw.batchSnapshot.mcrh_batchnumber}`,
      state: "Snapshot",
    });
  }

  return events.sort(
    (left, right) =>
      Date.parse(right.occurredAtUtc) - Date.parse(left.occurredAtUtc),
  );
}

export function adaptComplaintHeader(
  complaint: DataverseComplaintHeaderRecord,
): ComplaintHeader {
  return {
    reference: required(complaint.mcrh_name, "mcrh_qualitycomplaint.mcrh_name"),
    legalEntity: required(
      complaint.mcrh_legalentity,
      "mcrh_qualitycomplaint.mcrh_legalentity",
    ),
    itemNumber: required(
      complaint.mcrh_itemnumber,
      "mcrh_qualitycomplaint.mcrh_itemnumber",
    ),
    serialNumber: complaint.mcrh_serialnumber,
    batchNumber: complaint.mcrh_batchnumber,
    risk: labelForChoice(
      riskChoices,
      complaint.mcrh_calculatedrisk,
      "mcrh_qualitycomplaint.mcrh_calculatedrisk",
    ),
    lifecycle: labelForChoice(
      lifecycleChoices,
      complaint.mcrh_lifecycle,
      "mcrh_qualitycomplaint.mcrh_lifecycle",
    ),
    correlationId: required(
      complaint.mcrh_correlationid,
      "mcrh_qualitycomplaint.mcrh_correlationid",
    ),
    integrationState: labelForChoice(
      integrationChoices,
      complaint.mcrh_integrationstate,
      "mcrh_qualitycomplaint.mcrh_integrationstate",
    ),
    cachedClosure: {
      state: labelForChoice(
        closureChoices,
        complaint.mcrh_closurereadiness,
        "mcrh_qualitycomplaint.mcrh_closurereadiness",
      ),
      blockerCount: complaint.mcrh_blockercount,
      warningCount: complaint.mcrh_warningcount,
      evaluatedAtUtc:
        complaint.mcrh_closureevaluatedatutc === undefined
          ? undefined
          : isoDate(
              complaint.mcrh_closureevaluatedatutc,
              "mcrh_qualitycomplaint.mcrh_closureevaluatedatutc",
            ),
    },
  };
}

/** Adapts a synthetic fixture: the complaint header plus its related records. */
export function adaptWorkbenchComplaint(
  raw: RawWorkbenchComplaint,
): ComplaintWorkbenchItem {
  const complaint = raw.complaint;
  return {
    ...adaptComplaintHeader(complaint),
    detail: {
      description: required(
        complaint.mcrh_description,
        "mcrh_qualitycomplaint.mcrh_description",
      ),
      customerImpact: complaint.mcrh_customerimpact,
      rootCauseCategory: complaint.mcrh_rootcausecategory,
      rootCauseSummary: complaint.mcrh_rootcausesummary,
      product: raw.productSnapshot
        ? {
            name: raw.productSnapshot.mcrh_productname,
            family: raw.productSnapshot.mcrh_productfamily,
            snapshotRetrievedAtUtc: isoDate(
              raw.productSnapshot.mcrh_snapshotretrievedatutc,
              "mcrh_productsnapshot.mcrh_snapshotretrievedatutc",
            ),
          }
        : undefined,
      batch: raw.batchSnapshot
        ? {
            qualityStatus: labelForChoice(
              qualityStatusChoices,
              raw.batchSnapshot.mcrh_qualitystatus,
              "mcrh_batchsnapshot.mcrh_qualitystatus",
            ),
            productionOrderNumber: raw.batchSnapshot.mcrh_productionordernumber,
            manufacturingDate: raw.batchSnapshot.mcrh_manufacturingdate,
            salesOrderNumber: raw.batchSnapshot.mcrh_salesordernumber,
            customerAccountNumber: raw.batchSnapshot.mcrh_customeraccountnumber,
            snapshotRetrievedAtUtc: isoDate(
              raw.batchSnapshot.mcrh_snapshotretrievedatutc,
              "mcrh_batchsnapshot.mcrh_snapshotretrievedatutc",
            ),
          }
        : undefined,
      investigation: raw.investigation
        ? {
            name: raw.investigation.mcrh_name,
            status: labelForChoice(
              investigationStatusChoices,
              raw.investigation.mcrh_status,
              "mcrh_manufacturinginvestigation.mcrh_status",
            ),
            findings: raw.investigation.mcrh_findings,
            rootCauseConfirmed: raw.investigation.mcrh_rootcauseconfirmed,
            externalReference: raw.investigation.mcrh_externalfnoreference,
          }
        : undefined,
      closure: adaptClosureEvaluation(raw.closureEvaluation),
      graph: buildGraph(raw),
      timeline: buildTimeline(raw),
      integration: {
        requests: raw.integrationRequests.map((request) => ({
          name: request.mcrh_name,
          operation: labelForChoice(
            integrationOperationChoices,
            request.mcrh_operation,
            "mcrh_integrationrequest.mcrh_operation",
          ),
          state: labelForChoice(
            integrationChoices,
            request.mcrh_state,
            "mcrh_integrationrequest.mcrh_state",
          ),
          attempts: request.mcrh_attemptcount,
          lastAttemptAtUtc: request.mcrh_lastattemptatutc,
          completedAtUtc: request.mcrh_completedatutc,
        })),
        failures: raw.integrationFailures.map((failure) => ({
          name: failure.mcrh_name,
          category: labelForChoice(
            errorCategoryChoices,
            failure.mcrh_category,
            "mcrh_integrationfailure.mcrh_category",
          ),
          retryable: failure.mcrh_retryable,
          httpStatus: failure.mcrh_httpstatus,
          message: failure.mcrh_message,
          lastOccurredAtUtc: isoDate(
            failure.mcrh_lastoccurredatutc,
            "mcrh_integrationfailure.mcrh_lastoccurredatutc",
          ),
          resolved: failure.mcrh_resolved,
        })),
      },
    },
  };
}

export function adaptWorkbenchComplaints(
  records: RawWorkbenchComplaint[],
): ComplaintWorkbenchItem[] {
  return records.map(adaptWorkbenchComplaint);
}
