import { describe, expect, it } from "vitest";
import {
  DEFAULT_STATE,
  deriveExplorerView,
  filterAndSort,
  groupByBatch,
  isComplaintOpen,
  isCritical,
  restoreState,
  summarize,
  type ComplaintRow,
} from "../BatchImpactExplorer/domain";
import { SYNTHETIC_COMPLAINTS_100 } from "./fixtures/complaints";

describe("deterministic 100-row synthetic fixture", () => {
  it("contains exactly 100 unique, synthetic complaints and the named batch scenario", () => {
    expect(SYNTHETIC_COMPLAINTS_100).toHaveLength(100);
    expect(new Set(SYNTHETIC_COMPLAINTS_100.map((row) => row.id)).size).toBe(
      100,
    );
    expect(
      new Set(SYNTHETIC_COMPLAINTS_100.map((row) => row.reference)).size,
    ).toBe(100);
    expect(SYNTHETIC_COMPLAINTS_100).toContainEqual(
      expect.objectContaining({
        reference: "QC-DEMO-BATCH",
        legalEntity: "NL01",
        itemNumber: "PUMP-MX400",
        batchNumber: "BATCH-260421",
      }),
    );
    expect(
      SYNTHETIC_COMPLAINTS_100.every((row) =>
        row.customerImpact.includes("Synthetic"),
      ),
    ).toBe(true);
  });

  it("produces exact total, open, critical and batch counts", () => {
    expect(summarize(SYNTHETIC_COMPLAINTS_100)).toEqual({
      total: 100,
      open: 80,
      critical: 10,
      criticalOpen: 8,
      batches: 10,
    });
  });

  it("groups the named batch into the expected critical/open segment", () => {
    const namedBatch = groupByBatch(SYNTHETIC_COMPLAINTS_100).find(
      (group) => group.batchNumber === "BATCH-260421",
    );
    expect(namedBatch).toMatchObject({
      legalEntity: "NL01",
      itemNumber: "PUMP-MX400",
      total: 10,
      open: 8,
      critical: 10,
      risks: { Low: 0, Medium: 0, High: 0, Critical: 10 },
    });
  });
});

describe("filtering, sorting and grouped metrics", () => {
  it.each([
    ["open", 80],
    ["critical", 10],
    ["criticalOpen", 8],
  ] as const)("filters the %s segment", (segment, count) => {
    expect(
      filterAndSort(SYNTHETIC_COMPLAINTS_100, { ...DEFAULT_STATE, segment }),
    ).toHaveLength(count);
  });

  it("filters risk and searches all product/batch/impact fields", () => {
    expect(
      filterAndSort(SYNTHETIC_COMPLAINTS_100, {
        ...DEFAULT_STATE,
        risk: "High",
      }),
    ).toHaveLength(20);
    expect(
      filterAndSort(SYNTHETIC_COMPLAINTS_100, {
        ...DEFAULT_STATE,
        search: "batch-260421",
      }),
    ).toHaveLength(10);
    expect(
      filterAndSort(SYNTHETIC_COMPLAINTS_100, {
        ...DEFAULT_STATE,
        search: "QC-DEMO-BATCH",
      }),
    ).toHaveLength(1);
  });

  it("sorts by every supported field and direction", () => {
    const fields = [
      "reference",
      "productBatch",
      "risk",
      "status",
      "impact",
    ] as const;
    for (const sortField of fields) {
      const ascending = filterAndSort(SYNTHETIC_COMPLAINTS_100, {
        ...DEFAULT_STATE,
        sortField,
        sortDirection: "asc",
      });
      const descending = filterAndSort(SYNTHETIC_COMPLAINTS_100, {
        ...DEFAULT_STATE,
        sortField,
        sortDirection: "desc",
      });
      expect(ascending[0]?.reference).toBe(descending.at(-1)?.reference);
    }
  });

  it("derives filtered metrics and preserves the unfiltered total", () => {
    const view = deriveExplorerView(SYNTHETIC_COMPLAINTS_100, {
      ...DEFAULT_STATE,
      segment: "criticalOpen",
    });
    expect(view.totalRows).toBe(100);
    expect(view.summary).toMatchObject({
      total: 8,
      open: 8,
      critical: 8,
      criticalOpen: 8,
    });
  });
});

describe("choice and state fallbacks", () => {
  it("uses formatted choice labels when numeric values are unavailable", () => {
    const row: ComplaintRow = {
      ...SYNTHETIC_COMPLAINTS_100[0]!,
      risk: { value: null, label: "Critical" },
      lifecycle: { value: null, label: "Reported" },
    };
    expect(isCritical(row)).toBe(true);
    expect(isComplaintOpen(row)).toBe(true);
  });

  it("restores valid persisted state and rejects invalid values", () => {
    expect(
      restoreState({
        search: "pump",
        segment: "criticalOpen",
        risk: "Critical",
        sortField: "reference",
        sortDirection: "asc",
        viewMode: "list",
      }),
    ).toEqual({
      search: "pump",
      segment: "criticalOpen",
      risk: "Critical",
      sortField: "reference",
      sortDirection: "asc",
      viewMode: "list",
    });
    expect(restoreState({ segment: "invented", sortField: 5 })).toEqual(
      DEFAULT_STATE,
    );
  });

  it.each([undefined, null, "malformed", 42, true, [], ["search"]])(
    "restores a fresh default state from malformed runtime state %j",
    (runtimeState) => {
      const restored = restoreState(runtimeState);
      expect(restored).toEqual(DEFAULT_STATE);
      expect(restored).not.toBe(DEFAULT_STATE);
    },
  );

  it("restores a fresh default state from an empty dictionary", () => {
    const first = restoreState({});
    const second = restoreState({});
    expect(first).toEqual(DEFAULT_STATE);
    expect(second).toEqual(DEFAULT_STATE);
    expect(first).not.toBe(second);
  });
});
