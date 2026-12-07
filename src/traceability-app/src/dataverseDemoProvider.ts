import { adaptWorkbenchComplaints } from "./adapters";
import {
  syntheticSeedConstraints,
  type SyntheticSeedReference,
} from "./contracts";
import { rawSyntheticComplaints } from "./fixtures";
import type { WorkbenchDataProvider } from "./dataProvider";
import { WorkbenchLoadError, type WorkbenchLoadResult } from "./types";

export interface DataverseGetAllOptions {
  select: string[];
  filter: string;
  orderBy: string[];
  top: number;
}

export interface DataverseComplaintReadService {
  getAll(options: DataverseGetAllOptions): Promise<{ data?: unknown[] }>;
}

interface DataverseDemoComplaintHeader {
  mcrh_name: string;
  mcrh_legalentity: string;
  mcrh_itemnumber: string;
  mcrh_batchnumber: string;
}

export const DEMO_COMPLAINT_REFERENCES = Object.keys(
  syntheticSeedConstraints,
) as SyntheticSeedReference[];

export const DATAVERSE_DEMO_QUERY: DataverseGetAllOptions = {
  select: [
    "mcrh_name",
    "mcrh_legalentity",
    "mcrh_itemnumber",
    "mcrh_batchnumber",
  ],
  filter: DEMO_COMPLAINT_REFERENCES.map((reference) => {
    const constraint = syntheticSeedConstraints[reference];
    return `(mcrh_name eq '${reference}' and mcrh_legalentity eq '${constraint.legalEntity}' and mcrh_itemnumber eq '${constraint.itemNumber}' and mcrh_batchnumber eq '${constraint.batchNumber}')`;
  }).join(" or "),
  orderBy: ["mcrh_name asc"],
  top: DEMO_COMPLAINT_REFERENCES.length,
};

export function createDataverseDemoProvider(
  service: DataverseComplaintReadService,
): WorkbenchDataProvider {
  let lastSuccessfulResult: WorkbenchLoadResult | undefined;

  return {
    async load(state, signal) {
      if (state === "permission") {
        throw new WorkbenchLoadError(
          "permission",
          "Demo permission state: the current user cannot read MCRH complaint headers.",
        );
      }
      if (state === "error") {
        throw new WorkbenchLoadError(
          "error",
          "Demo error state: the Dataverse read did not complete. No records were changed.",
        );
      }
      if (state === "empty") {
        return {
          complaints: [],
          stale: false,
          source: "dataverse-demo",
          syntheticSeedVerified: false,
          notice:
            "Synthetic seed proof failed. Expected exactly one matching header for every canonical demo fingerprint; no complaint narratives or detail panels were rendered.",
        };
      }
      if (state === "offline") {
        if (lastSuccessfulResult) {
          return {
            ...lastSuccessfulResult,
            stale: true,
            notice:
              "Offline demo: showing reviewed synthetic fixtures from the last successful canonical seed proof.",
          };
        }
        throw new WorkbenchLoadError(
          "error",
          "No current-user Dataverse snapshot is cached for offline display.",
        );
      }

      throwIfAborted(signal);
      try {
        const result = await service.getAll(DATAVERSE_DEMO_QUERY);
        throwIfAborted(signal);
        const headers = (result.data ?? []).map(parseComplaintRecord);
        if (!isCompleteSyntheticSeedSet(headers)) {
          return {
            complaints: [],
            stale: false,
            source: "dataverse-demo",
            syntheticSeedVerified: false,
            notice:
              "Synthetic seed proof failed. Expected exactly one matching header for every canonical demo fingerprint; no complaint narratives or detail panels were rendered.",
          };
        }
        const complaints = adaptWorkbenchComplaints(rawSyntheticComplaints);
        lastSuccessfulResult = {
          complaints,
          stale: false,
          source: "dataverse-demo",
          syntheticSeedVerified: true,
          notice:
            "Current-user Dataverse confirmed exactly one header for every canonical synthetic seed fingerprint. All displayed narratives and detail panels come from reviewed synthetic fixtures.",
        };
        return lastSuccessfulResult;
      } catch (error) {
        if (error instanceof DOMException && error.name === "AbortError") {
          throw error;
        }
        if (isPermissionError(error)) {
          throw new WorkbenchLoadError(
            "permission",
            "The current user cannot read the named MCRH complaint headers. Verify the app share and Dataverse table privileges.",
          );
        }
        throw new WorkbenchLoadError(
          "error",
          "The current-user Dataverse snapshot could not be loaded. No records were changed.",
        );
      }
    },
  };
}

function parseComplaintRecord(value: unknown): DataverseDemoComplaintHeader {
  if (!isRecord(value)) {
    throw new Error("Dataverse complaint row was not an object.");
  }
  return {
    mcrh_name: requiredString(value, "mcrh_name"),
    mcrh_legalentity: requiredString(value, "mcrh_legalentity"),
    mcrh_itemnumber: requiredString(value, "mcrh_itemnumber"),
    mcrh_batchnumber: requiredString(value, "mcrh_batchnumber"),
  };
}

function isCompleteSyntheticSeedSet(
  headers: DataverseDemoComplaintHeader[],
): boolean {
  if (headers.length !== DEMO_COMPLAINT_REFERENCES.length) return false;
  const seen = new Set<string>();
  return headers.every((header) => {
    if (seen.has(header.mcrh_name)) return false;
    seen.add(header.mcrh_name);
    if (!isSyntheticSeedReference(header.mcrh_name)) return false;
    const expected = syntheticSeedConstraints[header.mcrh_name];
    return (
      header.mcrh_legalentity === expected.legalEntity &&
      header.mcrh_itemnumber === expected.itemNumber &&
      header.mcrh_batchnumber === expected.batchNumber
    );
  });
}

function isSyntheticSeedReference(
  value: string,
): value is SyntheticSeedReference {
  return Object.hasOwn(syntheticSeedConstraints, value);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requiredString(value: Record<string, unknown>, field: string): string {
  const fieldValue = value[field];
  if (typeof fieldValue !== "string" || !fieldValue.trim()) {
    throw new Error(`Missing required Dataverse field ${field}.`);
  }
  return fieldValue;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Request aborted.", "AbortError");
  }
}

function isPermissionError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  const status = error.status ?? error.statusCode ?? error.httpStatus;
  if (status === 401 || status === 403) return true;
  const message = typeof error.message === "string" ? error.message : "";
  return /unauthori[sz]ed|forbidden|permission|privilege/i.test(message);
}
