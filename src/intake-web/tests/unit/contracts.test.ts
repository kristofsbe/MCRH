import { describe, expect, it } from "vitest";
import { parseAccepted, parseProblem } from "../../src/lib/contracts";
import { acceptedComplaint } from "../fixtures/complaint";

describe("public response parsers", () => {
  it("accepts only the three-field accepted DTO", () => {
    expect(parseAccepted(acceptedComplaint)).toEqual(acceptedComplaint);
    expect(
      parseAccepted({ ...acceptedComplaint, internalRecordId: "not-public" }),
    ).toBeNull();
    expect(
      parseAccepted({ ...acceptedComplaint, complaintReference: "invalid" }),
    ).toBeNull();
  });

  it("accepts sanitized problem details and rejects extras", () => {
    const problem = {
      type: "/problems/throttled",
      title: "Try later",
      status: 429,
      code: "THROTTLED",
      correlationId: "corr-429",
      retryAfterSeconds: 2,
    };
    expect(parseProblem(problem)).toEqual(problem);
    expect(parseProblem({ ...problem, stackTrace: "not-public" })).toBeNull();
  });
});
