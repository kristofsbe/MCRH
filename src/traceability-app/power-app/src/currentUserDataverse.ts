import type {
  IOperationOptions,
  IOperationResult,
} from "@microsoft/power-apps/data";
import type { WorkbenchDataProvider } from "../../src/dataProvider";
import {
  createDataverseProvider,
  type DataverseComplaintReadService,
} from "../../src/dataverseProvider";
import { WorkbenchLoadError } from "../../src/types";

/**
 * File and export name that `pac code add-data-source -a dataverse -t
 * mcrh_qualitycomplaint` generates (entity set name + "Service").
 */
export const generatedServiceName = "Mcrh_qualitycomplaintsService";
const generatedServicePath = `./generated/services/${generatedServiceName}.ts`;

/** Shape of the generated service, typed with the SDK's own result type. */
interface GeneratedService {
  getAll(options?: IOperationOptions): Promise<IOperationResult<unknown[]>>;
}

type GeneratedModule = Record<string, unknown>;

const generatedModules = import.meta.glob<GeneratedModule>(
  "./generated/services/*Service.ts",
  { eager: true },
);

export function createCurrentUserDataverseProvider(): WorkbenchDataProvider {
  const service = findQualityComplaintService(generatedModules);
  if (!service) {
    return {
      source: "dataverse",
      async load() {
        throw new WorkbenchLoadError(
          "error",
          "The generated Quality Complaint data source is missing. Add it with pac code add-data-source first.",
        );
      },
    };
  }
  return createDataverseProvider(service);
}

export function findQualityComplaintService(
  modules: Record<string, GeneratedModule>,
): DataverseComplaintReadService | undefined {
  const exported = modules[generatedServicePath]?.[generatedServiceName];
  // Returning a GeneratedService where a DataverseComplaintReadService is
  // expected makes the typecheck confirm the two shapes are compatible.
  return hasGetAll(exported) ? exported : undefined;
}

function hasGetAll(value: unknown): value is GeneratedService {
  if (
    (typeof value !== "object" || value === null) &&
    typeof value !== "function"
  ) {
    return false;
  }
  return typeof (value as { getAll?: unknown }).getAll === "function";
}
