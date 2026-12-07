import { parseAccepted, type ProblemCode } from "../contracts";
import { validateComplaint } from "../validation";

const maximumBodyBytes = 16_384;

export interface IntakeEndpointOptions {
  /** Base URL of the MCRH Functions host, e.g. http://localhost:7071. */
  functionsBaseUrl?: string | undefined;
  fetcher?: typeof fetch | undefined;
}

const titles: Record<ProblemCode, string> = {
  VALIDATION: "Check the information you entered",
  AUTHENTICATION: "The complaint service is unavailable",
  AUTHORIZATION: "The complaint service is unavailable",
  NOT_FOUND: "The requested service was not found",
  THROTTLED: "Too many complaints were submitted at once",
  TRANSIENT_PLATFORM: "The complaint service is temporarily unavailable",
  PERMANENT_CONTRACT: "The complaint could not be accepted",
  DUPLICATE: "This complaint was already received",
  UNKNOWN: "The complaint could not be submitted",
};

function problemResponse(
  status: number,
  code: ProblemCode,
  correlationId: string,
  retryAfterSeconds?: number,
): Response {
  return Response.json(
    {
      type: `/problems/${code.toLowerCase().replaceAll("_", "-")}`,
      title: titles[code],
      status,
      code,
      correlationId,
      ...(retryAfterSeconds === undefined ? {} : { retryAfterSeconds }),
    },
    {
      status,
      headers: {
        "Content-Type": "application/problem+json",
        "Cache-Control": "no-store",
        "x-correlation-id": correlationId,
      },
    },
  );
}

export function intakeUrl(baseUrl: string | undefined): string | null {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return null;
  try {
    const url = new URL("/api/intake/complaints", trimmed);
    if (
      (url.protocol !== "https:" && url.protocol !== "http:") ||
      url.username ||
      url.password
    ) {
      return null;
    }
    return url.toString();
  } catch {
    return null;
  }
}

function safeRetryAfter(value: string | null): number | undefined {
  if (!value || !/^\d+$/.test(value)) return undefined;
  const seconds = Number(value);
  return Number.isSafeInteger(seconds) && seconds <= 86_400
    ? seconds
    : undefined;
}

function sanitizedUpstreamFailure(
  upstream: Response,
  correlationId: string,
): Response {
  if (upstream.status === 400) {
    return problemResponse(400, "PERMANENT_CONTRACT", correlationId);
  }
  if (upstream.status === 409) {
    return problemResponse(409, "DUPLICATE", correlationId);
  }
  if (upstream.status === 429) {
    return problemResponse(
      429,
      "THROTTLED",
      correlationId,
      safeRetryAfter(upstream.headers.get("Retry-After")),
    );
  }
  return problemResponse(500, "TRANSIENT_PLATFORM", correlationId);
}

function validOpaqueHeader(value: string | null): value is string {
  return value !== null && value.trim().length > 0 && value.length <= 100;
}

export async function handleIntakeRequest(
  request: Request,
  options: IntakeEndpointOptions,
): Promise<Response> {
  const correlationId = request.headers.get("x-correlation-id");
  const idempotencyKey = request.headers.get("Idempotency-Key");
  const safeCorrelation = validOpaqueHeader(correlationId)
    ? correlationId
    : "unavailable";

  if (!validOpaqueHeader(correlationId) || !validOpaqueHeader(idempotencyKey)) {
    return problemResponse(400, "VALIDATION", safeCorrelation);
  }

  if (
    !request.headers
      .get("content-type")
      ?.toLowerCase()
      .startsWith("application/json")
  ) {
    return problemResponse(400, "VALIDATION", correlationId);
  }

  const contentLength = Number(request.headers.get("content-length") || "0");
  if (contentLength > maximumBodyBytes) {
    return problemResponse(400, "VALIDATION", correlationId);
  }

  let rawBody: string;
  try {
    rawBody = await request.text();
  } catch {
    return problemResponse(400, "VALIDATION", correlationId);
  }
  if (new TextEncoder().encode(rawBody).byteLength > maximumBodyBytes) {
    return problemResponse(400, "VALIDATION", correlationId);
  }

  let candidate: unknown;
  try {
    candidate = JSON.parse(rawBody);
  } catch {
    return problemResponse(400, "VALIDATION", correlationId);
  }

  const validation = validateComplaint(candidate);
  if (!validation.payload) {
    return problemResponse(400, "VALIDATION", correlationId);
  }

  const targetUrl = intakeUrl(options.functionsBaseUrl);
  if (!targetUrl) {
    return problemResponse(500, "UNKNOWN", correlationId);
  }

  let upstream: Response;
  try {
    upstream = await (options.fetcher ?? fetch)(targetUrl, {
      method: "POST",
      headers: {
        Accept: "application/json, application/problem+json",
        "Content-Type": "application/json",
        "x-correlation-id": correlationId,
        "Idempotency-Key": idempotencyKey,
      },
      body: JSON.stringify(validation.payload),
      redirect: "error",
    });
  } catch {
    return problemResponse(500, "TRANSIENT_PLATFORM", correlationId);
  }

  if (upstream.status !== 202) {
    return sanitizedUpstreamFailure(upstream, correlationId);
  }

  const accepted = parseAccepted(await upstream.json().catch(() => null));
  if (!accepted || accepted.correlationId !== correlationId) {
    return problemResponse(500, "UNKNOWN", correlationId);
  }
  return Response.json(accepted, {
    status: 202,
    headers: {
      "Cache-Control": "no-store",
      "x-correlation-id": correlationId,
    },
  });
}
