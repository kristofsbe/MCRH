import { describe, expect, it, vi } from "vitest";
import { lifecycleChoices, riskChoices } from "./contracts";
import {
  DATAVERSE_HEADER_QUERY,
  createDataverseProvider,
  type DataverseComplaintReadService,
} from "./dataverseProvider";

// A row as the generated service returns it: choice columns as numbers and
// empty columns as null.
const row = {
  mcrh_name: "QC-20260713-AB12CD34",
  mcrh_legalentity: "BE01",
  mcrh_itemnumber: "PUMP-MX400",
  mcrh_serialnumber: null,
  mcrh_batchnumber: "BATCH-260421",
  mcrh_calculatedrisk: riskChoices.High,
  mcrh_lifecycle: lifecycleChoices.Triage,
  mcrh_closurereadiness: 100000001,
  mcrh_blockercount: 2,
  mcrh_warningcount: null,
  mcrh_closureevaluatedatutc: "2026-07-13T18:30:00Z",
  mcrh_correlationid: "corr-live-1",
  mcrh_integrationstate: 100000000,
  "mcrh_calculatedrisk@OData.Community.Display.V1.FormattedValue": "High",
};

function serviceReturning(
  result: Awaited<ReturnType<DataverseComplaintReadService["getAll"]>>,
): DataverseComplaintReadService {
  return { getAll: vi.fn(async () => result) };
}

describe("Dataverse complaint header provider", () => {
  it("reads header columns and shows them without detail", async () => {
    const service = serviceReturning({ success: true, data: [row] });
    const result = await createDataverseProvider(service).load("ready");

    expect(service.getAll).toHaveBeenCalledWith(DATAVERSE_HEADER_QUERY);
    expect(result.complaints).toEqual([
      {
        reference: "QC-20260713-AB12CD34",
        legalEntity: "BE01",
        itemNumber: "PUMP-MX400",
        serialNumber: undefined,
        batchNumber: "BATCH-260421",
        risk: "High",
        lifecycle: "Triage",
        correlationId: "corr-live-1",
        integrationState: "NotRequired",
        cachedClosure: {
          state: "Blocked",
          blockerCount: 2,
          warningCount: undefined,
          evaluatedAtUtc: "2026-07-13T18:30:00Z",
        },
      },
    ]);
  });

  it("returns an empty list when the user can read no complaints", async () => {
    const result = await createDataverseProvider(
      serviceReturning({ success: true, data: [] }),
    ).load("ready");
    expect(result.complaints).toEqual([]);
  });

  // The SDK reports HTTP failures in the result instead of throwing:
  // { success: false, data: [], error: { message, status, requestId } }.
  it.each([401, 403])(
    "classifies an SDK result with status %i as a permission problem",
    async (status) => {
      const provider = createDataverseProvider(
        serviceReturning({
          success: false,
          data: [],
          error: {
            message: "Principal user is missing prvReadmcrh_qualitycomplaint",
            status,
            requestId: "req-1",
          },
        }),
      );

      await expect(provider.load("ready")).rejects.toMatchObject({
        kind: "permission",
        message: expect.not.stringContaining("prvRead"),
      });
    },
  );

  it("classifies other SDK failures as a load error, not an empty result", async () => {
    const provider = createDataverseProvider(
      serviceReturning({
        success: false,
        data: undefined,
        error: new Error(
          "Failed to retrieve multiple records: network unreachable",
        ),
      }),
    );

    await expect(provider.load("ready")).rejects.toMatchObject({
      kind: "error",
      message:
        "Quality complaints could not be read from Dataverse. No records were changed.",
    });
  });

  it("classifies a thrown permission error", async () => {
    const provider = createDataverseProvider({
      async getAll() {
        throw { status: 403, message: "Forbidden" };
      },
    });
    await expect(provider.load("ready")).rejects.toMatchObject({
      kind: "permission",
    });
  });

  it.each([
    ["a missing required column", { ...row, mcrh_correlationid: null }],
    ["an unknown choice value", { ...row, mcrh_lifecycle: 42 }],
  ])("rejects a row with %s as a sanitized error", async (_name, bad) => {
    const provider = createDataverseProvider(
      serviceReturning({ success: true, data: [row, bad] }),
    );
    await expect(provider.load("ready")).rejects.toMatchObject({
      kind: "error",
    });
  });

  it("does not call Dataverse when already aborted", async () => {
    const service = serviceReturning({ success: true, data: [row] });
    const controller = new AbortController();
    controller.abort();

    await expect(
      createDataverseProvider(service).load("ready", controller.signal),
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(service.getAll).not.toHaveBeenCalled();
  });
});
