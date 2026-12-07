import {
  ClosureApiError,
  DataverseClosureApi,
  isAbortError,
  normalizeGuid,
  type ClosureApi,
} from "./api";
import { readCachedData } from "./cachedData";
import { type IInputs, type IOutputs } from "./generated/ManifestTypes";
import { createLocalizer } from "./localization";
import { fromApiPayload, type ClosureViewModel, type ReadinessState } from "./model";
import { ClosureReadinessView, type RefreshError } from "./view";

// mcrh_closureevaluatedatutc uses the User Local behaviour: the platform hands
// over the UTC instant and formatTime shows it in the user's time zone and
// format settings.
const USER_LOCAL: ComponentFramework.FormattingApi.Types.DateTimeFieldBehavior = 1;

// Dataverse stores date-times to the second, while the custom API returns the
// evaluation time with milliseconds.
const TIMESTAMP_TOLERANCE_MS = 1000;

// Model-driven forms pass the record id here. It is not in the published
// typings, so it is read defensively.
type ModeWithContextInfo = ComponentFramework.Mode & {
  contextInfo?: { entityId?: string | null };
};

export class ClosureReadiness implements ComponentFramework.StandardControl<IInputs, IOutputs> {
  private abortController?: AbortController;
  private readonly api: ClosureApi;
  private cachedModel: ClosureViewModel = stateModel("empty");
  private context?: ComponentFramework.Context<IInputs>;
  // The last custom API result for this record. It carries the reasons, which
  // the cached columns do not have.
  private result?: ClosureViewModel;
  private refreshError?: RefreshError;
  private recordId: string | null = null;
  private view?: ClosureReadinessView;

  public constructor(api: ClosureApi = new DataverseClosureApi()) {
    this.api = api;
  }

  public init(
    context: ComponentFramework.Context<IInputs>,
    _notifyOutputChanged: () => void,
    _state: ComponentFramework.Dictionary,
    container: HTMLDivElement,
  ): void {
    this.context = context;
    this.view = new ClosureReadinessView(
      container,
      createLocalizer(context.resources),
      (value) => context.formatting.formatTime(value, USER_LOCAL),
      this.refresh,
    );
  }

  public updateView(context: ComponentFramework.Context<IInputs>): void {
    this.context = context;

    const nextRecordId = normalizeGuid((context.mode as ModeWithContextInfo).contextInfo?.entityId);
    if (nextRecordId !== this.recordId) {
      this.abortController?.abort();
      this.abortController = undefined;
      this.result = undefined;
      this.refreshError = undefined;
      this.recordId = nextRecordId;
    }

    const cached = readCachedData(context.parameters);
    this.cachedModel =
      cached.kind !== "ready"
        ? stateModel(cached.kind)
        : this.recordId === null
          ? stateModel("empty")
          : cached.model;

    // Keep the API result until the saved columns hold a later evaluation.
    if (
      this.result !== undefined &&
      isNewerEvaluation(context.parameters.closureEvaluatedAt.raw, this.result.evaluatedAt)
    ) {
      this.result = undefined;
    }

    this.render();
  }

  public getOutputs(): IOutputs {
    return {};
  }

  public destroy(): void {
    this.abortController?.abort();
    this.abortController = undefined;
    this.view?.destroy();
    this.view = undefined;
    this.context = undefined;
  }

  private readonly refresh = (): void => {
    void this.evaluateClosure();
  };

  private async evaluateClosure(): Promise<void> {
    const recordId = this.recordId;
    if (recordId === null) {
      return;
    }

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    // Clear the banner first so a repeated failure is announced again.
    this.refreshError = undefined;
    this.render();

    try {
      const payload = await this.api.evaluate(recordId, controller.signal);
      if (controller.signal.aborted) {
        return;
      }
      this.result = fromApiPayload(payload);
    } catch (error: unknown) {
      if (isAbortError(error) || controller.signal.aborted) {
        return;
      }
      this.refreshError =
        error instanceof ClosureApiError && error.kind === "permission" ? "permission" : "error";
    } finally {
      if (this.abortController === controller) {
        this.abortController = undefined;
      }
      this.render();
    }
  }

  private render(): void {
    const context = this.context;
    const view = this.view;
    if (context === undefined || view === undefined) {
      return;
    }

    // Privileges are enforced by the custom API: a 401/403 shows a banner and
    // the button stays available for a retry.
    view.render(this.result ?? this.cachedModel, {
      busy: this.abortController !== undefined,
      canRefresh: this.recordId !== null,
      offline: context.client.isOffline(),
      refreshError: this.refreshError,
    });
  }
}

function stateModel(state: ReadinessState): ClosureViewModel {
  return {
    blockerCount: 0,
    evaluatedAt: null,
    state,
    warningCount: 0,
  };
}

function isNewerEvaluation(cached: Date | null, result: Date | null): boolean {
  if (cached === null || result === null) {
    return false;
  }
  return cached.getTime() - result.getTime() >= TIMESTAMP_TOLERANCE_MS;
}
