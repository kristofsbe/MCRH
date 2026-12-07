import {
  DEFAULT_STATE,
  type ExplorerState,
  type ExplorerViewModel,
  type ComplaintRow,
  type SortField,
  type RiskName,
  type BatchGroup,
  riskName,
} from "./domain";
import { interpolateResource, type Strings } from "./i18n";

export type RenderModel =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "permission" }
  | { kind: "error" }
  | {
      kind: "ready";
      explorer: ExplorerViewModel;
      state: ExplorerState;
      navigationError: boolean;
      partial: boolean;
    };

export interface ViewActions {
  updateState(patch: Partial<ExplorerState>): void;
  openComplaint(recordId: string): void;
}

interface SortColumn {
  field: SortField;
  label: string;
}

export function renderControl(
  container: HTMLDivElement,
  model: RenderModel,
  strings: Strings,
  actions: ViewActions,
): void {
  const shell = element("section", "mcrh-explorer");
  shell.setAttribute("aria-labelledby", "mcrh-batch-impact-title");
  shell.append(renderHeader(strings));

  if (model.kind !== "ready") {
    shell.append(renderDatasetState(model, strings));
    container.replaceChildren(shell);
    return;
  }

  if (model.navigationError) {
    const alert = element(
      "div",
      "mcrh-alert mcrh-alert--error",
      strings.navigationError,
    );
    alert.setAttribute("role", "alert");
    shell.append(alert);
  }

  if (model.partial) {
    const notice = element("p", "mcrh-partial-notice", strings.partialData);
    notice.setAttribute("role", "status");
    shell.append(notice);
  }

  shell.append(renderMetrics(model.explorer, strings));
  shell.append(renderFilters(model.state, strings, actions));

  if (model.explorer.rows.length === 0) {
    shell.append(
      renderState(
        strings.noResultsTitle,
        strings.noResultsDescription,
        "search",
      ),
    );
  } else {
    shell.append(renderVisualization(model.explorer.groups, strings));
    shell.append(renderResults(model.explorer, model.state, strings, actions));
  }

  container.replaceChildren(shell);
}

function renderHeader(strings: Strings): HTMLElement {
  const header = element("header", "mcrh-header");
  const eyebrow = element("p", "mcrh-eyebrow", "MCRH");
  const title = element("h2", "mcrh-title", strings.title);
  title.id = "mcrh-batch-impact-title";
  header.append(
    eyebrow,
    title,
    element("p", "mcrh-description", strings.description),
  );
  return header;
}

function renderDatasetState(
  model: Exclude<RenderModel, { kind: "ready" }>,
  strings: Strings,
): HTMLElement {
  switch (model.kind) {
    case "loading":
      return renderState(
        strings.loadingTitle,
        strings.loadingDescription,
        "loading",
      );
    case "empty":
      return renderState(strings.emptyTitle, strings.emptyDescription, "empty");
    case "permission":
      return renderState(
        strings.permissionTitle,
        strings.permissionDescription,
        "permission",
        true,
      );
    case "error":
      return renderState(
        strings.errorTitle,
        strings.errorDescription,
        "error",
        true,
      );
  }
}

function renderState(
  title: string,
  description: string,
  icon: "loading" | "empty" | "permission" | "error" | "search",
  alert = false,
): HTMLElement {
  const wrapper = element("div", `mcrh-state mcrh-state--${icon}`);
  wrapper.setAttribute("role", alert ? "alert" : "status");
  wrapper.setAttribute("aria-live", "polite");
  const marker = element(
    "span",
    "mcrh-state__marker",
    icon === "loading" ? "…" : "◇",
  );
  marker.setAttribute("aria-hidden", "true");
  const copy = element("div", "mcrh-state__copy");
  copy.append(
    element("h3", "mcrh-state__title", title),
    element("p", "", description),
  );
  wrapper.append(marker, copy);
  return wrapper;
}

function renderMetrics(
  model: ExplorerViewModel,
  strings: Strings,
): HTMLElement {
  const metrics = element("ul", "mcrh-metrics");
  metrics.setAttribute("aria-label", strings.title);
  const values: [string, number, string][] = [
    [strings.metricTotal, model.summary.total, "total"],
    [strings.metricOpen, model.summary.open, "open"],
    [strings.metricCritical, model.summary.critical, "critical"],
    [strings.metricCriticalOpen, model.summary.criticalOpen, "critical-open"],
    [strings.metricBatches, model.summary.batches, "batches"],
  ];

  for (const [label, value, tone] of values) {
    const item = element("li", `mcrh-metric mcrh-metric--${tone}`);
    item.append(
      element("span", "mcrh-metric__label", label),
      element("strong", "", String(value)),
    );
    metrics.append(item);
  }
  return metrics;
}

