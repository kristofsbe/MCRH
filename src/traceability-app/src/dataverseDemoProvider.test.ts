import { describe, expect, it, vi } from "vitest";
import { rawSyntheticComplaints } from "./fixtures";
import {
  DATAVERSE_DEMO_QUERY,
  createDataverseDemoProvider,
  type DataverseComplaintReadService,
} from "./dataverseDemoProvider";

function serviceWithNamedRows(): DataverseComplaintReadService {
  return {
    getAll: vi.fn(async () => ({
      data: rawSyntheticComplaints.map(({ complaint }) => ({
        mcrh_name: complaint.mcrh_name,
        mcrh_legalentity: complaint.mcrh_legalentity,
        mcrh_itemnumber: complaint.mcrh_itemnumber,
        mcrh_batchnumber: complaint.mcrh_batchnumber,
        mcrh_description: `LIVE NARRATIVE MUST NOT RENDER: ${complaint.mcrh_name}`,
        mcrh_customerimpact: "LIVE CUSTOMER IMPACT MUST NOT RENDER",
      })),
    })),
  };
}

describe("current-user Dataverse demo provider", () => {
  it("requires every seed fingerprint and never queries or renders live narratives", async () => {
    const service = serviceWithNamedRows();
    const result = await createDataverseDemoProvider(service).load("ready");

    expect(service.getAll).toHaveBeenCalledWith(DATAVERSE_DEMO_QUERY);
    expect(DATAVERSE_DEMO_QUERY.select).not.toContain("mcrh_reportername");
    expect(DATAVERSE_DEMO_QUERY.select).not.toContain("mcrh_reporteremail");
    expect(DATAVERSE_DEMO_QUERY.select).not.toContain("mcrh_closurereadiness");
    expect(DATAVERSE_DEMO_QUERY.select).not.toContain("mcrh_description");
    expect(DATAVERSE_DEMO_QUERY.select).not.toContain("mcrh_customerimpact");
    expect(DATAVERSE_DEMO_QUERY.filter).toContain("QC-DEMO-CRITICAL");
    expect(DATAVERSE_DEMO_QUERY.filter).toContain("BATCH-260421");
    expect(result.source).toBe("dataverse-demo");
    expect(result.syntheticSeedVerified).toBe(true);
    expect(result.complaints).toHaveLength(5);
    expect(JSON.stringify(result)).not.toContain("LIVE NARRATIVE");
    expect(JSON.stringify(result)).not.toContain("LIVE CUSTOMER IMPACT");
    expect(result.notice).toContain("reviewed synthetic fixtures");
  });

  it("renders no details when one row does not match its seed fingerprint", async () => {
    const rows = rawSyntheticComplaints.map(({ complaint }) => ({
      mcrh_name: complaint.mcrh_name,
      mcrh_legalentity: complaint.mcrh_legalentity,
      mcrh_itemnumber: complaint.mcrh_itemnumber,
      mcrh_batchnumber:
        complaint.mcrh_name === "QC-DEMO-READY"
          ? "UNPROVEN-LIVE-BATCH"
          : complaint.mcrh_batchnumber,
      mcrh_description: "UNPROVEN LIVE NARRATIVE",
    }));
    const provider = createDataverseDemoProvider({
      async getAll() {
        return { data: rows };
      },
    });

    const result = await provider.load("ready");
    expect(result.complaints).toEqual([]);
    expect(result.syntheticSeedVerified).toBe(false);
    expect(result.notice).toContain("Synthetic seed proof failed");
    expect(JSON.stringify(result)).not.toContain("UNPROVEN LIVE NARRATIVE");
  });

  it("fails closed when the result is incomplete or contains a duplicate", async () => {
    const rows = rawSyntheticComplaints.map(({ complaint }) => ({
      mcrh_name: complaint.mcrh_name,
      mcrh_legalentity: complaint.mcrh_legalentity,
      mcrh_itemnumber: complaint.mcrh_itemnumber,
      mcrh_batchnumber: complaint.mcrh_batchnumber,
    }));
    const provider = createDataverseDemoProvider({
      async getAll() {
        return { data: [rows[0], rows[0], ...rows.slice(2)] };
      },
    });

    await expect(provider.load("ready")).resolves.toMatchObject({
      complaints: [],
      syntheticSeedVerified: false,
    });
  });

  it("classifies a Dataverse authorization failure without exposing details", async () => {
    const provider = createDataverseDemoProvider({
      async getAll() {
        throw { status: 403, message: "Sensitive provider detail" };
      },
    });

    await expect(provider.load("ready")).rejects.toMatchObject({
      kind: "permission",
      message: expect.not.stringContaining("Sensitive provider detail"),
    });
  });

  it("uses only a successful live snapshot for offline display", async () => {
    const provider = createDataverseDemoProvider(serviceWithNamedRows());
    await expect(provider.load("offline")).rejects.toMatchObject({
      kind: "error",
    });

    await provider.load("ready");
    const cached = await provider.load("offline");
    expect(cached.stale).toBe(true);
    expect(cached.source).toBe("dataverse-demo");
    expect(cached.notice).toContain("last successful canonical seed proof");
  });

  it("rejects malformed rows as a sanitized read error", async () => {
    const provider = createDataverseDemoProvider({
      async getAll() {
        return { data: [{ mcrh_name: "QC-DEMO-READY" }] };
      },
    });

    await expect(provider.load("ready")).rejects.toMatchObject({
      kind: "error",
      message:
        "The current-user Dataverse snapshot could not be loaded. No records were changed.",
    });
  });
});
