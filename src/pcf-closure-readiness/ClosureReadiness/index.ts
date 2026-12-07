import {
  ClosureApiError,
  DataverseClosureApi,
  isAbortError,
  normalizeGuid,
  type ClosureApi,
} from "./api";
import { cachedFingerprint, readCachedData } from "./cachedData";
import { type IInputs, type IOutputs } from "./generated/ManifestTypes";
import { createLocalizer } from "./localization";
import { fromApiPayload, type ClosureViewModel, type ReadinessState } from "./model";
import { ClosureReadinessView } from "./view";

export class ClosureReadiness implements ComponentFramework.StandardControl<IInputs, IOutputs> {
  private abortController?: AbortController;
  private readonly api: ClosureApi;
  private cachedModel: ClosureViewModel = stateModel("empty");
  private context?: ComponentFramework.Context<IInputs>;
  private fingerprint = "";
  private localOverride?: ClosureViewModel;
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
    this.view = new ClosureReadinessView(container, createLocalizer(context.resources));
  }

  public updateView(context: ComponentFramework.Context<IInputs>): void {
    this.context = context;

    const nextRecordId = normalizeGuid(context.parameters.complaintId.raw);
    if (nextRecordId !== this.recordId) {
      this.abortController?.abort();
      this.abortController = undefined;
      this.localOverride = undefined;
      this.recordId = nextRecordId;
    }

    const nextFingerprint = cachedFingerprint(context.parameters);
    if (nextFingerprint !== this.fingerprint) {
      this.fingerprint = nextFingerprint;
      if (
        !shouldPreserveLocalResult(this.localOverride, context.parameters.closureEvaluatedAt.raw)
      ) {
        this.localOverride = undefined;
      }
    }

    const cached = readCachedData(context.parameters);
    switch (cached.kind) {
      case "error":
        this.cachedModel = stateModel("error");
        break;
      case "permission":
        this.cachedModel = stateModel("permission");
        break;
      case "ready":
        this.cachedModel = this.recordId === null ? stateModel("empty") : cached.model;
        break;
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
    const context = this.context;
    const recordId = this.recordId;
    if (context === undefined || recordId === null || context.client.isOffline()) {
      this.localOverride = stateModel(context?.client.isOffline() === true ? "error" : "empty");
      this.render();
      return;
    }

    this.abortController?.abort();
    const controller = new AbortController();
    this.abortController = controller;
    this.localOverride = stateModel("loading");
    this.render();

    try {
      const response = await this.api.evaluate(recordId, controller.signal);
      if (controller.signal.aborted || recordId !== this.recordId) {
        return;
      }
      this.localOverride = fromApiPayload(response);
    } catch (error: unknown) {
      if (isAbortError(error) || controller.signal.aborted) {
        return;
      }

      this.localOverride = stateModel(
        error instanceof ClosureApiError && error.kind === "permission" ? "permission" : "error",
      );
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

    const model = this.localOverride ?? this.cachedModel;
    const offline = context.client.isOffline();
    view.render(model, {
      disabled:
        context.mode.isControlDisabled || this.recordId === null || model.state === "permission",
      offline,
      onRefresh: this.refresh,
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

function shouldPreserveLocalResult(
  localResult: ClosureViewModel | undefined,
  cachedEvaluatedAt: Date | null,
): boolean {
  if (localResult?.state === "loading") {
    return true;
  }

  const localTime = localResult?.reasons === undefined ? null : localResult.evaluatedAt?.getTime();
  const cachedTime = cachedEvaluatedAt?.getTime();
  return (
    localTime !== null &&
    localTime !== undefined &&
    cachedTime !== undefined &&
    Math.abs(localTime - cachedTime) < 1000
  );
}
