import { adaptWorkbenchComplaints } from "./adapters";
import { rawSyntheticComplaints } from "./fixtures";
import {
  WorkbenchLoadError,
  type DemoState,
  type WorkbenchLoadResult,
} from "./types";

export interface WorkbenchDataProvider {
  /**
   * "synthetic" providers serve fixtures and honour the demo state;
   * "dataverse" reads real rows and ignores it.
   */
  readonly source: "synthetic" | "dataverse";
  load(state: DemoState, signal?: AbortSignal): Promise<WorkbenchLoadResult>;
}

export function wait(
  milliseconds: number,
  signal?: AbortSignal,
): Promise<void> {
  return new Promise((resolve, reject) => {
    const aborted = () =>
      reject(new DOMException("Request aborted.", "AbortError"));
    if (signal?.aborted) {
      aborted();
      return;
    }
    const onAbort = () => {
      window.clearTimeout(timeout);
      aborted();
    };
    const timeout = window.setTimeout(() => {
      signal?.removeEventListener("abort", onAbort);
      resolve();
    }, milliseconds);
    signal?.addEventListener("abort", onAbort, { once: true });
  });
}

export function createSyntheticDataProvider(
  latencyMilliseconds = 180,
): WorkbenchDataProvider {
  return {
    source: "synthetic",
    async load(state, signal) {
      await wait(latencyMilliseconds, signal);
      if (state === "permission") {
        throw new WorkbenchLoadError(
          "permission",
          "Your current role cannot read complaint traceability data.",
        );
      }
      if (state === "error") {
        throw new WorkbenchLoadError(
          "error",
          "Traceability data could not be loaded. No records were changed.",
        );
      }
      if (state === "empty") {
        return { complaints: [], stale: false };
      }

      const complaints = adaptWorkbenchComplaints(rawSyntheticComplaints);
      if (state === "offline") {
        return {
          complaints,
          stale: true,
          notice:
            "Offline demo: showing the last synthetic snapshot. Refresh is available when connectivity returns.",
        };
      }
      return { complaints, stale: false };
    },
  };
}

export function providerFromEnvironment(): WorkbenchDataProvider {
  const configuredMode = import.meta.env.VITE_MCRH_DATA_MODE ?? "synthetic";
  if (configuredMode !== "synthetic") {
    return {
      source: "synthetic",
      async load() {
        throw new WorkbenchLoadError(
          "permission",
          "Only synthetic mode is available in the browser build. Use the power-app wrapper to read from Dataverse.",
        );
      },
    };
  }
  return createSyntheticDataProvider();
}
