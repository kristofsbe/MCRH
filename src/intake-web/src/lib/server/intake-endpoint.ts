import {
  opaqueHeaderPattern,
  parseAccepted,
  type ProblemCode,
} from "../contracts";
import { fieldLimits, validateComplaint } from "../validation";

/**
 * Largest body a valid complaint can produce. The worst case per UTF-16 code
 * unit is a JSON `\uXXXX` escape (6 bytes); 1 KiB covers property names,
 * punctuation, legal entity, severity and consent.
 */
export const maximumBodyBytes =
  Object.values(fieldLimits).reduce((sum, limit) => sum + limit.max, 0) * 6 +
  1024;

const defaultTimeoutMilliseconds = 10_000;

export interface IntakeEndpointOptions {
  /** Base URL of the MCRH Functions host, e.g. http://localhost:7071. */
  functionsBaseUrl?: string | undefined;
  /** Function key for submitComplaint; sent as `x-functions-key`. */
  functionsKey?: string | undefined;
  fetcher?: typeof fetch | undefined;
  timeoutMilliseconds?: number | undefined;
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

/**
 * Joins the intake route onto the base URL, keeping any path prefix
 * (for example a reverse proxy mounted at /functions).
 */
export function intakeUrl(baseUrl: string | undefined): string | null {
  const trimmed = baseUrl?.trim();
  if (!trimmed) return null;
  try {
    const base = new URL(trimmed);
    if (
      (base.protocol !== "https:" && base.protocol !== "http:") ||
      base.username ||
      base.password
    ) {
      return null;
    }
    base.search = "";
    base.hash = "";
    if (!base.pathname.endsWith("/")) base.pathname += "/";
    return new URL("api/intake/complaints", base).toString();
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

/** Reads the body, giving up as soon as it grows past `limit` bytes. */
async function readBody(
  request: Request,
  limit: number,
): Promise<string | null> {
  if (!request.body) return "";
  const reader = request.body.getReader();
  const chunks: Uint8Array[] = [];
  let total = 0;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      total += value.byteLength;
      if (total > limit) {
        await reader.cancel().catch(() => undefined);
        return null;
      }
      chunks.push(value);
    }
    const bytes = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      bytes.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    return null;
  }
}

export async function handleIntakeRequest(
  request: Request,
  options: IntakeEndpointOptions,
): Promise<Response> {
  // A missing or malformed correlation id is replaced rather than echoed.
  const clientCorrelation = request.headers.get("x-correlation-id");
  const correlationId =
    clientCorrelation && opaqueHeaderPattern.test(clientCorrelation)
      ? clientCorrelation
      : crypto.randomUUID();
  const idempotencyKey = request.headers.get("Idempotency-Key");

  if (!idempotencyKey || !opaqueHeaderPattern.test(idempotencyKey)) {
    return problemResponse(400, "VALIDATION", correlationId);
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

  const rawBody = await readBody(request, maximumBodyBytes);
  if (rawBody === null) {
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
  const functionsKey = options.functionsKey?.trim();
  if (!targetUrl || !functionsKey) {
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
        "x-functions-key": functionsKey,
      },
      body: JSON.stringify(validation.payload),
      redirect: "error",
      signal: AbortSignal.timeout(
        options.timeoutMilliseconds ?? defaultTimeoutMilliseconds,
      ),
    });
  } catch {
    // Network failure or timeout.
    return problemResponse(500, "TRANSIENT_PLATFORM", correlationId);
  }

  // 202 is the only success. A replay of an already accepted Idempotency-Key
  // (x-mcrh-idempotent-replay: true) carries the original reference and is
  // shown the same way.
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
