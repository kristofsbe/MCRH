import { describe, expect, it } from "vitest";
import {
  adaptClosureEvaluation,
  adaptWorkbenchComplaint,
  adaptWorkbenchComplaints,
  ContractAdapterError,
} from "./adapters";
import { riskChoices } from "./contracts";
import { rawSyntheticComplaints } from "./fixtures";

describe("canonical DTO adapters", () => {
  it("maps Dataverse numeric choices into readable view models", () => {
    const complaint = adaptWorkbenchComplaint(rawSyntheticComplaints[0]);

    expect(complaint.reference).toBe("QC-DEMO-CRITICAL");
    expect(complaint.risk).toBe("Critical");
    expect(complaint.lifecycle).toBe("Investigation");
    expect(complaint.integrationState).toBe("Complete");
    expect(complaint.closure.state).toBe("Blocked");
    expect(complaint.batch?.qualityStatus).toBe("InvestigationRequired");
  });

  it("adapts all stable synthetic seed scenarios", () => {
    const complaints = adaptWorkbenchComplaints(rawSyntheticComplaints);

    expect(complaints.map((item) => item.reference)).toEqual([
      "QC-DEMO-CRITICAL",
      "QC-DEMO-READY",
      "QC-DEMO-BATCH",
      "QC-DEMO-THROTTLE",
      "QC-DEMO-DUPLICATE",
    ]);
  });

  it("derives closure state from the authoritative structured output", () => {
    expect(
      adaptClosureEvaluation({
        ReadyForClosure: true,
        RiskLevel: riskChoices.High,
        BlockingConditionsJson: "[]",
        WarningsJson: '["ERP_SNAPSHOT_STALE"]',
        EvaluatedAtUtc: "2026-07-13T18:30:00.000Z",
        EvaluationVersion: "1.0.0",
      }),
    ).toMatchObject({
      state: "Warning",
      readyForClosure: true,
      riskLevel: "High",
      warnings: [{ code: "ERP_SNAPSHOT_STALE" }],
    });
  });

  it("rejects unknown numeric choices", () => {
    const invalid = structuredClone(rawSyntheticComplaints[0]);
    invalid.complaint.mcrh_calculatedrisk = 42;

    expect(() => adaptWorkbenchComplaint(invalid)).toThrow(
      ContractAdapterError,
    );
  });

  it("rejects edges that reference absent traceability nodes", () => {
    const invalid = structuredClone(rawSyntheticComplaints[0]);
    invalid.traceability.edges[0].targetNodeId = "missing-node";

    expect(() => adaptWorkbenchComplaint(invalid)).toThrow(
      "Traceability edge references a node absent from the response.",
    );
  });

  it("rejects disagreement between cached and evaluated closure state", () => {
    const invalid = structuredClone(rawSyntheticComplaints[1]);
    invalid.closureEvaluation.BlockingConditionsJson = JSON.stringify([
      { code: "ROOT_CAUSE_MISSING", message: "Root cause is missing." },
    ]);

    expect(() => adaptWorkbenchComplaint(invalid)).toThrow(
      "Cached closure readiness does not match the supplied evaluation.",
    );
  });
});
