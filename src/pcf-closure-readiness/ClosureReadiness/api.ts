import { type ClosureApiPayload } from "./model";

export const CUSTOM_API_UNIQUE_NAME = "mcrh_EvaluateComplaintClosure";
export const QUALITY_COMPLAINT_ENTITY_SET = "mcrh_qualitycomplaints";

export type ClosureApiErrorKind = "invalid-response" | "network" | "permission" | "server";

export class ClosureApiError extends Error {
  public readonly kind: ClosureApiErrorKind;
  public readonly status?: number;

  public constructor(kind: ClosureApiErrorKind, message: string, status?: number) {
    super(message);
    this.name = "ClosureApiError";
    this.kind = kind;
    this.status = status;
  }
}

export interface ClosureApi {
  evaluate(complaintId: string, signal?: AbortSignal): Promise<ClosureApiPayload>;
}

type Fetcher = (input: RequestInfo | URL, init?: RequestInit) => Promise<Response>;

export class DataverseClosureApi implements ClosureApi {
  private readonly fetcher: Fetcher;

  public constructor(fetcher: Fetcher = globalThis.fetch.bind(globalThis)) {
    this.fetcher = fetcher;
  }

  public async evaluate(complaintId: string, signal?: AbortSignal): Promise<ClosureApiPayload> {
    const normalizedId = normalizeGuid(complaintId);
    if (normalizedId === null) {
      throw new ClosureApiError("invalid-response", "A valid Quality Complaint ID is required.");
    }

    let response: Response;
    try {
      response = await this.fetcher(buildEvaluationPath(normalizedId), {
        body: "{}",
        credentials: "same-origin",
        headers: {
          Accept: "application/json",
          "Content-Type": "application/json; charset=utf-8",
          "OData-MaxVersion": "4.0",
          "OData-Version": "4.0",
        },
        method: "POST",
        signal,
      });
    } catch (error: unknown) {
      if (isAbortError(error)) {
        throw error;
      }

      throw new ClosureApiError(
        "network",
        "The closure evaluation request could not be completed.",
      );
    }

    if (response.status === 401 || response.status === 403) {
      throw new ClosureApiError(
        "permission",
        "The current user cannot evaluate complaint closure.",
        response.status,
      );
    }

    if (!response.ok) {
      throw new ClosureApiError(
        "server",
        "The closure evaluation request failed.",
        response.status,
      );
    }

    try {
      return (await response.json()) as ClosureApiPayload;
    } catch {
      throw new ClosureApiError(
        "invalid-response",
        "The closure evaluation response was not JSON.",
      );
    }
  }
}

export function buildEvaluationPath(complaintId: string): string {
  return `/api/data/v9.2/${QUALITY_COMPLAINT_ENTITY_SET}(${complaintId})/Microsoft.Dynamics.CRM.${CUSTOM_API_UNIQUE_NAME}`;
}

export function normalizeGuid(value: string | null | undefined): string | null {
  if (value === null || value === undefined) {
    return null;
  }

  const normalized = value.trim().replace(/^\{/, "").replace(/\}$/, "").toLowerCase();
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(normalized)
    ? normalized
    : null;
}

export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}
