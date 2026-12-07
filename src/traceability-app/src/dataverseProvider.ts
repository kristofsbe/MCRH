import { adaptComplaintHeader } from "./adapters";
import {
  complaintHeaderColumns,
  type DataverseComplaintHeaderRecord,
} from "./contracts";
import type { WorkbenchDataProvider } from "./dataProvider";
import { WorkbenchLoadError } from "./types";

export interface DataverseGetAllOptions {
  select: string[];
  filter: string;
  orderBy: string[];
  top: number;
}

/**
 * The part of a `pac code add-data-source` generated service this app uses.
 * Like the @microsoft/power-apps SDK, `getAll` reports failures in the result
 * (`success: false` plus `error`) and only rarely throws.
 */
export interface DataverseComplaintReadService {
  getAll(options: DataverseGetAllOptions): Promise<{
    success: boolean;
    data?: unknown[] | null;
    error?: unknown;
  }>;
}

export const maximumComplaints = 50;

/** Active complaints, most recently changed first; header columns only. */
export const DATAVERSE_HEADER_QUERY: DataverseGetAllOptions = {
  select: complaintHeaderColumns,
  filter: "statecode eq 0",
  orderBy: ["modifiedon desc"],
  top: maximumComplaints,
};

/**
 * Reads the complaint header columns as the signed-in Power Apps user. Related
 * records (investigation, snapshots, integration history) are not read, so the
 * items have no `detail`.
 */
export function createDataverseProvider(
  service: DataverseComplaintReadService,
): WorkbenchDataProvider {
  return {
    source: "dataverse",
    async load(_state, signal) {
      throwIfAborted(signal);
      let result: Awaited<ReturnType<DataverseComplaintReadService["getAll"]>>;
      try {
        result = await service.getAll(DATAVERSE_HEADER_QUERY);
      } catch (error) {
        throw classifyFailure(error);
      }
      throwIfAborted(signal);
      if (!result.success) throw classifyFailure(result.error);

      try {
        const complaints = (result.data ?? []).map((row) =>
          adaptComplaintHeader(parseHeaderRow(row)),
        );
        return { complaints, stale: false };
      } catch {
        throw new WorkbenchLoadError(
          "error",
          "A complaint row from Dataverse did not have the expected columns. No records were changed.",
        );
      }
    },
  };
}

function classifyFailure(error: unknown): WorkbenchLoadError {
  if (isPermissionError(error)) {
    return new WorkbenchLoadError(
      "permission",
      "The current user cannot read MCRH quality complaints. Verify the app share and Dataverse table privileges.",
    );
  }
  return new WorkbenchLoadError(
    "error",
    "Quality complaints could not be read from Dataverse. No records were changed.",
  );
}

function isPermissionError(error: unknown): boolean {
  if (!isRecord(error)) return false;
  const status = error.status ?? error.statusCode ?? error.httpStatus;
  if (status === 401 || status === 403) return true;
  const message = typeof error.message === "string" ? error.message : "";
  return /unauthori[sz]ed|forbidden|permission|privilege/i.test(message);
}

/** Dataverse returns null for empty columns; the adapter expects undefined. */
function parseHeaderRow(value: unknown): DataverseComplaintHeaderRecord {
  if (!isRecord(value)) throw new Error("Row is not an object.");
  return {
    mcrh_name: requiredString(value, "mcrh_name"),
    mcrh_legalentity: requiredString(value, "mcrh_legalentity"),
    mcrh_itemnumber: requiredString(value, "mcrh_itemnumber"),
    mcrh_serialnumber: optional(value, "mcrh_serialnumber", "string"),
    mcrh_batchnumber: optional(value, "mcrh_batchnumber", "string"),
    mcrh_calculatedrisk: requiredNumber(value, "mcrh_calculatedrisk"),
    mcrh_lifecycle: requiredNumber(value, "mcrh_lifecycle"),
    mcrh_closurereadiness: requiredNumber(value, "mcrh_closurereadiness"),
    mcrh_blockercount: optional(value, "mcrh_blockercount", "number"),
    mcrh_warningcount: optional(value, "mcrh_warningcount", "number"),
    mcrh_closureevaluatedatutc: optional(
      value,
      "mcrh_closureevaluatedatutc",
      "string",
    ),
    mcrh_correlationid: requiredString(value, "mcrh_correlationid"),
    mcrh_integrationstate: requiredNumber(value, "mcrh_integrationstate"),
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null;
}

function requiredString(row: Record<string, unknown>, field: string): string {
  const value = row[field];
  if (typeof value !== "string") throw new Error(`Missing ${field}.`);
  return value;
}

function requiredNumber(row: Record<string, unknown>, field: string): number {
  const value = row[field];
  if (typeof value !== "number") throw new Error(`Missing ${field}.`);
  return value;
}

function optional<T extends "string" | "number">(
  row: Record<string, unknown>,
  field: string,
  type: T,
): (T extends "string" ? string : number) | undefined {
  const value = row[field];
  if (value === null || value === undefined) return undefined;
  if (typeof value !== type) throw new Error(`Invalid ${field}.`);
  return value as T extends "string" ? string : number;
}

function throwIfAborted(signal?: AbortSignal): void {
  if (signal?.aborted) {
    throw new DOMException("Request aborted.", "AbortError");
  }
}
