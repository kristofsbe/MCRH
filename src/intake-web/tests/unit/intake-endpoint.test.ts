import { describe, expect, it, vi } from "vitest";
import {
  handleIntakeRequest,
  intakeUrl,
  maximumBodyBytes,
} from "../../src/lib/server/intake-endpoint";
import { fieldLimits } from "../../src/lib/validation";
import { validComplaint } from "../fixtures/complaint";

const functionsBaseUrl = "http://functions.example.test:7071";
const functionsKey = "test-function-key";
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

function chunkedRequest(
  body: string | Uint8Array<ArrayBuffer> | ReadableStream<Uint8Array>,
): Request {
  // A stream body has no Content-Length, like a chunked HTTP request.
  const stream =
    body instanceof ReadableStream ? body : new Blob([body]).stream();
  return new Request("https://support.example.test/api/intake/complaints", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-correlation-id": "corr-server",
      "Idempotency-Key": "idem-server",
    },
    body: stream,
    duplex: "half",
  } as RequestInit);
}

describe("intakeUrl", () => {
  it.each([
    ["http://localhost:7071", "http://localhost:7071/api/intake/complaints"],
    ["http://functions:80/", "http://functions/api/intake/complaints"],
    [" https://example.test ", "https://example.test/api/intake/complaints"],
    [
      "https://example.test/functions",
      "https://example.test/functions/api/intake/complaints",
    ],
    [
      "https://example.test/functions/?code=x#y",
      "https://example.test/functions/api/intake/complaints",
    ],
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
      functionsKey,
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
      "x-functions-key": functionsKey,
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(options?.body))).toEqual(validComplaint);
  });

  it("returns a replayed acceptance like a first acceptance", async () => {
    const fetcher = vi.fn<typeof fetch>().mockResolvedValue(
      Response.json(accepted(), {
        status: 202,
        headers: { "x-mcrh-idempotent-replay": "true" },
      }),
    );
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl,
      functionsKey,
      fetcher,
    });

    expect(response.status).toBe(202);
    expect(await response.json()).toEqual(accepted());
  });

  it("accepts a long non-Latin description sent without Content-Length", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(accepted(), { status: 202 }));
    // 2,000 CJK characters are 6,000 UTF-8 bytes in the description alone.
    const complaint = {
      ...validComplaint,
      reporterName: "測".repeat(fieldLimits.reporterName.max),
      company: "試".repeat(fieldLimits.company.max),
      description: "製品が停止しました".repeat(222) + "。。",
      customerImpact: "影".repeat(fieldLimits.customerImpact.max),
    };
    expect(complaint.description).toHaveLength(fieldLimits.description.max);

    const response = await handleIntakeRequest(
      chunkedRequest(JSON.stringify(complaint)),
      { functionsBaseUrl, functionsKey, fetcher },
    );

    expect(response.status).toBe(202);
    expect(JSON.parse(String(fetcher.mock.calls[0]![1]?.body))).toEqual(
      complaint,
    );
  });

  it("stops reading a chunked body without Content-Length at the limit", async () => {
    const fetcher = vi.fn<typeof fetch>();
    let chunksPulled = 0;
    const chunk = new TextEncoder().encode("x".repeat(4096));
    const endless = new ReadableStream<Uint8Array>({
      pull(controller) {
        chunksPulled += 1;
        controller.enqueue(chunk);
      },
    });

    const response = await handleIntakeRequest(chunkedRequest(endless), {
      functionsBaseUrl,
      functionsKey,
      fetcher,
    });

    expect(response.status).toBe(400);
    expect(chunksPulled * chunk.byteLength).toBeLessThan(
      maximumBodyBytes + 2 * chunk.byteLength,
    );
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("rejects a body that is not valid UTF-8", async () => {
    const response = await handleIntakeRequest(
      chunkedRequest(new Uint8Array([0x7b, 0xff, 0x7d])),
      { functionsBaseUrl, functionsKey },
    );
    expect(response.status).toBe(400);
  });

  it("maps an upstream timeout to TRANSIENT_PLATFORM", async () => {
    const fetcher = vi.fn<typeof fetch>(
      (_url, init) =>
        new Promise((_resolve, reject) =>
          init?.signal?.addEventListener("abort", () =>
            reject(init.signal?.reason),
          ),
        ),
    );
    const response = await handleIntakeRequest(request(), {
      functionsBaseUrl,
      functionsKey,
      fetcher,
      timeoutMilliseconds: 5,
    });

    expect(response.status).toBe(500);
    expect(await response.json()).toMatchObject({
      code: "TRANSIENT_PLATFORM",
    });
  });

  it.each([
    ["missing", {}],
    ["malformed", { "x-correlation-id": "has spaces <script>" }],
    ["too long", { "x-correlation-id": "c".repeat(101) }],
  ])(
    "replaces a %s correlation id with a server-generated one",
    async (_name, headers) => {
      const fetcher = vi.fn<typeof fetch>(async (_url, init) => {
        const sent = new Headers(init?.headers).get("x-correlation-id")!;
        return Response.json(accepted(sent), { status: 202 });
      });
      const base = request();
      const outgoing = new Headers(base.headers);
      outgoing.delete("x-correlation-id");
      for (const [name, value] of Object.entries(headers))
        outgoing.set(name, value);

      const response = await handleIntakeRequest(
        new Request(base, { headers: outgoing }),
        { functionsBaseUrl, functionsKey, fetcher },
      );

      const correlation = response.headers.get("x-correlation-id")!;
      expect(response.status).toBe(202);
      expect(correlation).toMatch(/^[0-9a-f-]{36}$/);
      expect(
        new Headers(fetcher.mock.calls[0]![1]?.headers).get("x-correlation-id"),
      ).toBe(correlation);
    },
  );

  it("rejects unknown fields before calling the Functions host", async () => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await handleIntakeRequest(
      request({ ...validComplaint, internalRecordId: "not-public" }),
      { functionsBaseUrl, functionsKey, fetcher },
    );
    const text = await response.text();

    expect(response.status).toBe(400);
    expect(JSON.parse(text)).toMatchObject({ code: "VALIDATION" });
    expect(text).not.toContain("not-public");
    expect(fetcher).not.toHaveBeenCalled();
  });

  it.each([
    ["missing idempotency key", { "Idempotency-Key": "" }],
    ["malformed idempotency key", { "Idempotency-Key": "key with spaces" }],
    ["too long idempotency key", { "Idempotency-Key": "k".repeat(101) }],
    ["non-JSON content type", { "Content-Type": "text/plain" }],
    [
      "oversized content length",
      { "Content-Length": String(maximumBodyBytes + 1) },
    ],
  ])("rejects a request with %s", async (_name, headers) => {
    const fetcher = vi.fn<typeof fetch>();
    const response = await handleIntakeRequest(
      request(validComplaint, headers),
      {
        functionsBaseUrl,
        functionsKey,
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
      { functionsBaseUrl, functionsKey },
    );

    expect(response.status).toBe(400);
  });

  it.each([
    ["base URL", { functionsBaseUrl: undefined, functionsKey }],
    ["function key", { functionsBaseUrl, functionsKey: " " }],
  ])(
    "returns 500 UNKNOWN when the Functions %s is not configured",
    async (_name, settings) => {
      const fetcher = vi.fn<typeof fetch>();
      const response = await handleIntakeRequest(request(), {
        ...settings,
        fetcher,
      });

      expect(response.status).toBe(500);
      expect(await response.json()).toMatchObject({
        code: "UNKNOWN",
        correlationId: "corr-server",
      });
      expect(fetcher).not.toHaveBeenCalled();
    },
  );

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
        functionsKey,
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
      functionsKey,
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
      functionsKey,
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
      functionsKey,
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
