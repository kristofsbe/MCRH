import type {
  ClosureReadiness,
  ComplaintLifecycle,
  ErrorCategory,
  EventDirection,
  EventState,
  IntegrationOperation,
  IntegrationState,
  InvestigationStatus,
  QualityStatus,
  RiskLevel,
  TraceabilityNodeType,
} from "./contracts";

export interface Reason {
  code: string;
  message: string;
}

export interface ClosureEvaluation {
  readyForClosure: boolean;
  state: ClosureReadiness;
  riskLevel: RiskLevel;
  blockers: Reason[];
  warnings: Reason[];
  evaluatedAtUtc: string;
  evaluationVersion: string;
}

export type WorkbenchNodeType =
  TraceabilityNodeType | "Complaint" | "Investigation";

export interface WorkbenchNode {
  id: string;
  type: WorkbenchNodeType;
  label: string;
}

export interface WorkbenchEdge {
  source: string;
  target: string;
  relationship: string;
}

export interface TimelineEvent {
  id: string;
  occurredAtUtc: string;
  title: string;
  detail: string;
  state: EventState | InvestigationStatus | "Created" | "Snapshot";
  direction?: EventDirection;
}

export interface IntegrationRequest {
  name: string;
  operation: IntegrationOperation;
  state: IntegrationState;
  attempts: number;
  lastAttemptAtUtc?: string;
  completedAtUtc?: string;
}

export interface IntegrationFailure {
  name: string;
  category: ErrorCategory;
  retryable: boolean;
  httpStatus?: number;
  message: string;
  lastOccurredAtUtc: string;
  resolved: boolean;
}

/** Columns of the Quality Complaint row itself; available in every data mode. */
export interface ComplaintHeader {
  reference: string;
  legalEntity: string;
  itemNumber: string;
  serialNumber?: string;
  batchNumber?: string;
  risk: RiskLevel;
  lifecycle: ComplaintLifecycle;
  correlationId: string;
  integrationState: IntegrationState;
  /** Closure readiness as last cached on the complaint row. */
  cachedClosure: {
    state: ClosureReadiness;
    blockerCount?: number;
    warningCount?: number;
    evaluatedAtUtc?: string;
  };
}

/** Related records and narratives; only the synthetic fixtures provide them. */
export interface ComplaintDetail {
  description: string;
  customerImpact?: string;
  rootCauseCategory?: string;
  rootCauseSummary?: string;
  product?: {
    name: string;
    family?: string;
    snapshotRetrievedAtUtc: string;
  };
  batch?: {
    qualityStatus: QualityStatus;
    productionOrderNumber?: string;
    manufacturingDate?: string;
    salesOrderNumber?: string;
    customerAccountNumber?: string;
    snapshotRetrievedAtUtc: string;
  };
  investigation?: {
    name: string;
    status: InvestigationStatus;
    findings?: string;
    rootCauseConfirmed: boolean;
    externalReference?: string;
  };
  closure: ClosureEvaluation;
  graph: {
    nodes: WorkbenchNode[];
    edges: WorkbenchEdge[];
    retrievedAtUtc: string;
  };
  timeline: TimelineEvent[];
  integration: {
    requests: IntegrationRequest[];
    failures: IntegrationFailure[];
  };
}

export interface ComplaintWorkbenchItem extends ComplaintHeader {
  detail?: ComplaintDetail;
}

export type DemoState = "ready" | "empty" | "error" | "permission" | "offline";

export interface WorkbenchLoadResult {
  complaints: ComplaintWorkbenchItem[];
  stale: boolean;
  notice?: string;
}

export type WorkbenchLoadErrorKind = "error" | "permission";

export class WorkbenchLoadError extends Error {
  constructor(
    readonly kind: WorkbenchLoadErrorKind,
    message: string,
  ) {
    super(message);
    this.name = "WorkbenchLoadError";
  }
}
