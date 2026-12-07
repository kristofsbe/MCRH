import { type IInputs, type IOutputs } from "./generated/ManifestTypes";
import { readDataset } from "./dataset";
import {
  DEFAULT_STATE,
  deriveExplorerView,
  type ExplorerState,
  restoreState,
} from "./domain";
import { resolveStrings } from "./i18n";
import { DATASET_PAGE_SIZE, MAX_LOADED_ROWS, pagingStatus } from "./paging";
import { BatchImpactView, type RenderModel } from "./view";

const HOST_CLASS = "mcrh-batch-impact-host";

export class BatchImpactExplorer implements ComponentFramework.StandardControl<
  IInputs,
  IOutputs
> {
  private container!: HTMLDivElement;
  private context?: ComponentFramework.Context<IInputs>;
  private view?: BatchImpactView;
  private state: ExplorerState = { ...DEFAULT_STATE };
  // Row count when the control last asked for the next page; null when no
  // request is outstanding.
  private pageRequestedAt: number | null = null;

  public init(
    context: ComponentFramework.Context<IInputs>,
    _notifyOutputChanged: () => void,
    state: ComponentFramework.Dictionary,
    container: HTMLDivElement,
  ): void {
    this.context = context;
    this.container = container;
    this.state = restoreState(state);
    this.container.classList.add(HOST_CLASS);
    this.view = new BatchImpactView(
      container,
      resolveStrings(context.resources),
      {
        updateState: (patch) => this.updateState(patch),
        openComplaint: (recordId) => this.openComplaint(recordId),
      },
      MAX_LOADED_ROWS,
    );

    // The page size applies to the next load, so reload from page 1.
    const paging = context.parameters.complaints.paging;
    paging.setPageSize(DATASET_PAGE_SIZE);
    paging.reset();
  }

  public updateView(context: ComponentFramework.Context<IInputs>): void {
    this.context = context;
    this.requestNextPage(context.parameters.complaints);
    this.render();
  }

  public getOutputs(): IOutputs {
    return {};
  }

  public destroy(): void {
    this.view?.destroy();
    this.view = undefined;
    this.context = undefined;
    this.container.classList.remove(HOST_CLASS);
  }

  // The metrics must cover the whole view, so keep loading pages until the
  // dataset has none left or the row limit is reached. Each page arrives in a
  // later updateView call.
  private requestNextPage(
    dataset: ComponentFramework.PropertyTypes.DataSet,
  ): void {
    const loaded = dataset.sortedRecordIds.length;
    if (
      dataset.loading ||
      (this.pageRequestedAt !== null && loaded !== this.pageRequestedAt)
    ) {
      this.pageRequestedAt = null;
    }

    if (
      dataset.loading ||
      dataset.error ||
      !dataset.paging.hasNextPage ||
      loaded >= MAX_LOADED_ROWS ||
      this.pageRequestedAt !== null
    ) {
      return;
    }

    this.pageRequestedAt = loaded;
    dataset.paging.loadNextPage();
  }

  private render(): void {
    if (!this.context || !this.view) return;
    const complaints = this.context.parameters.complaints;
    const dataset = readDataset(complaints);
    const model: RenderModel =
      dataset.kind === "ready"
        ? {
            kind: "ready",
            explorer: deriveExplorerView(dataset.rows, this.state),
            state: this.state,
            paging: pagingStatus(complaints),
          }
        : dataset;
    this.view.render(model);
  }

  private updateState(patch: Partial<ExplorerState>): void {
    this.state = { ...this.state, ...patch };
    this.context?.mode.setControlState({ ...this.state });
    this.render();
  }

  // openDatasetItem runs the grid's own open command, so the platform handles
  // the form choice and any navigation error.
  private openComplaint(recordId: string): void {
    const complaints = this.context?.parameters.complaints;
    const record = complaints?.records[recordId];
    if (complaints && record) {
      complaints.openDatasetItem(record.getNamedReference());
    }
  }
}
