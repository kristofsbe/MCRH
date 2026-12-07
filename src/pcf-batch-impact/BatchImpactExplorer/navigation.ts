import { QUALITY_COMPLAINT_TABLE } from "./domain";

export interface ComplaintFormOptions {
  entityName: typeof QUALITY_COMPLAINT_TABLE;
  entityId: string;
}

export interface NavigationLike {
  openForm(options: ComplaintFormOptions): Promise<unknown>;
}

export function buildComplaintFormOptions(
  recordId: string,
): ComplaintFormOptions {
  return {
    entityName: QUALITY_COMPLAINT_TABLE,
    entityId: recordId.replace(/[{}]/g, ""),
  };
}

export async function openComplaint(
  navigation: NavigationLike,
  recordId: string,
): Promise<void> {
  await navigation.openForm(buildComplaintFormOptions(recordId));
}