function renderFilters(
  state: ExplorerState,
  strings: Strings,
  actions: ViewActions,
): HTMLElement {
  const form = element("form", "mcrh-filters");
  form.setAttribute("aria-label", strings.filtersLabel);
  form.addEventListener("submit", (event) => event.preventDefault());

  const search = element("input", "mcrh-input");
  search.id = "mcrh-batch-search";
  search.type = "search";
  search.value = state.search;
  search.placeholder = strings.searchPlaceholder;
  search.autocomplete = "off";
  search.addEventListener("input", () =>
    actions.updateState({ search: search.value }),
  );
  form.append(field(strings.searchLabel, search));

  const segment = select(
    "mcrh-batch-segment",
    [
      ["all", strings.segmentAll],
      ["open", strings.segmentOpen],
      ["critical", strings.segmentCritical],
      ["criticalOpen", strings.segmentCriticalOpen],
    ],
    state.segment,
  );
  segment.addEventListener("change", () =>
    actions.updateState({ segment: segment.value as ExplorerState["segment"] }),
  );
  form.append(field(strings.segmentLabel, segment));

  const risk = select(
    "mcrh-batch-risk",
    [
      ["all", strings.riskAll],
      ["Low", strings.riskLow],
      ["Medium", strings.riskMedium],
      ["High", strings.riskHigh],
      ["Critical", strings.riskCritical],
    ],
    state.risk,
  );
  risk.addEventListener("change", () =>
    actions.updateState({ risk: risk.value as ExplorerState["risk"] }),
  );
  form.append(field(strings.riskLabel, risk));

  const sort = select(
    "mcrh-batch-sort",
    [
      ["reference", strings.sortReference],
      ["productBatch", strings.sortProductBatch],
      ["risk", strings.sortRisk],
      ["status", strings.sortStatus],
      ["impact", strings.sortImpact],
    ],
    state.sortField,
  );
  sort.addEventListener("change", () =>
    actions.updateState({ sortField: sort.value as SortField }),
  );
  form.append(field(strings.sortLabel, sort));

  const direction = element(
    "button",
    "mcrh-button mcrh-button--icon",
    state.sortDirection === "asc" ? "↑" : "↓",
  );
  direction.type = "button";
  direction.setAttribute(
    "aria-label",
    state.sortDirection === "asc"
      ? strings.sortAscending
      : strings.sortDescending,
  );
  direction.addEventListener("click", () =>
    actions.updateState({
      sortDirection: state.sortDirection === "asc" ? "desc" : "asc",
    }),
  );
  form.append(field(" ", direction));

  const clear = element(
    "button",
    "mcrh-button mcrh-button--secondary",
    strings.clearFilters,
  );
  clear.type = "button";
  clear.disabled =
    state.search === DEFAULT_STATE.search &&
    state.segment === DEFAULT_STATE.segment &&
    state.risk === DEFAULT_STATE.risk;
  clear.addEventListener("click", () =>
    actions.updateState({
      search: DEFAULT_STATE.search,
      segment: DEFAULT_STATE.segment,
      risk: DEFAULT_STATE.risk,
    }),
  );
  form.append(clear);

  const layout = element("div", "mcrh-view-toggle");
  layout.setAttribute("role", "group");
  layout.setAttribute("aria-label", strings.viewLabel);
  layout.append(
    toggleButton(strings.viewTable, state.viewMode === "table", () =>
      actions.updateState({ viewMode: "table" }),
    ),
    toggleButton(strings.viewList, state.viewMode === "list", () =>
      actions.updateState({ viewMode: "list" }),
    ),
  );
  form.append(layout);
  return form;
}

