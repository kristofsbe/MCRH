import { describe, expect, it } from "vitest";
import {
  DATASET_COLUMNS,
  isPermissionError,
  mapRecord,
  readDataset,
} from "../BatchImpactExplorer/dataset";

type RecordValue = ReturnType<
  ComponentFramework.PropertyHelper.DataSetApi.EntityRecord["getValue"]
>;
type RecordValues = Record<string, RecordValue>;

function entityRecord(
  values: RecordValues,
  formatted: Record<string, string> = {},
  id = "{11111111-1111-4111-8111-111111111111}",
): ComponentFramework.PropertyHelper.DataSetApi.EntityRecord {
  return {
    getRecordId: () => id,
    getValue: (column: string) => values[column] ?? null,
    getFormattedValue: (column: string) => formatted[column] ?? "",
  } as unknown as ComponentFramework.PropertyHelper.DataSetApi.EntityRecord;
}

function dataset(
  overrides: Partial<ComponentFramework.PropertyTypes.DataSet> & {
    errorCode?: number;
  } = {},
): ComponentFramework.PropertyTypes.DataSet {
  return {
    loading: false,
    error: false,
    errorMessage: "",
    sortedRecordIds: [],
    records: {},
    paging: { hasNextPage: false },
    ...overrides,
  } as unknown as ComponentFramework.PropertyTypes.DataSet;
}

describe("canonical dataset adapter", () => {
  it("maps canonical Quality Complaint, product, batch and investigation columns", () => {
    const record = entityRecord(
      {
        [DATASET_COLUMNS.reference]: "QC-SYNTH-0001",
        [DATASET_COLUMNS.legalEntity]: "BE01",
        [DATASET_COLUMNS.itemNumber]: "PUMP-MX400",
        [DATASET_COLUMNS.productName]: "MX400 Industrial Pump",
        [DATASET_COLUMNS.batchNumber]: "BATCH-260421",
        [DATASET_COLUMNS.batchQualityStatus]: 100000001,
        [DATASET_COLUMNS.calculatedRisk]: 100000003,
        [DATASET_COLUMNS.lifecycle]: 100000003,
        [DATASET_COLUMNS.customerImpact]: "Synthetic production delay",
        [DATASET_COLUMNS.investigationStatus]: 100000001,
      },
      {
        [DATASET_COLUMNS.batchQualityStatus]: "On hold",
        [DATASET_COLUMNS.calculatedRisk]: "Critical",
        [DATASET_COLUMNS.lifecycle]: "Investigation",
        [DATASET_COLUMNS.investigationStatus]: "In progress",
      },
    );
    expect(mapRecord("fallback", record)).toEqual({
      id: "{11111111-1111-4111-8111-111111111111}",
      reference: "QC-SYNTH-0001",
      legalEntity: "BE01",
      itemNumber: "PUMP-MX400",
      productName: "MX400 Industrial Pump",
      batchNumber: "BATCH-260421",
      batchQualityStatus: { value: 100000001, label: "On hold" },
      risk: { value: 100000003, label: "Critical" },
      lifecycle: { value: 100000003, label: "Investigation" },
      customerImpact: "Synthetic production delay",
      investigationStatus: { value: 100000001, label: "In progress" },
    });
  });

  it("falls back to known choice values and empty optional fields", () => {
    const record = entityRecord({
      [DATASET_COLUMNS.reference]: "QC-SYNTH-0002",
      [DATASET_COLUMNS.calculatedRisk]: 100000000,
      [DATASET_COLUMNS.lifecycle]: 100000007,
      [DATASET_COLUMNS.batchQualityStatus]: 100000002,
      [DATASET_COLUMNS.investigationStatus]: 100000002,
    });
    expect(mapRecord("fallback", record)).toMatchObject({
      reference: "QC-SYNTH-0002",
      productName: "",
      risk: { value: 100000000, label: "Low" },
      lifecycle: { value: 100000007, label: "Closed" },
      batchQualityStatus: { value: 100000002, label: "Investigation required" },
      investigationStatus: { value: 100000002, label: "Completed" },
    });
  });

  it("reports loading, empty, permission, error and ready states", () => {
    expect(readDataset(dataset({ loading: true }))).toEqual({
      kind: "loading",
    });
    expect(readDataset(dataset())).toEqual({ kind: "empty" });
    expect(
      readDataset(
        dataset({ error: true, errorMessage: "Missing read privilege" }),
      ),
    ).toEqual({ kind: "permission" });
    const technicalMessage = "FetchXML failed at INTERNAL-NODE-42";
    const errorState = readDataset(
      dataset({ error: true, errorMessage: technicalMessage }),
    );
    expect(errorState).toEqual({ kind: "error" });
    expect(JSON.stringify(errorState)).not.toContain(technicalMessage);

    const record = entityRecord({
      [DATASET_COLUMNS.reference]: "QC-SYNTH-0003",
    });
    const ready = readDataset(
      dataset({
        sortedRecordIds: ["record-3", "missing"],
        records: { "record-3": record },
      }),
    );
    expect(ready.kind).toBe("ready");
    if (ready.kind === "ready") expect(ready.rows).toHaveLength(1);
  });

  it("recognizes permission signals without misclassifying unrelated errors", () => {
    expect(isPermissionError(undefined, 403)).toBe(true);
    expect(isPermissionError(undefined, 0x80040220)).toBe(true);
    expect(isPermissionError("Forbidden by role")).toBe(true);
    expect(isPermissionError("Network unavailable", 500)).toBe(false);
  });
});
