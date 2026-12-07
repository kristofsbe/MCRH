import { describe, expect, it, vi } from "vitest";
import {
  handleIntakeRequest,
  intakeUrl,
} from "../../src/lib/server/intake-endpoint";
import { validComplaint } from "../fixtures/complaint";

const functionsBaseUrl = "http://functions.example.test:7071";
const expectedUrl = "http://functions.example.test:7071/api/intake/complaints";

function accepted(correlationId = "corr-server") {
  return {
    complaintReference: "QC-1001",
    correlationId,
    acceptedAtUtc: "2026-07-14T09:00:00.000Z",
  };
}

function request(
  body: unknown = validComplaint,
  headers: Record<string, string> = {},
): Request {
  return new Request("https://support.example.test/api/intake/complaints", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-correlation-id": "corr-server",
      "Idempotency-Key": "idem-server",
      ...headers,
    },
    body: JSON.stringify(body),
  });
}

describe("intakeUrl", () => {
  it.each([
    ["http://localhost:7071", "http://localhost:7071/api/intake/complaints"],
    ["http://functions:80/", "http://functions/api/intake/complaints"],
    [" https://example.test ", "https://example.test/api/intake/complaints"],
  ])("builds the intake URL from %s", (base, expected) => {
    expect(intakeUrl(base)).toBe(expected);
  });

  it.each([
    ["missing", undefined],
    ["empty", "   "],
    ["non-HTTP scheme", "ftp://example.test"],
    ["credentials", "https://user:password@example.test"],
    ["malformed", "not-a-url"],
  ])("rejects a %s base URL", (_name, base) => {
    expect(intakeUrl(base)).toBeNull();
  });
});

describe("handleIntakeRequest", () => {
  it("forwards the validated request and headers to the Functions host", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(accepted(), { status: 202 }));
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl,
      fetcher,
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual(accepted());
    expect(response.headers.get("x-correlation-id")).toBe("corr-server");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe(expectedUrl);
    expect(options?.method).toBe("POST");
    expect(options?.redirect).toBe("error");
    expect(options?.headers).toMatchObject({
      Accept: "application/json, application/problem+json",
      "Content-Type": "application/json",
      "x-correlation-id": "corr-server",
      "Idempotency-Key": "idem-server",
    });
    expect(JSON.parse(String(options?.body))).toEqual(validComplaint);
  });

  it("rejects unknown fields before calling the Functions host", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await handleIntakeRequest(
      request({ ...validComplaint, internalRecordId: "not-public" }),
      { functionsBaseUrl, fetcher },
    );
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(JSON.parse(text)).toMatchObject({ code: "VALIDATION" });
    expect(text).not.toContain("not-public");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ["missing correlation id", { "x-correlation-id": "" }],
    ["missing idempotency key", { "Idempotency-Key": "" }],
    ["non-JSON content type", { "Content-Type": "text/plain" }],
    ["oversized content length", { "Content-Length": "20000" }],
  ])("rejects a request with %s", async (_name, headers) => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await handleIntakeRequest(
      request(validComplaint, headers),
      {
        functionsBaseUrl,
        fetcher,
      },
    );

    expect(response.status).toBe(400);
    expect(response.headers.get("Content-Type")).toBe(
      "application/problem+json",
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a body that is not JSON", async () => {
    const response = await handleIntakeRequest(
      new Request("https://support.example.test/api/intake/complaints", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "x-correlation-id": "corr-server",
          "Idempotency-Key": "idem-server",
        },
        body: "{not json",
      }),
      { functionsBaseUrl },
    );

    expect(response.status).toBe(400);
  });

  it("returns 500 UNKNOWN when the Functions base URL is not configured", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl: undefined,
      fetcher,
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: "UNKNOWN",
      correlationId: "corr-server",
    });
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    [400, "PERMANENT_CONTRACT", 400],
    [409, "DUPLICATE", 409],
    [429, "THROTTLED", 429],
    [503, "TRANSIENT_PLATFORM", 500],
  ] as const)(
    "maps upstream status %i without echoing its body",
    async (upstreamStatus, expectedCode, expectedStatus) => {
      const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
        new Response(
          JSON.stringify({
            detail: "private upstream detail",
            correlationId: "upstream-private-correlation",
          }),
          {
            status: upstreamStatus,
            ...(upstreamStatus === 429
              ? { headers: { "Retry-After": "3" } }
              : {}),
          },
        ),
      );

      const response = await handleIntakeRequest(request(), {
        functionsBaseUrl,
        fetcher,
      });
      const text = await response.text();

      expect(response.status).toBe(expectedStatus);
      expect(JSON.parse(text)).toMatchObject({
        code: expectedCode,
        correlationId: "corr-server",
        ...(upstreamStatus === 429 ? { retryAfterSeconds: 3 } : {}),
      });
      expect(text).not.toContain("private upstream detail");
      expect(text).not.toContain("upstream-private-correlation");
    },
  );

  it("ignores a non-numeric Retry-After header", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(null, {
        status: 429,
        headers: { "Retry-After": "Wed, 21 Oct 2026 07:28:00 GMT" },
      }),
    );
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl,
      fetcher,
    });
    const body = (await response.json()) as Record<string, unknown>;

    expect(response.status).toBe(429);
    expect(body).not.toHaveProperty("retryAfterSeconds");
  });

  it("hides network failure details", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new Error(`connection refused: ${expectedUrl}`));
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl,
      fetcher,
    });
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({
      code: "TRANSIENT_PLATFORM",
      correlationId: "corr-server",
    });
    expect(text).not.toContain("connection refused");
    expect(text).not.toContain(expectedUrl);
  });

  it.each([
    ["invalid JSON", () => new Response("not-json", { status: 202 })],
    [
      "extra fields",
      () =>
        Response.json(
          { ...accepted(), internalRecordId: "not-public" },
          { status: 202 },
        ),
    ],
    [
      "mismatched correlation",
      () => Response.json(accepted("different-correlation"), { status: 202 }),
    ],
  ])("rejects a 202 response with %s", async (_name, upstream) => {
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl,
      fetcher: vi.fn<typeof fetch>().mockResolvedValue(upstream()),
    });
    const text = await response.text();

    expect(response.status).toBe(500);
    expect(JSON.parse(text)).toMatchObject({
      code: "UNKNOWN",
      correlationId: "corr-server",
    });
    expect(text).not.toContain("internalRecordId");
    expect(text).not.toContain("different-correlation");
  });
});
