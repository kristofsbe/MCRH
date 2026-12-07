import { beforeEach, describe, expect, it, vi } from "vitest";
import { BatchImpactExplorer } from "../BatchImpactExplorer";
import { DATASET_COLUMNS } from "../BatchImpactExplorer/dataset";
import { DEFAULT_STRINGS } from "../BatchImpactExplorer/i18n";

describe("BatchImpactExplorer PCF lifecycle", () => {
  let container: HTMLDivElement;
  let context: ComponentFramework.Context<
    import("../BatchImpactExplorer/generated/ManifestTypes").IInputs
  >;
  let openForm: ReturnType<typeof vi.fn>;
  let setPageSize: ReturnType<typeof vi.fn>;
  let setControlState: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
    openForm = vi.fn().mockResolvedValue(undefined);
    setPageSize = vi.fn();
    setControlState = vi.fn();
    context = createContext();
  });

  it("configures paging, renders the dataset and opens the canonical standard form", async () => {
    const control = new BatchImpactExplorer();
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);

    expect(setPageSize).toHaveBeenCalledWith(5000);
    container.querySelector<HTMLButtonElement>(".mcrh-link")!.click();
    await Promise.resolve();
    expect(openForm).toHaveBeenCalledWith({
      entityName: "mcrh_qualitycomplaint",
      entityId: "11111111-1111-4111-8111-111111111111",
    });

    const search =
      container.querySelector<HTMLInputElement>("#mcrh-batch-search")!;
    search.focus();
    search.value = "pump";
    search.setSelectionRange(4, 4);
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(setControlState).toHaveBeenCalledWith(
      expect.objectContaining({ search: "pump" }),
    );
    expect(document.activeElement?.id).toBe("mcrh-batch-search");

    expect(control.getOutputs()).toEqual({});
    control.destroy();
    expect(container.childElementCount).toBe(0);
  });

  it("shows an accessible inline error when form navigation fails", async () => {
    openForm.mockRejectedValue(new Error("Synthetic navigation failure"));
    const control = new BatchImpactExplorer();
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);
    container.querySelector<HTMLButtonElement>(".mcrh-link")!.click();
    await Promise.resolve();
    await Promise.resolve();
    expect(container.querySelector('[role="alert"]')?.textContent).toContain(
      "standard view",
    );
  });

  it("does not re-render after destroy when navigation fails late", async () => {
    let rejectNavigation: (reason: unknown) => void = () => undefined;
    openForm.mockReturnValue(
      new Promise((_resolve, reject) => {
        rejectNavigation = reject;
      }),
    );
    const control = new BatchImpactExplorer();
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);
    container.querySelector<HTMLButtonElement>(".mcrh-link")!.click();
    control.destroy();

    rejectNavigation(new Error("Synthetic late failure"));
    await Promise.resolve();
    await Promise.resolve();
    expect(container.childElementCount).toBe(0);
  });

  it("never renders arbitrary technical dataset error text", () => {
    const technicalMessage = "FetchXML failed at INTERNAL-NODE-42";
    const dataSet = context.parameters
      .complaints as ComponentFramework.PropertyTypes.DataSet & {
      error: boolean;
      errorMessage: string;
    };
    dataSet.error = true;
    dataSet.errorMessage = technicalMessage;

    const control = new BatchImpactExplorer();
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);

    expect(container.textContent).toContain(DEFAULT_STRINGS.errorDescription);
    expect(container.textContent).not.toContain(technicalMessage);
    expect(container.textContent).not.toContain("FetchXML");
  });

  it("initializes when the local PCF harness supplies undefined persisted state", () => {
    const control = new BatchImpactExplorer();
    expect(() =>
      control.init(
        context,
        vi.fn(),
        undefined as unknown as ComponentFramework.Dictionary,
        container,
      ),
    ).not.toThrow();
    expect(() => control.updateView(context)).not.toThrow();
    expect(
      container.querySelector("#mcrh-batch-impact-title")?.textContent,
    ).toBe("Batch impact");
  });

  function createContext(): typeof context {
    const values: Record<
      string,
      ReturnType<
        ComponentFramework.PropertyHelper.DataSetApi.EntityRecord["getValue"]
      >
    > = {
      [DATASET_COLUMNS.reference]: "QC-DEMO-BATCH",
      [DATASET_COLUMNS.legalEntity]: "NL01",
      [DATASET_COLUMNS.itemNumber]: "PUMP-MX400",
      [DATASET_COLUMNS.productName]: "MX400 Industrial Pump",
      [DATASET_COLUMNS.batchNumber]: "BATCH-260421",
      [DATASET_COLUMNS.batchQualityStatus]: 100000002,
      [DATASET_COLUMNS.calculatedRisk]: 100000003,
      [DATASET_COLUMNS.lifecycle]: 100000003,
      [DATASET_COLUMNS.customerImpact]: "Synthetic impact",
      [DATASET_COLUMNS.investigationStatus]: 100000001,
    };
    const formatted: Record<string, string> = {
      [DATASET_COLUMNS.batchQualityStatus]: "Investigation required",
      [DATASET_COLUMNS.calculatedRisk]: "Critical",
      [DATASET_COLUMNS.lifecycle]: "Investigation",
      [DATASET_COLUMNS.investigationStatus]: "In progress",
    };
    const record = {
      getRecordId: () => "{11111111-1111-4111-8111-111111111111}",
      getValue: (column: string) => values[column] ?? null,
      getFormattedValue: (column: string) =>
        formatted[column] ?? String(values[column] ?? ""),
    } as unknown as ComponentFramework.PropertyHelper.DataSetApi.EntityRecord;
    const dataSet = {
      loading: false,
      error: false,
      errorMessage: "",
      sortedRecordIds: ["record-1"],
      records: { "record-1": record },
      paging: { hasNextPage: false, setPageSize },
    } as unknown as ComponentFramework.PropertyTypes.DataSet;

    return {
      parameters: { complaints: dataSet },
      resources: { getString: () => "" },
      mode: { setControlState },
      navigation: { openForm },
    } as unknown as typeof context;
  }
});
