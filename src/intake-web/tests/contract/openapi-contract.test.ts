import { readFile } from "node:fs/promises";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";
import {
  acceptedFields,
  complaintRequestFields,
  opaqueHeaderPattern,
  perceivedSeverities,
  problemCodes,
} from "../../src/lib/contracts";
import { fieldLimits, legalEntityPattern } from "../../src/lib/validation";

type Schema = {
  properties?: Record<string, Schema>;
  required?: string[];
  additionalProperties?: boolean;
  enum?: unknown[];
  minLength?: number;
  maxLength?: number;
  pattern?: string;
};

interface Parameter {
  name: string;
  schema: Schema;
}

const openApiPath = fileURLToPath(
  new URL("../../../../integration/openapi.json", import.meta.url),
);

// Read at test time: integration/openapi.json is the shared contract with the
// Functions host, so any drift in names or limits fails here.
async function openApi(): Promise<{
  security?: unknown;
  paths: Record<string, Record<string, Record<string, unknown>>>;
  components: {
    schemas: Record<string, Schema>;
    parameters: Record<string, Parameter>;
  };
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

  it("uses the same field length limits and patterns", async () => {
    const properties = (await openApi()).components.schemas
      .PublicComplaintRequest!.properties!;

    for (const [field, limit] of Object.entries(fieldLimits)) {
      const schema = properties[field]!;
      expect({ field, min: schema.minLength, max: schema.maxLength }).toEqual({
        field,
        min: "min" in limit ? limit.min : undefined,
        max: limit.max,
      });
    }
    expect(properties.legalEntity!.pattern).toBe(legalEntityPattern.source);
    const limitedInOpenApi = Object.keys(properties).filter(
      (field) => properties[field]!.maxLength !== undefined,
    );
    expect(limitedInOpenApi.sort()).toEqual(Object.keys(fieldLimits).sort());
  });

  it("uses the same header patterns", async () => {
    const { parameters } = (await openApi()).components;
    for (const name of ["CorrelationId", "IdempotencyKey"]) {
      expect(parameters[name]!.schema.pattern, name).toBe(
        opaqueHeaderPattern.source,
      );
    }
  });

  it("posts to the function-key protected operation with correlation and idempotency headers", async () => {
    const document = await openApi();
    const operation = document.paths["/api/intake/complaints"]?.post;

    expect(operation?.operationId).toBe("submitComplaint");
    // The operation inherits the document-wide function-key requirement.
    expect(operation?.security ?? document.security).toEqual([
      { functionKey: [] },
    ]);
    expect(
      (operation?.parameters as { $ref: string }[]).map((p) => p.$ref),
    ).toEqual([
      "#/components/parameters/CorrelationId",
      "#/components/parameters/IdempotencyKey",
    ]);
    expect(Object.keys(operation?.responses as object)).toContain("202");
  });
});
