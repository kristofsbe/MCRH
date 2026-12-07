import { beforeEach, describe, expect, it, vi } from "vitest";
import { BatchImpactExplorer } from "../BatchImpactExplorer";
import {
  DATASET_PAGE_SIZE,
  MAX_LOADED_ROWS,
} from "../BatchImpactExplorer/paging";
import { DATASET_COLUMNS } from "../BatchImpactExplorer/dataset";
import { type IInputs } from "../BatchImpactExplorer/generated/ManifestTypes";
import { interpolateResource } from "../BatchImpactExplorer/i18n";
import { resxResources, STRINGS } from "./resources";

type Context = ComponentFramework.Context<IInputs>;
type EntityRecord = ComponentFramework.PropertyHelper.DataSetApi.EntityRecord;

interface FakeDataset {
  loading: boolean;
  error: boolean;
  errorMessage: string;
  sortedRecordIds: string[];
  records: Record<string, EntityRecord>;
  paging: {
    hasNextPage: boolean;
    setPageSize: ReturnType<typeof vi.fn>;
    reset: ReturnType<typeof vi.fn>;
    loadNextPage: ReturnType<typeof vi.fn>;
  };
  openDatasetItem: ReturnType<typeof vi.fn>;
}

describe("BatchImpactExplorer control", () => {
  let container: HTMLDivElement;
  let dataset: FakeDataset;
  let setControlState: ReturnType<typeof vi.fn>;
  let context: Context;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
    setControlState = vi.fn();
    dataset = createDataset(3);
    context = createContext(dataset);
  });

  it("sets the page size and reloads from page 1 on init", () => {
    start();
    expect(dataset.paging.setPageSize).toHaveBeenCalledWith(DATASET_PAGE_SIZE);
    expect(dataset.paging.reset).toHaveBeenCalledOnce();
  });

  it("loads every page before the notice disappears", () => {
    dataset.paging.hasNextPage = true;
    const control = start();
    expect(dataset.paging.loadNextPage).toHaveBeenCalledOnce();
    expect(notice()).toBe(STRINGS.pagingLoading);

    // A second updateView before the page arrives must not ask again.
    control.updateView(context);
    expect(dataset.paging.loadNextPage).toHaveBeenCalledOnce();

    // The platform loads the page, then delivers it in a later updateView.
    dataset.loading = true;
    control.updateView(context);
    addRecords(dataset, 3);
    dataset.loading = false;
    control.updateView(context);
    expect(dataset.paging.loadNextPage).toHaveBeenCalledTimes(2);

    addRecords(dataset, 3);
    dataset.paging.hasNextPage = false;
    control.updateView(context);
    expect(dataset.paging.loadNextPage).toHaveBeenCalledTimes(2);
    expect(notice()).toBe("");
    expect(metric(0)).toBe("9");
  });

  // Renders the full 20,000-row limit, which takes several seconds on CI runners.
  it(
    "stops at the row limit and says the metrics are capped",
    { timeout: 60_000 },
    () => {
      dataset = createDataset(MAX_LOADED_ROWS);
      dataset.paging.hasNextPage = true;
      context = createContext(dataset);
      start();
      expect(dataset.paging.loadNextPage).not.toHaveBeenCalled();
      expect(notice()).toBe(
        interpolateResource(
          STRINGS.pagingCapped,
          MAX_LOADED_ROWS.toLocaleString(),
        ),
      );
    },
  );

  it("does not request pages while the dataset reports an error", () => {
    dataset.paging.hasNextPage = true;
    dataset.error = true;
    start();
    expect(dataset.paging.loadNextPage).not.toHaveBeenCalled();
  });

  it("opens a record through the dataset so the grid's open command runs", () => {
    start();
    container.querySelector<HTMLButtonElement>(".mcrh-link")!.click();
    const opened = dataset.openDatasetItem.mock.calls[0]![0] as {
      id: { guid: string };
    };
    expect(opened.id.guid).toMatch(/^00000000-0000-4000-8000-/);
  });

  it("persists state and keeps focus on a sort header after sorting", () => {
    start();
    const reference = sortButton(STRINGS.columnReference);
    reference.focus();
    reference.click();
    expect(setControlState).toHaveBeenCalledWith(
      expect.objectContaining({ sortField: "reference", sortDirection: "asc" }),
    );
    const active = document.activeElement as HTMLElement;
    expect(active).not.toBe(reference);
    expect(active.dataset.focusKey).toBe("sort-reference");
    expect(active.querySelector(".mcrh-sort__marker")?.textContent).toBe("↑");
  });

  it("keeps focus on the layout toggle after switching layout", () => {
    start();
    const list = container.querySelectorAll<HTMLButtonElement>(
      ".mcrh-button--toggle",
    )[1]!;
    list.focus();
    list.click();
    expect(container.querySelector(".mcrh-list")).not.toBeNull();
    expect(document.activeElement).toBe(list);
    expect(list.getAttribute("aria-pressed")).toBe("true");
  });

  it("runs two instances side by side without sharing ids or state", () => {
    const secondContainer = document.createElement("div");
    document.body.append(secondContainer);
    start();
    const second = new BatchImpactExplorer();
    const secondContext = createContext(createDataset(2));
    second.init(secondContext, vi.fn(), {}, secondContainer);
    second.updateView(secondContext);

    const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    const titleId = secondContainer
      .querySelector("section")!
      .getAttribute("aria-labelledby")!;
    expect(secondContainer.contains(document.getElementById(titleId))).toBe(
      true,
    );
    expect(metric(0)).toBe("3");
    expect(
      secondContainer.querySelector(".mcrh-metric strong")?.textContent,
    ).toBe("2");
  });

  it("never renders technical dataset error text", () => {
    dataset.error = true;
    dataset.errorMessage = "FetchXML failed at INTERNAL-NODE-42";
    start();
    expect(container.textContent).toContain(STRINGS.errorDescription);
    expect(container.textContent).not.toContain("FetchXML");
  });

  it("initializes when the local harness passes undefined state", () => {
    const control = new BatchImpactExplorer();
    control.init(
      context,
      vi.fn(),
      undefined as unknown as ComponentFramework.Dictionary,
      container,
    );
    expect(() => control.updateView(context)).not.toThrow();
    expect(container.querySelector("h2")?.textContent).toBe(STRINGS.title);
  });

  it("removes its DOM and host class on destroy", () => {
    const control = start();
    expect(container.classList.contains("mcrh-batch-impact-host")).toBe(true);
    control.destroy();
    expect(container.childElementCount).toBe(0);
    expect(container.classList.contains("mcrh-batch-impact-host")).toBe(false);
  });

  function start(): BatchImpactExplorer {
    const control = new BatchImpactExplorer();
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);
    return control;
  }

  function notice(): string {
    return container.querySelector(".mcrh-partial-notice")?.textContent ?? "";
  }

  function metric(index: number): string {
    return (
      container.querySelectorAll(".mcrh-metric strong")[index]?.textContent ??
      ""
    );
  }

  function sortButton(label: string): HTMLButtonElement {
    return [
      ...container.querySelectorAll<HTMLButtonElement>(".mcrh-sort"),
    ].find((button) => button.textContent?.startsWith(label))!;
  }

  function createContext(data: FakeDataset): Context {
    return {
      parameters: { complaints: data },
      resources: resxResources(),
      mode: { setControlState },
    } as unknown as Context;
  }
});

