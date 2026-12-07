import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  acceptedFields,
  complaintRequestFields,
  perceivedSeverities,
  problemCodes,
} from "../../src/lib/contracts";

type Schema = {
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: unknown[];
};

const openApiPath = fileURLToPath(
  new URL("../../../../integration/openapi.json", import.meta.url),
);

async function openApi(): Promise<{
  paths: Record<string, Record<string, Record<string, unknown>>>;
  components: { schemas: Record<string, Schema> };
}> {
  return JSON.parse(await readFile(openApiPath, "utf8"));
}

describe("intake contract matches integration/openapi.json", () => {
  it("uses the same request, accepted and problem fields", async () => {
    const { schemas } = (await openApi()).components;
    const request = schemas.PublicComplaintRequest!;
    const accepted = schemas.PublicComplaintAccepted!;

    expect(Object.keys(request.properties!).sort()).toEqual(
      [...complaintRequestFields].sort(),
    );
    expect(Object.keys(accepted.properties!).sort()).toEqual(
      [...acceptedFields].sort(),
    );
    expect(request.additionalProperties).toBe(false);
    expect(accepted.additionalProperties).toBe(false);
    expect(schemas.PerceivedSeverity!.enum).toEqual([...perceivedSeverities]);
    expect(schemas.ProblemDetails!.properties!.code!.enum).toEqual([
      ...problemCodes,
    ]);
  });

  it("posts to the documented operation with correlation and idempotency headers", async () => {
    const operation = (await openApi()).paths["/api/intake/complaints"]?.post;

    expect(operation?.operationId).toBe("submitComplaint");
    expect(operation?.security).toEqual([]);
    expect(
      (operation?.parameters as { $ref: string }[]).map((p) => p.$ref),
    ).toEqual([
      "#/components/parameters/CorrelationId",
      "#/components/parameters/IdempotencyKey",
    ]);
    expect(Object.keys(operation?.responses as object).sort()).toEqual([
      "202",
      "400",
      "409",
      "429",
      "500",
    ]);
  });

  it("browser and server code only call the intake route", async () => {
    for (const file of [
      "../../src/lib/intake-client.ts",
      "../../src/lib/server/intake-endpoint.ts",
    ]) {
      const source = await readFile(
        fileURLToPath(new URL(file, import.meta.url)),
        "utf8",
      );
      expect(source).toContain("/api/intake/complaints");
      expect(source).not.toContain("/api/fno/");
      expect(source).not.toContain("x-functions-key");
    }
  });
});