function renderVisualization(
  groups: BatchGroup[],
  strings: Strings,
): HTMLElement {
  const section = element("section", "mcrh-visual");
  section.setAttribute("aria-labelledby", "mcrh-batch-visual-title");
  const title = element("h3", "mcrh-section-title", strings.visualizationTitle);
  title.id = "mcrh-batch-visual-title";
  section.append(
    title,
    element("p", "mcrh-section-description", strings.visualizationDescription),
  );

  const list = element("ol", "mcrh-bars");
  for (const group of groups.slice(0, 6)) {
    const item = element("li", "mcrh-bar");
    const label = element("div", "mcrh-bar__label");
    label.append(
      element("strong", "", group.batchNumber || strings.notAvailable),
      element("span", "", `${group.legalEntity} · ${group.itemNumber}`),
    );
    const track = element("div", "mcrh-bar__track");
    track.setAttribute("role", "img");
    track.setAttribute(
      "aria-label",
      interpolateResource(
        strings.visualizationBatchSummary,
        group.batchNumber,
        group.total,
        group.open,
        group.critical,
      ),
    );
    for (const risk of ["Critical", "High", "Medium", "Low"] as RiskName[]) {
      const count = group.risks[risk];
      if (count > 0) {
        const segment = element(
          "span",
          `mcrh-bar__segment mcrh-risk--${risk.toLowerCase()}`,
        );
        segment.style.width = `${(count / group.total) * 100}%`;
        segment.title = interpolateResource(
          strings.visualizationRiskSummary,
          riskLabel(risk, strings),
          count,
        );
        track.append(segment);
      }
    }
    item.append(
      label,
      track,
      element("strong", "mcrh-bar__total", String(group.total)),
    );
    list.append(item);
  }
  section.append(list);
  return section;
}

function renderResults(
  model: ExplorerViewModel,
  state: ExplorerState,
  strings: Strings,
  actions: ViewActions,
): HTMLElement {
  const section = element("section", "mcrh-results");
  const summary = element(
    "p",
    "mcrh-results__summary",
    interpolateResource(
      strings.resultsSummary,
      model.rows.length,
      model.totalRows,
    ),
  );
  summary.setAttribute("aria-live", "polite");
  section.append(summary);
  section.append(
    state.viewMode === "table"
      ? renderTable(model.rows, state, strings, actions)
      : renderList(model.rows, strings, actions),
  );
  return section;
}

function renderTable(
  rows: ComplaintRow[],
  state: ExplorerState,
  strings: Strings,
  actions: ViewActions,
): HTMLElement {
  const wrapper = element("div", "mcrh-table-wrapper");
  const table = element("table", "mcrh-table");
  const caption = element(
    "caption",
    "mcrh-visually-hidden",
    strings.tableCaption,
  );
  const head = element("thead");
  const headerRow = element("tr");
  const columns: SortColumn[] = [
    { field: "reference", label: strings.columnReference },
    { field: "productBatch", label: strings.columnProductBatch },
    { field: "risk", label: strings.columnRisk },
    { field: "status", label: strings.columnStatus },
    { field: "impact", label: strings.columnImpact },
  ];
  for (const column of columns) {
    headerRow.append(renderSortHeader(column, state, strings, actions));
  }
  head.append(headerRow);
  const body = element("tbody");
  for (const row of rows) body.append(renderTableRow(row, strings, actions));
  table.append(caption, head, body);
  wrapper.append(table);
  return wrapper;
}

function renderSortHeader(
  column: SortColumn,
  state: ExplorerState,
  strings: Strings,
  actions: ViewActions,
): HTMLTableCellElement {
  const header = element("th");
  header.scope = "col";
  const active = state.sortField === column.field;
  header.setAttribute(
    "aria-sort",
    active
      ? state.sortDirection === "asc"
        ? "ascending"
        : "descending"
      : "none",
  );
  const button = element("button", "mcrh-sort", column.label);
  button.type = "button";
  if (active) {
    button.append(
      element(
        "span",
        "mcrh-sort__marker",
        state.sortDirection === "asc" ? "↑" : "↓",
      ),
    );
    button.title =
      state.sortDirection === "asc"
        ? strings.sortAscending
        : strings.sortDescending;
  }
  button.addEventListener("click", () =>
    actions.updateState({
      sortField: column.field,
      sortDirection: active && state.sortDirection === "asc" ? "desc" : "asc",
    }),
  );
  header.append(button);
  return header;
}

