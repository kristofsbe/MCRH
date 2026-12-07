import { describe, expect, it } from "vitest";
import { fieldLimits, validateComplaint } from "../../src/lib/validation";
import { validComplaint } from "../fixtures/complaint";

describe("validateComplaint", () => {
  it("normalizes and accepts the public request", () => {
    const result = validateComplaint({
      ...validComplaint,
      reporterName: "  Taylor Example  ",
      legalEntity: "be01",
    });

    expect(result.errors).toEqual({});
    expect(result.payload).toEqual(validComplaint);
  });

  it("omits empty optional properties", () => {
    const result = validateComplaint({
      ...validComplaint,
      company: "",
      serialNumber: "",
      batchNumber: "",
      customerImpact: "",
    });

    expect(result.payload).not.toHaveProperty("company");
    expect(result.payload).not.toHaveProperty("serialNumber");
    expect(result.payload).not.toHaveProperty("batchNumber");
    expect(result.payload).not.toHaveProperty("customerImpact");
  });

  it("returns field errors for every required constraint", () => {
    const result = validateComplaint({
      reporterName: "",
      reporterEmail: "not-an-email",
      legalEntity: "x!",
      itemNumber: "",
      description: "short",
      perceivedSeverity: "Catastrophic",
      consentAccepted: false,
      sourcePage: "",
    });

    expect(result.payload).toBeNull();
    expect(result.errors).toMatchObject({
      reporterName: expect.any(String),
      reporterEmail: expect.any(String),
      legalEntity: expect.any(String),
      itemNumber: expect.any(String),
      description: expect.any(String),
      perceivedSeverity: expect.any(String),
      consentAccepted: expect.any(String),
      sourcePage: expect.any(String),
    });
  });

  it("rejects additional public fields", () => {
    const result = validateComplaint({
      ...validComplaint,
      recordId: "00000000-0000-0000-0000-000000000000",
    });
    expect(result.payload).toBeNull();
    expect(result.errors).toEqual({
      form: "Remove unsupported complaint data.",
    });
  });

  it("reports a non-object body as a form-level error", () => {
    expect(validateComplaint(["not", "an", "object"]).errors).toEqual({
      form: "Enter the complaint details.",
    });
  });

  it.each(Object.entries(fieldLimits))(
    "accepts %s at its maximum length and rejects one more",
    (field, limit) => {
      const atLimit =
        field === "reporterEmail"
          ? `${"a".repeat(limit.max - "@example.test".length)}@example.test`
          : "x".repeat(limit.max);
      const overLimit =
        field === "reporterEmail" ? `a${atLimit}` : `${atLimit}x`;

      expect(
        validateComplaint({ ...validComplaint, [field]: atLimit }).errors,
      ).toEqual({});
      expect(
        validateComplaint({ ...validComplaint, [field]: overLimit }).errors,
      ).toHaveProperty(field);
    },
  );

  it("counts length in UTF-16 code units, like the Functions host", () => {
    // Each emoji is two UTF-16 code units, so 1,001 of them exceed 2,000.
    const result = validateComplaint({
      ...validComplaint,
      description: "\u{1F527}".repeat(1001),
    });
    expect(result.errors).toHaveProperty("description");
  });

  it("applies the minimum description length after trimming", () => {
    const result = validateComplaint({
      ...validComplaint,
      description: "   too short   ",
    });
    expect(result.errors).toHaveProperty("description");
  });
});
