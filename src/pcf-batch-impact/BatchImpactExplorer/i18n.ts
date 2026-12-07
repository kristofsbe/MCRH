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
  navigationError: string;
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
  partialData: string;
}

const resources: Record<keyof Strings, string> = {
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
  navigationError: "Navigation_Error",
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
  partialData: "Partial_Data",
};

export const DEFAULT_STRINGS: Strings = {
  title: "Batch impact",
  description: "Quality Complaints grouped by legal entity, product and batch.",
  loadingTitle: "Loading batch impact",
  loadingDescription: "Complaint records and metrics are being prepared.",
  emptyTitle: "No complaints to show",
  emptyDescription: "The selected Quality Complaint view has no records.",
  noResultsTitle: "No matching complaints",
  noResultsDescription: "Change or clear the filters to show complaints.",
  errorTitle: "Batch impact is unavailable",
  errorDescription:
    "The complaint dataset could not be loaded. Refresh the view or contact an administrator.",
  permissionTitle: "Access is required",
  permissionDescription:
    "You do not have permission to read the complaint data used by this control.",
  navigationError:
    "The complaint form could not be opened. Try again or use the standard view.",
  metricTotal: "Total complaints",
  metricOpen: "Open",
  metricCritical: "Critical",
  metricCriticalOpen: "Critical and open",
  metricBatches: "Affected batches",
  filtersLabel: "Filter complaints",
  searchLabel: "Search",
  searchPlaceholder: "Reference, product, batch or impact",
  segmentLabel: "Segment",
  segmentAll: "All complaints",
  segmentOpen: "Open complaints",
  segmentCritical: "Critical complaints",
  segmentCriticalOpen: "Critical and open",
  riskLabel: "Risk",
  riskAll: "All risk levels",
  clearFilters: "Clear filters",
  viewLabel: "Result layout",
  viewTable: "Table",
  viewList: "List",
  sortLabel: "Sort by",
  sortReference: "Complaint reference",
  sortProductBatch: "Product and batch",
  sortRisk: "Risk",
  sortStatus: "Status",
  sortImpact: "Customer impact",
  visualizationTitle: "Top batch segments",
  visualizationDescription:
    "Compact distribution of risk across the most impacted batches.",
  visualizationBatchSummary: "{0}: {1} total, {2} open, {3} critical",
  visualizationRiskSummary: "{0}: {1}",
  resultsSummary: "{0} of {1} complaints shown.",
  tableCaption:
    "Filtered Quality Complaints. Activate a row or complaint reference to open the standard form.",
  columnReference: "Complaint reference",
  columnProductBatch: "Product and batch",
  columnRisk: "Risk",
  columnStatus: "Status",
  columnImpact: "Customer impact",
  openComplaint: "Open complaint {0}",
  sortAscending: "Sorted ascending",
  sortDescending: "Sorted descending",
  notAvailable: "Not available",
  riskLow: "Low",
  riskMedium: "Medium",
  riskHigh: "High",
  riskCritical: "Critical",
  partialData: "Metrics cover the records currently loaded by the platform.",
};

export function resolveStrings(
  resourceService: ComponentFramework.Resources,
): Strings {
  return Object.fromEntries(
    (Object.keys(resources) as (keyof Strings)[]).map((name) => {
      const resource = resourceService.getString(resources[name]);
      return [
        name,
        resource && resource !== resources[name]
          ? resource
          : DEFAULT_STRINGS[name],
      ];
    }),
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