function renderTableRow(
  row: ComplaintRow,
  strings: Strings,
  actions: ViewActions,
): HTMLTableRowElement {
  const tableRow = element("tr", "mcrh-record");
  tableRow.tabIndex = 0;
  tableRow.setAttribute(
    "aria-label",
    interpolateResource(strings.openComplaint, row.reference),
  );
  addKeyboardOpen(tableRow, row.id, actions);

  const reference = element("td");
  reference.dataset.label = strings.columnReference;
  const open = element(
    "button",
    "mcrh-link",
    row.reference || strings.notAvailable,
  );
  open.type = "button";
  open.setAttribute(
    "aria-label",
    interpolateResource(strings.openComplaint, row.reference),
  );
  open.addEventListener("click", () => actions.openComplaint(row.id));
  reference.append(open, element("span", "mcrh-secondary", row.legalEntity));

  const product = element("td");
  product.dataset.label = strings.columnProductBatch;
  product.append(
    element(
      "strong",
      "",
      row.productName || row.itemNumber || strings.notAvailable,
    ),
    element("span", "mcrh-secondary", `${row.itemNumber} · ${row.batchNumber}`),
    optionalLine(row.batchQualityStatus.label),
  );

  const risk = element("td");
  risk.dataset.label = strings.columnRisk;
  risk.append(riskBadge(row));

  const status = element("td");
  status.dataset.label = strings.columnStatus;
  status.append(
    element("span", "", row.lifecycle.label || strings.notAvailable),
    optionalLine(row.investigationStatus.label),
  );

  const impact = element("td");
  impact.dataset.label = strings.columnImpact;
  impact.textContent = row.customerImpact || strings.notAvailable;
  tableRow.append(reference, product, risk, status, impact);
  return tableRow;
}

function renderList(
  rows: ComplaintRow[],
  strings: Strings,
  actions: ViewActions,
): HTMLElement {
  const list = element("ul", "mcrh-list");
  list.setAttribute("aria-label", strings.tableCaption);
  for (const row of rows) {
    const item = element("li", "mcrh-card");
    item.tabIndex = 0;
    item.setAttribute(
      "aria-label",
      interpolateResource(strings.openComplaint, row.reference),
    );
    addKeyboardOpen(item, row.id, actions);
    const header = element("div", "mcrh-card__header");
    const open = element(
      "button",
      "mcrh-link",
      row.reference || strings.notAvailable,
    );
    open.type = "button";
    open.addEventListener("click", () => actions.openComplaint(row.id));
    header.append(open, riskBadge(row));
    const product = element(
      "p",
      "mcrh-card__product",
      row.productName || row.itemNumber || strings.notAvailable,
    );
    const meta = element(
      "p",
      "mcrh-secondary",
      `${row.legalEntity} · ${row.itemNumber} · ${row.batchNumber}`,
    );
    const statuses = element("p", "mcrh-card__statuses");
    statuses.append(
      element("span", "", row.lifecycle.label || strings.notAvailable),
      optionalLine(row.investigationStatus.label),
    );
    item.append(
      header,
      product,
      meta,
      statuses,
      element(
        "p",
        "mcrh-card__impact",
        row.customerImpact || strings.notAvailable,
      ),
    );
    list.append(item);
  }
  return list;
}

function riskBadge(row: ComplaintRow): HTMLElement {
  const name = riskName(row)?.toLocaleLowerCase() ?? "unknown";
  const badge = element("span", `mcrh-risk mcrh-risk--${name}`, row.risk.label);
  if (!row.risk.label) badge.textContent = "—";
  return badge;
}

function riskLabel(risk: RiskName, strings: Strings): string {
  return {
    Low: strings.riskLow,
    Medium: strings.riskMedium,
    High: strings.riskHigh,
    Critical: strings.riskCritical,
  }[risk];
}

function addKeyboardOpen(
  target: HTMLElement,
  recordId: string,
  actions: ViewActions,
): void {
  target.addEventListener("keydown", (event) => {
    if (event.target !== target || (event.key !== "Enter" && event.key !== " "))
      return;
    event.preventDefault();
    actions.openComplaint(recordId);
  });
}

function optionalLine(text: string): HTMLElement {
  const line = element("span", "mcrh-secondary", text);
  line.hidden = !text;
  return line;
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrapper = element("label", "mcrh-field");
  wrapper.append(element("span", "mcrh-field__label", label), control);
  return wrapper;
}

function select(
  id: string,
  options: [string, string][],
  selected: string,
): HTMLSelectElement {
  const control = element("select", "mcrh-select");
  control.id = id;
  for (const [value, label] of options) {
    const option = element("option", "", label);
    option.value = value;
    option.selected = value === selected;
    control.append(option);
  }
  return control;
}

function toggleButton(
  label: string,
  active: boolean,
  action: () => void,
): HTMLButtonElement {
  const button = element(
    "button",
    `mcrh-button mcrh-button--toggle${active ? " is-active" : ""}`,
    label,
  );
  button.type = "button";
  button.setAttribute("aria-pressed", String(active));
  button.addEventListener("click", action);
  return button;
}

function element<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = "",
  text = "",
): HTMLElementTagNameMap[K] {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text) node.textContent = text;
  return node;
}
