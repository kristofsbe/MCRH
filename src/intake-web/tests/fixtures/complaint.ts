import type {
  PublicComplaintAccepted,
  PublicComplaintRequest,
} from "../../src/lib/contracts";

export const validComplaint: PublicComplaintRequest = {
  reporterName: "Taylor Example",
  reporterEmail: "taylor@example.test",
  company: "Example Manufacturing",
  legalEntity: "BE01",
  itemNumber: "ITEM-100",
  serialNumber: "SERIAL-200",
  batchNumber: "BATCH-300",
  description: "The synthetic product stopped during a controlled test.",
  perceivedSeverity: "Major",
  customerImpact: "A synthetic production line paused for ten minutes.",
  consentAccepted: true,
  sourcePage: "/",
};

export const acceptedComplaint: PublicComplaintAccepted = {
  complaintReference: "QC-1001",
  correlationId: "correlation-test-1001",
  acceptedAtUtc: "2026-07-13T18:00:00Z",
};
