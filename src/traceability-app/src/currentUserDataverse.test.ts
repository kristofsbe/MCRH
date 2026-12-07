import { describe, expect, it, vi } from "vitest";
import { findQualityComplaintService } from "../power-app/src/currentUserDataverse";

const path = "./generated/services/Mcrh_qualitycomplaintsService.ts";

describe("Power Apps generated-service lookup", () => {
  it("uses the generated Quality Complaint service", () => {
    const service = { getAll: vi.fn() };
    expect(
      findQualityComplaintService({
        "./generated/services/AccountsService.ts": {
          AccountsService: { getAll: vi.fn() },
        },
        [path]: { Mcrh_qualitycomplaintsService: service },
      }),
    ).toBe(service);
  });

  it("does not pick a service whose name only contains the table name", () => {
    expect(
      findQualityComplaintService({
        "./generated/services/Mcrh_qualitycomplaintnotesService.ts": {
          Mcrh_qualitycomplaintnotesService: { getAll: vi.fn() },
        },
        [path]: { SomethingElse: { getAll: vi.fn() } },
      }),
    ).toBeUndefined();
  });
});
