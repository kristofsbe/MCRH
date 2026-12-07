export const QUALITY_COMPLAINT_TABLE = "mcrh_qualitycomplaint";

export const RISK_VALUES = {
  Low: 100000000,
  Medium: 100000001,
  High: 100000002,
  Critical: 100000003,
} as const;

export const LIFECYCLE_VALUES = {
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

export type RiskName = keyof typeof RISK_VALUES;
export type Segment = "all" | "open" | "critical" | "criticalOpen";
export type SortDirection = "asc" | "desc";
export type SortField =
  "reference" | "productBatch" | "risk" | "status" | "impact";
export type ViewMode = "table" | "list";

export interface ChoiceValue {
  value: number | null;
  label: string;
}

export interface ComplaintRow {
  id: string;
  reference: string;
  legalEntity: string;
  itemNumber: string;
  productName: string;
  batchNumber: string;
  batchQualityStatus: ChoiceValue;
  risk: ChoiceValue;
  lifecycle: ChoiceValue;
  customerImpact: string;
  investigationStatus: ChoiceValue;
}

export interface ExplorerState {
  search: string;
  segment: Segment;
  risk: "all" | RiskName;
  sortField: SortField;
  sortDirection: SortDirection;
  viewMode: ViewMode;
}

export interface SummaryMetrics {
  total: number;
  open: number;
  critical: number;
  criticalOpen: number;
  batches: number;
}

export interface BatchGroup {
  key: string;
  legalEntity: string;
  itemNumber: string;
  productName: string;
  batchNumber: string;
  total: number;
  open: number;
  critical: number;
  risks: Record<RiskName, number>;
}

export interface ExplorerViewModel {
  rows: ComplaintRow[];
  groups: BatchGroup[];
  summary: SummaryMetrics;
  totalRows: number;
}

export const DEFAULT_STATE: ExplorerState = {
  search: "",
  segment: "all",
  risk: "all",
  sortField: "risk",
  sortDirection: "desc",
  viewMode: "table",
};

const collator = new Intl.Collator(undefined, {
  numeric: true,
  sensitivity: "base",
});

export function isComplaintOpen(row: ComplaintRow): boolean {
  if (row.lifecycle.value !== null) {
    return (
      row.lifecycle.value !== LIFECYCLE_VALUES.Closed &&
      row.lifecycle.value !== LIFECYCLE_VALUES.Cancelled
    );
  }

  const normalized = row.lifecycle.label.toLocaleLowerCase();
  return normalized !== "closed" && normalized !== "cancelled";
}

export function isCritical(row: ComplaintRow): boolean {
  return (
    row.risk.value === RISK_VALUES.Critical ||
    row.risk.label.toLocaleLowerCase() === "critical"
  );
}

export function riskName(row: ComplaintRow): RiskName | null {
  const match = Object.entries(RISK_VALUES).find(
    ([, value]) => value === row.risk.value,
  );
  if (match) {
    return match[0] as RiskName;
  }

  const normalized = row.risk.label.toLocaleLowerCase();
  return (
    (Object.keys(RISK_VALUES) as RiskName[]).find(
      (name) => name.toLocaleLowerCase() === normalized,
    ) ?? null
  );
}

export function summarize(rows: ComplaintRow[]): SummaryMetrics {
  return {
    total: rows.length,
    open: rows.filter(isComplaintOpen).length,
    critical: rows.filter(isCritical).length,
    criticalOpen: rows.filter((row) => isCritical(row) && isComplaintOpen(row))
      .length,
    batches: new Set(rows.map(batchKey)).size,
  };
}

export function groupByBatch(rows: ComplaintRow[]): BatchGroup[] {
  const groups = new Map<string, BatchGroup>();

  for (const row of rows) {
    const key = batchKey(row);
    const existing = groups.get(key) ?? {
      key,
      legalEntity: row.legalEntity,
      itemNumber: row.itemNumber,
      productName: row.productName,
      batchNumber: row.batchNumber,
      total: 0,
      open: 0,
      critical: 0,
      risks: { Low: 0, Medium: 0, High: 0, Critical: 0 },
    };

    existing.total += 1;
    existing.open += isComplaintOpen(row) ? 1 : 0;
    existing.critical += isCritical(row) ? 1 : 0;
    const name = riskName(row);
    if (name) {
      existing.risks[name] += 1;
    }
    groups.set(key, existing);
  }

  return [...groups.values()].sort(
    (left, right) =>
      right.critical - left.critical ||
      right.open - left.open ||
      right.total - left.total ||
      collator.compare(left.key, right.key),
  );
}

export function filterAndSort(
  rows: ComplaintRow[],
  state: ExplorerState,
): ComplaintRow[] {
  const query = state.search.trim().toLocaleLowerCase();
  const filtered = rows.filter((row) => {
    if (state.segment === "open" && !isComplaintOpen(row)) return false;
    if (state.segment === "critical" && !isCritical(row)) return false;
    if (
      state.segment === "criticalOpen" &&
      !(isCritical(row) && isComplaintOpen(row))
    ) {
      return false;
    }
    if (state.risk !== "all" && riskName(row) !== state.risk) return false;
    if (!query) return true;

    return searchableValues(row).some((value) =>
      value.toLocaleLowerCase().includes(query),
    );
  });

  return [...filtered].sort((left, right) => {
    const direction = state.sortDirection === "asc" ? 1 : -1;
    const result = compareRows(left, right, state.sortField);
    return (
      (result || collator.compare(left.reference, right.reference)) * direction
    );
  });
}

export function deriveExplorerView(
  rows: ComplaintRow[],
  state: ExplorerState,
): ExplorerViewModel {
  const filtered = filterAndSort(rows, state);
  return {
    rows: filtered,
    groups: groupByBatch(filtered),
    summary: summarize(filtered),
    totalRows: rows.length,
  };
}

export function restoreState(value: unknown): ExplorerState {
  const candidate: Partial<ExplorerState> = isDictionary(value) ? value : {};
  return {
    search:
      typeof candidate.search === "string"
        ? candidate.search
        : DEFAULT_STATE.search,
    segment: isOneOf(candidate.segment, [
      "all",
      "open",
      "critical",
      "criticalOpen",
    ])
      ? candidate.segment
      : DEFAULT_STATE.segment,
    risk: isOneOf(candidate.risk, ["all", "Low", "Medium", "High", "Critical"])
      ? candidate.risk
      : DEFAULT_STATE.risk,
    sortField: isOneOf(candidate.sortField, [
      "reference",
      "productBatch",
      "risk",
      "status",
      "impact",
    ])
      ? candidate.sortField
      : DEFAULT_STATE.sortField,
    sortDirection: isOneOf(candidate.sortDirection, ["asc", "desc"])
      ? candidate.sortDirection
      : DEFAULT_STATE.sortDirection,
    viewMode: isOneOf(candidate.viewMode, ["table", "list"])
      ? candidate.viewMode
      : DEFAULT_STATE.viewMode,
  };
}

function batchKey(row: ComplaintRow): string {
  return `${row.legalEntity}|${row.itemNumber}|${row.batchNumber}`;
}

function searchableValues(row: ComplaintRow): string[] {
  return [
    row.reference,
    row.legalEntity,
    row.itemNumber,
    row.productName,
    row.batchNumber,
    row.batchQualityStatus.label,
    row.risk.label,
    row.lifecycle.label,
    row.customerImpact,
    row.investigationStatus.label,
  ];
}

function compareRows(
  left: ComplaintRow,
  right: ComplaintRow,
  field: SortField,
): number {
  switch (field) {
    case "reference":
      return collator.compare(left.reference, right.reference);
    case "productBatch":
      return collator.compare(
        `${left.itemNumber}|${left.batchNumber}`,
        `${right.itemNumber}|${right.batchNumber}`,
      );
    case "risk":
      return (left.risk.value ?? -1) - (right.risk.value ?? -1);
    case "status":
      return (left.lifecycle.value ?? -1) - (right.lifecycle.value ?? -1);
    case "impact":
      return collator.compare(left.customerImpact, right.customerImpact);
  }
}

function isOneOf<T extends string>(
  value: unknown,
  values: readonly T[],
): value is T {
  return typeof value === "string" && values.includes(value as T);
}

function isDictionary(value: unknown): value is Partial<ExplorerState> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}
