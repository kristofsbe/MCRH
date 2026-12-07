import { describe, expect, it } from "vitest";
import { validateComplaint } from "../../src/lib/validation";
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
    expect(result.errors.reporterName).toContain("unsupported");
  });

  it("enforces maximum lengths on optional fields", () => {
    const result = validateComplaint({
      ...validComplaint,
      company: "x".repeat(161),
      serialNumber: "x".repeat(51),
      batchNumber: "x".repeat(51),
      customerImpact: "x".repeat(2001),
    });
    expect(result.errors).toMatchObject({
      company: expect.any(String),
      serialNumber: expect.any(String),
      batchNumber: expect.any(String),
      customerImpact: expect.any(String),
    });
  });
});
