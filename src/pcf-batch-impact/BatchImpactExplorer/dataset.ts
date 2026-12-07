import {
  type ChoiceValue,
  type ComplaintRow,
  LIFECYCLE_VALUES,
  RISK_VALUES,
} from "./domain";

export const DATASET_COLUMNS = {
  reference: "mcrh_name",
  legalEntity: "mcrh_legalentity",
  itemNumber: "mcrh_itemnumber",
  productName: "mcrh_productname",
  batchNumber: "mcrh_batchnumber",
  batchQualityStatus: "mcrh_qualitystatus",
  calculatedRisk: "mcrh_calculatedrisk",
  lifecycle: "mcrh_lifecycle",
  customerImpact: "mcrh_customerimpact",
  investigationStatus: "mcrh_status",
} as const;

export type DatasetState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "permission" }
  | { kind: "error" }
  | { kind: "ready"; rows: ComplaintRow[] };

const riskLabels = invertChoices(RISK_VALUES);
const lifecycleLabels = invertChoices(LIFECYCLE_VALUES);
const investigationLabels = new Map<number, string>([
  [100000000, "Not started"],
  [100000001, "In progress"],
  [100000002, "Completed"],
  [100000003, "Cancelled"],
]);
const qualityLabels = new Map<number, string>([
  [100000000, "Available"],
  [100000001, "On hold"],
  [100000002, "Investigation required"],
  [100000003, "Released"],
]);

export function readDataset(
  dataset: ComponentFramework.PropertyTypes.DataSet,
): DatasetState {
  if (dataset.loading) return { kind: "loading" };

  if (dataset.error) {
    const errorCode = (
      dataset as ComponentFramework.PropertyTypes.DataSet & {
        errorCode?: number;
      }
    ).errorCode;
    return isPermissionError(dataset.errorMessage, errorCode)
      ? { kind: "permission" }
      : { kind: "error" };
  }

  const rows = dataset.sortedRecordIds.flatMap((recordId) => {
    const record = dataset.records[recordId];
    return record ? [mapRecord(recordId, record)] : [];
  });

  return rows.length === 0 ? { kind: "empty" } : { kind: "ready", rows };
}

export function mapRecord(
  recordId: string,
  record: ComponentFramework.PropertyHelper.DataSetApi.EntityRecord,
): ComplaintRow {
  return {
    id: record.getRecordId() || recordId,
    reference: readText(record, DATASET_COLUMNS.reference),
    legalEntity: readText(record, DATASET_COLUMNS.legalEntity),
    itemNumber: readText(record, DATASET_COLUMNS.itemNumber),
    productName: readText(record, DATASET_COLUMNS.productName),
    batchNumber: readText(record, DATASET_COLUMNS.batchNumber),
    batchQualityStatus: readChoice(
      record,
      DATASET_COLUMNS.batchQualityStatus,
      qualityLabels,
    ),
    risk: readChoice(record, DATASET_COLUMNS.calculatedRisk, riskLabels),
    lifecycle: readChoice(record, DATASET_COLUMNS.lifecycle, lifecycleLabels),
    customerImpact: readText(record, DATASET_COLUMNS.customerImpact),
    investigationStatus: readChoice(
      record,
      DATASET_COLUMNS.investigationStatus,
      investigationLabels,
    ),
  };
}

export function isPermissionError(message?: string, code?: number): boolean {
  if (code === 0x80040220 || code === 403) return true;
  const normalized = message?.toLocaleLowerCase() ?? "";
  return [
    "permission",
    "privilege",
    "access denied",
    "forbidden",
    "not authorized",
  ].some((term) => normalized.includes(term));
}

function readText(
  record: ComponentFramework.PropertyHelper.DataSetApi.EntityRecord,
  column: string,
): string {
  const formatted = record.getFormattedValue(column)?.trim();
  if (formatted) return formatted;

  const raw = record.getValue(column);
  return raw === null || raw === undefined ? "" : String(raw).trim();
}

function readChoice(
  record: ComponentFramework.PropertyHelper.DataSetApi.EntityRecord,
  column: string,
  labels: ReadonlyMap<number, string>,
): ChoiceValue {
  const raw = record.getValue(column);
  const value = typeof raw === "number" ? raw : null;
  const formatted = record.getFormattedValue(column)?.trim();
  return {
    value,
    label:
      formatted || (value === null ? "" : (labels.get(value) ?? String(value))),
  };
}

function invertChoices<T extends Record<string, number>>(
  choices: T,
): Map<number, string> {
  return new Map(
    Object.entries(choices).map(([label, value]) => [value, label]),
  );
}
