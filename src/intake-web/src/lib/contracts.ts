export const complaintRequestFields = [
  "reporterName",
  "reporterEmail",
  "company",
  "legalEntity",
  "itemNumber",
  "serialNumber",
  "batchNumber",
  "description",
  "perceivedSeverity",
  "customerImpact",
  "consentAccepted",
  "sourcePage",
] as const;

/** Allowed shape of the `Idempotency-Key` and `x-correlation-id` headers. */
export const opaqueHeaderPattern = /^[A-Za-z0-9._-]{1,100}$/;

export const acceptedFields = [
  "complaintReference",
  "correlationId",
  "acceptedAtUtc",
] as const;

export const perceivedSeverities = [
  "Minor",
  "Moderate",
  "Major",
  "Severe",
] as const;

export type PerceivedSeverity = (typeof perceivedSeverities)[number];

export interface PublicComplaintRequest {
  reporterName: string;
  reporterEmail: string;
  company?: string;
  legalEntity: string;
  itemNumber: string;
  serialNumber?: string;
  batchNumber?: string;
  description: string;
  perceivedSeverity: PerceivedSeverity;
  customerImpact?: string;
  consentAccepted: true;
  sourcePage: string;
}

export interface PublicComplaintAccepted {
  complaintReference: string;
  correlationId: string;
  acceptedAtUtc: string;
}

export const problemCodes = [
  "VALIDATION",
  "AUTHENTICATION",
  "AUTHORIZATION",
  "NOT_FOUND",
  "THROTTLED",
  "TRANSIENT_PLATFORM",
  "PERMANENT_CONTRACT",
  "DUPLICATE",
  "UNKNOWN",
] as const;

export type ProblemCode = (typeof problemCodes)[number];

export interface ProblemDetails {
  type: string;
  title: string;
  status: number;
  detail?: string;
  code: ProblemCode;
  correlationId: string;
  retryAfterSeconds?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function hasOnlyKeys(
  value: Record<string, unknown>,
  allowed: readonly string[],
): boolean {
  return Object.keys(value).every((key) => allowed.includes(key));
}

export function parseAccepted(value: unknown): PublicComplaintAccepted | null {
  if (!isRecord(value) || !hasOnlyKeys(value, acceptedFields)) return null;
  if (
    typeof value.complaintReference !== "string" ||
    !/^QC-[A-Z0-9-]+$/.test(value.complaintReference) ||
    typeof value.correlationId !== "string" ||
    value.correlationId.length === 0 ||
    typeof value.acceptedAtUtc !== "string" ||
    Number.isNaN(Date.parse(value.acceptedAtUtc))
  ) {
    return null;
  }

  return {
    complaintReference: value.complaintReference,
    correlationId: value.correlationId,
    acceptedAtUtc: value.acceptedAtUtc,
  };
}

const problemFields = [
  "type",
  "title",
  "status",
  "detail",
  "code",
  "correlationId",
  "retryAfterSeconds",
] as const;

export function parseProblem(value: unknown): ProblemDetails | null {
  if (!isRecord(value) || !hasOnlyKeys(value, problemFields)) return null;
  if (
    typeof value.type !== "string" ||
    typeof value.title !== "string" ||
    typeof value.status !== "number" ||
    value.status < 400 ||
    value.status > 599 ||
    typeof value.code !== "string" ||
    !problemCodes.includes(value.code as ProblemCode) ||
    typeof value.correlationId !== "string" ||
    value.correlationId.length === 0 ||
    (value.detail !== undefined && typeof value.detail !== "string") ||
    (value.retryAfterSeconds !== undefined &&
      (typeof value.retryAfterSeconds !== "number" ||
        value.retryAfterSeconds < 0))
  ) {
    return null;
  }

  return {
    type: value.type,
    title: value.title,
    status: value.status,
    code: value.code as ProblemCode,
    correlationId: value.correlationId,
    ...(typeof value.detail === "string" ? { detail: value.detail } : {}),
    ...(typeof value.retryAfterSeconds === "number"
      ? { retryAfterSeconds: value.retryAfterSeconds }
      : {}),
  };
}
