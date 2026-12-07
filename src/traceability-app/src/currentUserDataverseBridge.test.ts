import { describe, expect, it, vi } from "vitest";
import { findQualityComplaintService } from "../power-app/src/currentUserDataverse";

describe("Power Apps generated-service bridge", () => {
  it("discovers only a generated Quality Complaint read service", async () => {
    const getAll = vi.fn(async () => ({ data: [] }));
    const service = findQualityComplaintService({
      "./generated/services/AccountsService.ts": {
        AccountsService: { getAll: vi.fn() },
      },
      "./generated/services/Mcrh_qualitycomplaintsService.ts": {
        Mcrh_qualitycomplaintsService: { getAll },
      },
    });

    expect(service).toBeDefined();
    await service?.getAll({
      select: ["mcrh_name"],
      filter: "mcrh_name eq 'QC-DEMO-READY'",
      orderBy: ["mcrh_name asc"],
      top: 1,
    });
    expect(getAll).toHaveBeenCalledOnce();
  });

  it("does not fall back to an unrelated generated service", () => {
    const service = findQualityComplaintService({
      "./generated/services/AccountsService.ts": {
        AccountsService: { getAll: vi.fn() },
      },
    });
    expect(service).toBeUndefined();
  });
});
