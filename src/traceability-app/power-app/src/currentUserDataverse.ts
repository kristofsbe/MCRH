import {
  createDataverseDemoProvider,
  type DataverseComplaintReadService,
  type DataverseGetAllOptions,
} from "../../src/dataverseDemoProvider";
import type { WorkbenchDataProvider } from "../../src/dataProvider";
import { WorkbenchLoadError } from "../../src/types";

interface GeneratedService {
  getAll(options: DataverseGetAllOptions): Promise<{ data?: unknown[] }>;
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
      async load() {
        throw new WorkbenchLoadError(
          "permission",
          "The generated Quality Complaint data source is missing. Add the Quality Complaint data source with pac code add-data-source first.",
        );
      },
    };
  }
  return createDataverseDemoProvider(service);
}

export function findQualityComplaintService(
  modules: Record<string, GeneratedModule>,
): DataverseComplaintReadService | undefined {
  for (const [path, moduleExports] of Object.entries(modules)) {
    if (!path.toLocaleLowerCase().includes("qualitycomplaint")) continue;
    for (const exported of Object.values(moduleExports)) {
      if (hasGetAll(exported)) return exported;
    }
  }
  return undefined;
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
