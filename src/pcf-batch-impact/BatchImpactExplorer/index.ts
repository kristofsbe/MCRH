import { type IInputs, type IOutputs } from "./generated/ManifestTypes";
import { readDataset } from "./dataset";
import {
  DEFAULT_STATE,
  deriveExplorerView,
  type ExplorerState,
  restoreState,
} from "./domain";
import { resolveStrings, type Strings } from "./i18n";
import { openComplaint } from "./navigation";
import { renderControl, type RenderModel } from "./view";

const DATASET_PAGE_SIZE = 5000;

export class BatchImpactExplorer implements ComponentFramework.StandardControl<
  IInputs,
  IOutputs
> {
  private container!: HTMLDivElement;
  private context?: ComponentFramework.Context<IInputs>;
  private state: ExplorerState = { ...DEFAULT_STATE };
  private strings?: Strings;
  private navigationError = false;
  private pageSizeConfigured = false;

  public init(
    context: ComponentFramework.Context<IInputs>,
    _notifyOutputChanged: () => void,
    state: ComponentFramework.Dictionary,
    container: HTMLDivElement,
  ): void {
    this.context = context;
    this.container = container;
    this.state = restoreState(state);
    this.strings = resolveStrings(context.resources);
    this.container.classList.add("mcrh-batch-impact-host");
  }

  public updateView(context: ComponentFramework.Context<IInputs>): void {
    this.context = context;
    this.strings = resolveStrings(context.resources);
    if (!this.pageSizeConfigured) {
      context.parameters.complaints.paging.setPageSize(DATASET_PAGE_SIZE);
      this.pageSizeConfigured = true;
    }
    this.render();
  }

  public getOutputs(): IOutputs {
    return {};
  }

  public destroy(): void {
    // Drop the context so a late navigation failure cannot re-render.
    this.context = undefined;
    this.container.replaceChildren();
  }

  private render(): void {
    if (!this.context || !this.strings) return;
    const dataset = readDataset(this.context.parameters.complaints);
    let model: RenderModel;

    if (dataset.kind === "ready") {
      model = {
        kind: "ready",
        explorer: deriveExplorerView(dataset.rows, this.state),
        state: this.state,
        navigationError: this.navigationError,
        partial: this.context.parameters.complaints.paging.hasNextPage,
      };
    } else {
      model = dataset;
    }

    renderControl(this.container, model, this.strings, {
      updateState: (patch) => this.updateState(patch),
      openComplaint: (recordId) => this.navigate(recordId),
    });
  }

  private updateState(patch: Partial<ExplorerState>): void {
    const active = document.activeElement;
    const activeId =
      active instanceof HTMLElement && this.container.contains(active)
        ? active.id
        : "";
    const selectionStart =
      active instanceof HTMLInputElement ? active.selectionStart : null;
    const selectionEnd =
      active instanceof HTMLInputElement ? active.selectionEnd : null;

    this.state = { ...this.state, ...patch };
    this.context?.mode.setControlState({ ...this.state });
    this.render();

    if (activeId) {
      const replacement = document.getElementById(activeId);
      if (
        replacement instanceof HTMLElement &&
        this.container.contains(replacement)
      ) {
        replacement.focus();
        if (
          replacement instanceof HTMLInputElement &&
          selectionStart !== null &&
          selectionEnd !== null
        ) {
          replacement.setSelectionRange(selectionStart, selectionEnd);
        }
      }
    }
  }

  private navigate(recordId: string): void {
    if (!this.context) return;
    this.navigationError = false;
    void openComplaint(
      {
        openForm: (options) => this.context!.navigation.openForm(options),
      },
      recordId,
    ).catch(() => {
      this.navigationError = true;
      this.render();
    });
  }
}
