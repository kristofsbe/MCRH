export interface Strings {
  title: string;
  description: string;
  loadingTitle: string;
  loadingDescription: string;
  emptyTitle: string;
  emptyDescription: string;
  noResultsTitle: string;
  noResultsDescription: string;
  errorTitle: string;
  errorDescription: string;
  permissionTitle: string;
  permissionDescription: string;
  metricTotal: string;
  metricOpen: string;
  metricCritical: string;
  metricCriticalOpen: string;
  metricBatches: string;
  filtersLabel: string;
  searchLabel: string;
  searchPlaceholder: string;
  segmentLabel: string;
  segmentAll: string;
  segmentOpen: string;
  segmentCritical: string;
  segmentCriticalOpen: string;
  riskLabel: string;
  riskAll: string;
  clearFilters: string;
  viewLabel: string;
  viewTable: string;
  viewList: string;
  sortLabel: string;
  sortReference: string;
  sortProductBatch: string;
  sortRisk: string;
  sortStatus: string;
  sortImpact: string;
  visualizationTitle: string;
  visualizationDescription: string;
  visualizationBatchSummary: string;
  visualizationRiskSummary: string;
  resultsSummary: string;
  tableCaption: string;
  columnReference: string;
  columnProductBatch: string;
  columnRisk: string;
  columnStatus: string;
  columnImpact: string;
  openComplaint: string;
  sortAscending: string;
  sortDescending: string;
  notAvailable: string;
  riskLow: string;
  riskMedium: string;
  riskHigh: string;
  riskCritical: string;
  pagingLoading: string;
  pagingCapped: string;
}

// Strings come only from the resx file. A missing key shows up as the key
// itself, which the i18n test catches.
export const RESOURCE_KEYS: Record<keyof Strings, string> = {
  title: "Explorer_Title",
  description: "Explorer_Description",
  loadingTitle: "Loading_Title",
  loadingDescription: "Loading_Description",
  emptyTitle: "Empty_Title",
  emptyDescription: "Empty_Description",
  noResultsTitle: "NoResults_Title",
  noResultsDescription: "NoResults_Description",
  errorTitle: "Error_Title",
  errorDescription: "Error_Description",
  permissionTitle: "Permission_Title",
  permissionDescription: "Permission_Description",
  metricTotal: "Metric_Total",
  metricOpen: "Metric_Open",
  metricCritical: "Metric_Critical",
  metricCriticalOpen: "Metric_CriticalOpen",
  metricBatches: "Metric_Batches",
  filtersLabel: "Filters_Label",
  searchLabel: "Search_Label",
  searchPlaceholder: "Search_Placeholder",
  segmentLabel: "Segment_Label",
  segmentAll: "Segment_All",
  segmentOpen: "Segment_Open",
  segmentCritical: "Segment_Critical",
  segmentCriticalOpen: "Segment_CriticalOpen",
  riskLabel: "Risk_Label",
  riskAll: "Risk_All",
  clearFilters: "Clear_Filters",
  viewLabel: "View_Label",
  viewTable: "View_Table",
  viewList: "View_List",
  sortLabel: "Sort_Label",
  sortReference: "Sort_Reference",
  sortProductBatch: "Sort_ProductBatch",
  sortRisk: "Sort_Risk",
  sortStatus: "Sort_Status",
  sortImpact: "Sort_Impact",
  visualizationTitle: "Visualization_Title",
  visualizationDescription: "Visualization_Description",
  visualizationBatchSummary: "Visualization_BatchSummary",
  visualizationRiskSummary: "Visualization_RiskSummary",
  resultsSummary: "Results_Summary",
  tableCaption: "Table_Caption",
  columnReference: "Column_ComplaintReference",
  columnProductBatch: "Column_ProductBatch",
  columnRisk: "Column_Risk",
  columnStatus: "Column_Status",
  columnImpact: "Column_Impact",
  openComplaint: "Open_Complaint",
  sortAscending: "Sort_Ascending",
  sortDescending: "Sort_Descending",
  notAvailable: "Not_Available",
  riskLow: "Risk_Low",
  riskMedium: "Risk_Medium",
  riskHigh: "Risk_High",
  riskCritical: "Risk_Critical",
  pagingLoading: "Paging_Loading",
  pagingCapped: "Paging_Capped",
};

export function resolveStrings(
  resourceService: ComponentFramework.Resources,
): Strings {
  return Object.fromEntries(
    Object.entries(RESOURCE_KEYS).map(([name, key]) => [
      name,
      resourceService.getString(key),
    ]),
  ) as unknown as Strings;
}

export function interpolateResource(
  template: string,
  ...values: (string | number)[]
): string {
  return values.reduce<string>(
    (result, value, index) => result.split(`{${index}}`).join(String(value)),
    template,
  );
}
