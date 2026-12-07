import { describe, expect, it, vi } from "vitest";
import { submitComplaint } from "../../src/lib/intake-client";
import { acceptedComplaint, validComplaint } from "../fixtures/complaint";

describe("submitComplaint", () => {
  it("posts only to the canonical route with required headers", async () => {
    const fetcher = vi
      .fn<typeof fetch>()
      .mockResolvedValue(Response.json(acceptedComplaint, { status: 202 }));
    const result = await submitComplaint(
      validComplaint,
      "corr-1",
      "idem-1",
      fetcher,
    );

    expect(result).toEqual({ kind: "accepted", accepted: acceptedComplaint });
    expect(fetcher).toHaveBeenCalledOnce();
    const [url, options] = fetcher.mock.calls[0]!;
    expect(url).toBe("/api/intake/complaints");
    expect(options?.method).toBe("POST");
    expect(options?.headers).toMatchObject({
      "x-correlation-id": "corr-1",
      "Idempotency-Key": "idem-1",
    });
    expect(options?.signal).toBeInstanceOf(AbortSignal);
    expect(JSON.parse(String(options?.body))).toEqual(validComplaint);
  });

  it("returns a sanitized problem", async () => {
    const problem = {
      type: "/problems/duplicate",
      title: "Already received",
      status: 409,
      code: "DUPLICATE",
      correlationId: "corr-duplicate",
    };
    const result = await submitComplaint(
      validComplaint,
      "corr-2",
      "idem-2",
      vi
        .fn<typeof fetch>()
        .mockResolvedValue(Response.json(problem, { status: 409 })),
    );
    expect(result).toEqual({ kind: "problem", problem });
  });

  it("treats an expanded accepted payload as an invalid response", async () => {
    const response = Response.json(
      { ...acceptedComplaint, environmentUrl: "not-public" },
      { status: 202 },
    );
    const result = await submitComplaint(
      validComplaint,
      "corr-3",
      "idem-3",
      vi.fn<typeof fetch>().mockResolvedValue(response),
    );
    expect(result).toEqual({
      kind: "invalid-response",
      correlationId: "corr-3",
    });
  });

  it("falls back to the response correlation for malformed failures", async () => {
    const response = new Response("not-json", {
      status: 500,
      headers: { "x-correlation-id": "corr-response" },
    });
    const result = await submitComplaint(
      validComplaint,
      "corr-request",
      "idem-4",
      vi.fn<typeof fetch>().mockResolvedValue(response),
    );
    expect(result).toEqual({
      kind: "invalid-response",
      correlationId: "corr-response",
    });
  });
});
