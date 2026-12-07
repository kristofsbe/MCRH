import { describe, expect, it } from "vitest";
import {
  DATASET_COLUMNS,
  isPermissionError,
  mapRecord,
  parseChoiceValue,
  readDataset,
} from "../BatchImpactExplorer/dataset";

type RecordValue = ReturnType<
  ComponentFramework.PropertyHelper.DataSetApi.EntityRecord["getValue"]
>;
type RecordValues = Record<string, RecordValue>;

function entityRecord(
  values: RecordValues,
  formatted: Record<string, string> = {},
): ComponentFramework.PropertyHelper.DataSetApi.EntityRecord {
  return {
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
  it("maps the bound Quality Complaint columns and keys the row by dataset id", () => {
    const record = entityRecord(
      {
        [DATASET_COLUMNS.reference]: "QC-SYNTH-0001",
        [DATASET_COLUMNS.legalEntity]: "BE01",
        [DATASET_COLUMNS.itemNumber]: "PUMP-MX400",
        [DATASET_COLUMNS.batchNumber]: "BATCH-260421",
        [DATASET_COLUMNS.calculatedRisk]: 100000003,
        [DATASET_COLUMNS.lifecycle]: 100000003,
        [DATASET_COLUMNS.customerImpact]: "Synthetic production delay",
      },
      {
        [DATASET_COLUMNS.calculatedRisk]: "Critical",
        [DATASET_COLUMNS.lifecycle]: "Investigation",
      },
    );
    expect(mapRecord("record-1", record)).toEqual({
      id: "record-1",
      reference: "QC-SYNTH-0001",
      legalEntity: "BE01",
      itemNumber: "PUMP-MX400",
      batchNumber: "BATCH-260421",
      risk: { value: 100000003, label: "Critical" },
      lifecycle: { value: 100000003, label: "Investigation" },
      customerImpact: "Synthetic production delay",
    });
  });

  it("reads choice values that the model-driven runtime passes as numeric strings", () => {
    const record = entityRecord(
      {
        [DATASET_COLUMNS.reference]: "QC-SYNTH-0003",
        [DATASET_COLUMNS.calculatedRisk]: "100000003",
        [DATASET_COLUMNS.lifecycle]: " 100000007 ",
      },
      {
        [DATASET_COLUMNS.calculatedRisk]: "Critical",
        [DATASET_COLUMNS.lifecycle]: "Closed",
      },
    );
    expect(mapRecord("record-3", record)).toMatchObject({
      risk: { value: 100000003, label: "Critical" },
      lifecycle: { value: 100000007, label: "Closed" },
    });
  });

  it("leaves choice labels empty when the platform gives no formatted value", () => {
    const record = entityRecord({
      [DATASET_COLUMNS.reference]: "QC-SYNTH-0002",
      [DATASET_COLUMNS.calculatedRisk]: 100000000,
      [DATASET_COLUMNS.lifecycle]: "not-a-number",
    });
    expect(mapRecord("record-2", record)).toMatchObject({
      reference: "QC-SYNTH-0002",
      customerImpact: "",
      risk: { value: 100000000, label: "" },
      lifecycle: { value: null, label: "" },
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
    // The same code as a signed 32-bit integer.
    expect(isPermissionError(undefined, -2147220960)).toBe(true);
    expect(isPermissionError("Forbidden by role")).toBe(true);
    expect(isPermissionError("Network unavailable", 500)).toBe(false);
  });
});

describe("parseChoiceValue", () => {
  it.each([
    [100000002, 100000002],
    ["100000002", 100000002],
    ["-1", -1],
    [1.5, null],
    ["", null],
    ["12abc", null],
    [null, null],
    [{ value: 1 }, null],
  ])("parses %j as %j", (raw, expected) => {
    expect(parseChoiceValue(raw)).toBe(expected);
  });
});
