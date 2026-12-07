import { describe, expect, it, vi } from "vitest";
import {
  buildComplaintFormOptions,
  openComplaint,
} from "../BatchImpactExplorer/navigation";

describe("standard form navigation", () => {
  it("targets the canonical Quality Complaint table and normalizes the record id", () => {
    expect(
      buildComplaintFormOptions("{11111111-1111-4111-8111-111111111111}"),
    ).toEqual({
      entityName: "mcrh_qualitycomplaint",
      entityId: "11111111-1111-4111-8111-111111111111",
    });
  });

  it("opens the standard form through the platform navigation service", async () => {
    const openForm = vi.fn().mockResolvedValue(undefined);
    await openComplaint({ openForm }, "record-id");
    expect(openForm).toHaveBeenCalledWith({
      entityName: "mcrh_qualitycomplaint",
      entityId: "record-id",
    });
  });
});
