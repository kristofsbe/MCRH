import { type PagingStatus } from "./view";

// Dataverse returns at most 5,000 rows per page.
export const DATASET_PAGE_SIZE = 5000;
// Metrics are computed in the browser, so stop loading pages at this many rows
// and say so in the view.
export const MAX_LOADED_ROWS = 20000;

export function pagingStatus(
  dataset: ComponentFramework.PropertyTypes.DataSet,
): PagingStatus {
  if (!dataset.paging.hasNextPage) return "complete";
  return dataset.sortedRecordIds.length >= MAX_LOADED_ROWS
    ? "capped"
    : "loading";
}