function createDataset(count: number): FakeDataset {
  const dataset: FakeDataset = {
    loading: false,
    error: false,
    errorMessage: "",
    sortedRecordIds: [],
    records: {},
    paging: {
      hasNextPage: false,
      setPageSize: vi.fn(),
      reset: vi.fn(),
      loadNextPage: vi.fn(),
    },
    openDatasetItem: vi.fn(),
  };
  addRecords(dataset, count);
  return dataset;
}

function addRecords(dataset: FakeDataset, count: number): void {
  const offset = dataset.sortedRecordIds.length;
  for (let index = offset; index < offset + count; index += 1) {
    const id = `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`;
    dataset.sortedRecordIds.push(id);
    dataset.records[id] = createRecord(id, index);
  }
}

function createRecord(id: string, index: number): EntityRecord {
  const values: Record<string, string | number> = {
    [DATASET_COLUMNS.reference]: `QC-SYNTH-${String(index + 1).padStart(5, "0")}`,
    [DATASET_COLUMNS.legalEntity]: "NL01",
    [DATASET_COLUMNS.itemNumber]: "PUMP-MX400",
    [DATASET_COLUMNS.batchNumber]: "BATCH-260421",
    [DATASET_COLUMNS.calculatedRisk]: 100000003,
    [DATASET_COLUMNS.lifecycle]: 100000003,
    [DATASET_COLUMNS.customerImpact]: "Synthetic impact",
  };
  const formatted: Record<string, string> = {
    [DATASET_COLUMNS.calculatedRisk]: "Critical",
    [DATASET_COLUMNS.lifecycle]: "Investigation",
  };
  return {
    getRecordId: () => id,
    getNamedReference: () => ({
      id: { guid: id },
      etn: "mcrh_qualitycomplaint",
      name: values[DATASET_COLUMNS.reference],
    }),
    getValue: (column: string) => values[column] ?? null,
    getFormattedValue: (column: string) =>
      formatted[column] ?? String(values[column] ?? ""),
  } as unknown as EntityRecord;
}
