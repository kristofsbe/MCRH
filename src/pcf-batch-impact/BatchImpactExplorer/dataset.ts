import { type ChoiceValue, type ComplaintRow } from "./domain";

// Property-set names from the manifest. The view binds each one to the
// Quality Complaint column of the same name.
export const DATASET_COLUMNS = {
  reference: "mcrh_name",
  legalEntity: "mcrh_legalentity",
  itemNumber: "mcrh_itemnumber",
  batchNumber: "mcrh_batchnumber",
  calculatedRisk: "mcrh_calculatedrisk",
  lifecycle: "mcrh_lifecycle",
  customerImpact: "mcrh_customerimpact",
} as const;

// Dataverse reports a missing privilege as 0x80040220. The platform may pass it
// as a signed or an unsigned 32-bit number.
const PRIVILEGE_DENIED = 0x80040220;

export type DatasetState =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "permission" }
  | { kind: "error" }
  | { kind: "ready"; rows: ComplaintRow[] };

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

// The row id is the dataset's own record key, so the control can look the
// record up again to open it.
export function mapRecord(
  recordId: string,
  record: ComponentFramework.PropertyHelper.DataSetApi.EntityRecord,
): ComplaintRow {
  return {
    id: recordId,
    reference: readText(record, DATASET_COLUMNS.reference),
    legalEntity: readText(record, DATASET_COLUMNS.legalEntity),
    itemNumber: readText(record, DATASET_COLUMNS.itemNumber),
    batchNumber: readText(record, DATASET_COLUMNS.batchNumber),
    risk: readChoice(record, DATASET_COLUMNS.calculatedRisk),
    lifecycle: readChoice(record, DATASET_COLUMNS.lifecycle),
    customerImpact: readText(record, DATASET_COLUMNS.customerImpact),
  };
}

export function isPermissionError(message?: string, code?: number): boolean {
  if (code === 403) return true;
  if (code !== undefined && code >>> 0 === PRIVILEGE_DENIED) return true;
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

// Choice labels come from the platform's formatted value, which is already in
// the user's language. Without one the label stays empty and the view shows
// "Not available".
function readChoice(
  record: ComponentFramework.PropertyHelper.DataSetApi.EntityRecord,
  column: string,
): ChoiceValue {
  return {
    value: parseChoiceValue(record.getValue(column)),
    label: record.getFormattedValue(column)?.trim() ?? "",
  };
}

// The typings say a choice column's value is a number, but model-driven apps
// pass it as a numeric string ("100000003"). Accept both.
export function parseChoiceValue(raw: unknown): number | null {
  if (typeof raw === "number") return Number.isInteger(raw) ? raw : null;
  if (typeof raw === "string" && /^-?\d+$/.test(raw.trim())) {
    return Number.parseInt(raw.trim(), 10);
  }
  return null;
}
