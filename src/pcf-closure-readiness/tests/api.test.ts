import { describe, expect, it, vi } from "vitest";

import {
  buildEvaluationPath,
  ClosureApiError,
  DataverseClosureApi,
  isAbortError,
  normalizeGuid,
} from "../ClosureReadiness/api";

const complaintId = "11111111-1111-4111-8111-111111111111";
const responsePayload = {
  BlockingConditionsJson: "[]",
  EvaluatedAtUtc: "2026-07-13T20:30:00Z",
  EvaluationVersion: "1.0.0",
  ReadyForClosure: true,
  WarningsJson: "[]",
};

describe("DataverseClosureApi", () => {
  it("posts the entity-bound custom API using same-origin authentication", async () => {
    const fetcher = vi.fn(
      async () =>
        new Response(JSON.stringify(responsePayload), {
          headers: { "Content-Type": "application/json" },
          status: 200,
        }),
    );
    const api = new DataverseClosureApi(fetcher);

    await expect(api.evaluate(complaintId)).resolves.toEqual(responsePayload);
    expect(fetcher).toHaveBeenCalledWith(buildEvaluationPath(complaintId), {
      body: "{}",
      credentials: "same-origin",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/json; charset=utf-8",
        "OData-MaxVersion": "4.0",
        "OData-Version": "4.0",
      },
      method: "POST",
      signal: undefined,
    });
  });

  it("classifies permission, server, invalid JSON, and network failures", async () => {
    const permission = new DataverseClosureApi(
      vi.fn(async () => new Response(null, { status: 403 })),
    );
    await expect(permission.evaluate(complaintId)).rejects.toMatchObject({
      kind: "permission",
      status: 403,
    });

    const server = new DataverseClosureApi(vi.fn(async () => new Response(null, { status: 500 })));
    await expect(server.evaluate(complaintId)).rejects.toMatchObject({
      kind: "server",
      status: 500,
    });

    const invalidJson = new DataverseClosureApi(
      vi.fn(async () => new Response("not-json", { status: 200 })),
    );
    await expect(invalidJson.evaluate(complaintId)).rejects.toMatchObject({
      kind: "invalid-response",
    });

    const network = new DataverseClosureApi(
      vi.fn(async () => {
        throw new TypeError("synthetic network error");
      }),
    );
    await expect(network.evaluate(complaintId)).rejects.toMatchObject({ kind: "network" });
  });

  it("rejects an ID that normalizeGuid did not produce before making a request", async () => {
    const fetcher = vi.fn();
    const api = new DataverseClosureApi(fetcher);

    for (const id of ["not-a-guid", `{${complaintId.toUpperCase()}}`]) {
      const failure = api.evaluate(id);
      await expect(failure).rejects.toBeInstanceOf(ClosureApiError);
      await expect(failure).rejects.toMatchObject({ kind: "invalid-argument" });
    }
    expect(fetcher).not.toHaveBeenCalled();
  });

  it("normalizes braced, upper-case and missing IDs", () => {
    expect(normalizeGuid(` {${complaintId.toUpperCase()}} `)).toBe(complaintId);
    expect(normalizeGuid("")).toBeNull();
    expect(normalizeGuid(null)).toBeNull();
    expect(normalizeGuid(undefined)).toBeNull();
  });

  it("does not translate request cancellation into a network error", async () => {
    const abortError = new DOMException("Aborted", "AbortError");
    const api = new DataverseClosureApi(
      vi.fn(async () => {
        throw abortError;
      }),
    );

    await expect(api.evaluate(complaintId)).rejects.toBe(abortError);
    expect(isAbortError(abortError)).toBe(true);
    expect(isAbortError(new Error("other"))).toBe(false);
  });
});
