import {
  DEFAULT_STATE,
  type BatchGroup,
  type ComplaintRow,
  type ExplorerState,
  type ExplorerViewModel,
  type RiskName,
  type SortField,
  riskName,
} from "./domain";
import { interpolateResource, type Strings } from "./i18n";

// "loading": more pages are on their way. "capped": the control stopped at its
// row limit and the metrics cover only the rows it loaded.
export type PagingStatus = "complete" | "loading" | "capped";

export type RenderModel =
  | { kind: "loading" }
  | { kind: "empty" }
  | { kind: "permission" }
  | { kind: "error" }
  | {
      kind: "ready";
      explorer: ExplorerViewModel;
      state: ExplorerState;
      paging: PagingStatus;
    };

export interface ViewActions {
  updateState(patch: Partial<ExplorerState>): void;
  openComplaint(recordId: string): void;
}

export const SEARCH_DELAY_MS = 250;

interface SortColumn {
  field: SortField;
  label: string;
}

interface FilterControls {
  form: HTMLFormElement;
  search: HTMLInputElement;
  segment: HTMLSelectElement;
  risk: HTMLSelectElement;
  sort: HTMLSelectElement;
  direction: HTMLButtonElement;
  clear: HTMLButtonElement;
  tableToggle: HTMLButtonElement;
  listToggle: HTMLButtonElement;
}

let instanceCounter = 0;

/**
 * Builds the header, notices, filters and results summary once and updates
 * them in place, so focus, typed search text and live regions survive a
 * re-render. Only the metrics, the chart and the result rows are rebuilt.
 */
export class BatchImpactView {
  private readonly idPrefix: string;
  private readonly shell: HTMLElement;
  private readonly notice: HTMLElement;
  private readonly metrics: HTMLElement;
  private readonly filters: FilterControls;
  private readonly overview: HTMLElement;
  private readonly results: HTMLElement;
  private readonly summary: HTMLElement;
  private readonly rows: HTMLElement;
  private state: ExplorerState = { ...DEFAULT_STATE };
  private renderedKind?: RenderModel["kind"];
  private searchTimer?: ReturnType<typeof setTimeout>;

  public constructor(
    private readonly container: HTMLDivElement,
    private readonly strings: Strings,
    private readonly actions: ViewActions,
    // The record count the capped notice reports.
    private readonly rowLimit: number,
  ) {
    instanceCounter += 1;
    this.idPrefix = `mcrh-batch-impact-${instanceCounter}`;

    this.shell = element("section", "mcrh-explorer");
    this.shell.setAttribute("aria-labelledby", this.id("title"));

    this.notice = element("p", "mcrh-partial-notice");
    this.notice.setAttribute("role", "status");

    this.metrics = element("div");
    this.filters = this.createFilters();
    // The chart, the no-results message or the dataset state.
    this.overview = element("div");

    this.summary = element("p", "mcrh-results__summary");
    this.summary.setAttribute("aria-live", "polite");
    this.rows = element("div");
    this.results = element("section", "mcrh-results");
    this.results.append(this.summary, this.rows);

    this.shell.append(
      this.createHeader(),
      this.notice,
      this.metrics,
      this.filters.form,
      this.overview,
      this.results,
    );
    container.replaceChildren(this.shell);
  }

  public render(model: RenderModel): void {
    if (model.kind !== "ready") {
      this.filters.form.hidden = true;
      this.results.hidden = true;
      this.metrics.replaceChildren();
      this.rows.replaceChildren();
      setText(this.notice, "");
      // Rebuilding an unchanged state block would announce it again.
      if (this.renderedKind !== model.kind) {
        this.overview.replaceChildren(this.renderDatasetState(model.kind));
      }
      this.renderedKind = model.kind;
      return;
    }

    const { explorer, state } = model;
    this.renderedKind = model.kind;
    this.state = state;
    this.filters.form.hidden = false;
    this.results.hidden = false;
    this.syncFilters(state);
    setText(this.notice, this.pagingNotice(model.paging));
    this.metrics.replaceChildren(this.renderMetrics(explorer));
    this.overview.replaceChildren(
      explorer.rows.length === 0
        ? renderState(
            this.strings.noResultsTitle,
            this.strings.noResultsDescription,
            "search",
          )
        : this.renderVisualization(explorer.groups),
    );
    setText(
      this.summary,
      interpolateResource(
        this.strings.resultsSummary,
        explorer.rows.length,
        explorer.totalRows,
      ),
    );
    this.replaceRowsKeepingFocus(
      explorer.rows.length === 0
        ? []
        : [
            state.viewMode === "table"
              ? this.renderTable(explorer.rows, state)
              : this.renderList(explorer.rows),
          ],
    );
  }

  public destroy(): void {
    clearTimeout(this.searchTimer);
    this.container.replaceChildren();
  }

  private id(suffix: string): string {
    return `${this.idPrefix}-${suffix}`;
  }

  private pagingNotice(paging: PagingStatus): string {
    switch (paging) {
      case "complete":
        return "";
      case "loading":
        return this.strings.pagingLoading;
      case "capped":
        return interpolateResource(
          this.strings.pagingCapped,
          this.rowLimit.toLocaleString(),
        );
    }
  }

  // Sort headers and record buttons are rebuilt with the results. They carry
  // a data-focus-key so focus can move to their replacement.
  private replaceRowsKeepingFocus(nodes: HTMLElement[]): void {
    const active = document.activeElement;
    const focusKey =
      active instanceof HTMLElement && this.rows.contains(active)
        ? active.dataset.focusKey
        : undefined;

    this.rows.replaceChildren(...nodes);

    if (focusKey === undefined) return;
    const replacement = Array.from(
      this.rows.querySelectorAll<HTMLElement>("[data-focus-key]"),
    ).find((candidate) => candidate.dataset.focusKey === focusKey);
    replacement?.focus();
  }

  private createHeader(): HTMLElement {
    const header = element("header", "mcrh-header");
    const title = element("h2", "mcrh-title", this.strings.title);
    title.id = this.id("title");
    header.append(
      element("p", "mcrh-eyebrow", "MCRH"),
      title,
      element("p", "mcrh-description", this.strings.description),
    );
    return header;
  }

  private createFilters(): FilterControls {
    const { strings, actions } = this;
    const form = element("form", "mcrh-filters");
    form.setAttribute("aria-label", strings.filtersLabel);
    form.addEventListener("submit", (event) => event.preventDefault());

    const search = element("input", "mcrh-input");
    search.type = "search";
    search.name = "search";
    search.placeholder = strings.searchPlaceholder;
    search.autocomplete = "off";
    search.addEventListener("input", () => {
      clearTimeout(this.searchTimer);
      this.searchTimer = setTimeout(
        () => actions.updateState({ search: search.value }),
        SEARCH_DELAY_MS,
      );
    });

    const segment = select("segment", [
      ["all", strings.segmentAll],
      ["open", strings.segmentOpen],
      ["critical", strings.segmentCritical],
      ["criticalOpen", strings.segmentCriticalOpen],
    ]);
    segment.addEventListener("change", () =>
      actions.updateState({
        segment: segment.value as ExplorerState["segment"],
      }),
    );

    const risk = select("risk", [
      ["all", strings.riskAll],
      ["Low", strings.riskLow],
      ["Medium", strings.riskMedium],
      ["High", strings.riskHigh],
      ["Critical", strings.riskCritical],
    ]);
    risk.addEventListener("change", () =>
      actions.updateState({ risk: risk.value as ExplorerState["risk"] }),
    );

    const sort = select("sort", [
      ["reference", strings.sortReference],
      ["productBatch", strings.sortProductBatch],
      ["risk", strings.sortRisk],
      ["status", strings.sortStatus],
      ["impact", strings.sortImpact],
    ]);
    sort.addEventListener("change", () =>
      actions.updateState({ sortField: sort.value as SortField }),
    );

    const direction = element("button", "mcrh-button mcrh-button--icon");
    direction.type = "button";
    direction.addEventListener("click", () =>
      actions.updateState({
        sortDirection: this.state.sortDirection === "asc" ? "desc" : "asc",
      }),
    );

    const clear = element(
      "button",
      "mcrh-button mcrh-button--secondary",
      strings.clearFilters,
    );
    clear.type = "button";
    clear.addEventListener("click", () => {
      clearTimeout(this.searchTimer);
      actions.updateState({
        search: DEFAULT_STATE.search,
        segment: DEFAULT_STATE.segment,
        risk: DEFAULT_STATE.risk,
      });
      // Clear disables itself, so focus moves to the search field.
      search.focus();
    });

    const tableToggle = toggleButton(strings.viewTable, () =>
      actions.updateState({ viewMode: "table" }),
    );
    const listToggle = toggleButton(strings.viewList, () =>
      actions.updateState({ viewMode: "list" }),
    );
    const layout = element("div", "mcrh-view-toggle");
    layout.setAttribute("role", "group");
    layout.setAttribute("aria-label", strings.viewLabel);
    layout.append(tableToggle, listToggle);

    form.append(
      field(strings.searchLabel, search),
      field(strings.segmentLabel, segment),
      field(strings.riskLabel, risk),
      field(strings.sortLabel, sort),
      field(" ", direction),
      clear,
      layout,
    );

    return {
      form,
      search,
      segment,
      risk,
      sort,
      direction,
      clear,
      tableToggle,
      listToggle,
    };
  }

  private syncFilters(state: ExplorerState): void {
    const filters = this.filters;
    // Leave the field alone while the user is typing; the debounced update
    // brings the state up to date.
    if (
      document.activeElement !== filters.search &&
      filters.search.value !== state.search
    ) {
      filters.search.value = state.search;
    }
    filters.segment.value = state.segment;
    filters.risk.value = state.risk;
    filters.sort.value = state.sortField;

    const ascending = state.sortDirection === "asc";
    filters.direction.textContent = ascending ? "↑" : "↓";
    filters.direction.setAttribute(
      "aria-label",
      ascending ? this.strings.sortAscending : this.strings.sortDescending,
    );

    filters.clear.disabled =
      state.search === DEFAULT_STATE.search &&
      state.segment === DEFAULT_STATE.segment &&
      state.risk === DEFAULT_STATE.risk;

    setPressed(filters.tableToggle, state.viewMode === "table");
    setPressed(filters.listToggle, state.viewMode === "list");
  }

  private renderDatasetState(
    kind: Exclude<RenderModel["kind"], "ready">,
  ): HTMLElement {
    const strings = this.strings;
    switch (kind) {
      case "loading":
        return renderState(
          strings.loadingTitle,
          strings.loadingDescription,
          "loading",
        );
      case "empty":
        return renderState(
          strings.emptyTitle,
          strings.emptyDescription,
          "empty",
        );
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

  private renderMetrics(model: ExplorerViewModel): HTMLElement {
    const strings = this.strings;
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

  private renderVisualization(groups: BatchGroup[]): HTMLElement {
    const strings = this.strings;
    const section = element("section", "mcrh-visual");
    section.setAttribute("aria-labelledby", this.id("visual-title"));
    const title = element(
      "h3",
      "mcrh-section-title",
      strings.visualizationTitle,
    );
    title.id = this.id("visual-title");
    section.append(
      title,
      element(
        "p",
        "mcrh-section-description",
        strings.visualizationDescription,
      ),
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

  private renderTable(rows: ComplaintRow[], state: ExplorerState): HTMLElement {
    const strings = this.strings;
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
      headerRow.append(this.renderSortHeader(column, state));
    }
    head.append(headerRow);
    const body = element("tbody");
    for (const row of rows) body.append(this.renderTableRow(row));
    table.append(caption, head, body);
    wrapper.append(table);
    return wrapper;
  }

  private renderSortHeader(
    column: SortColumn,
    state: ExplorerState,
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
    button.dataset.focusKey = `sort-${column.field}`;
    if (active) {
      const marker = element(
        "span",
        "mcrh-sort__marker",
        state.sortDirection === "asc" ? "↑" : "↓",
      );
      marker.setAttribute("aria-hidden", "true");
      button.append(marker);
    }
    button.addEventListener("click", () =>
      this.actions.updateState({
        sortField: column.field,
        sortDirection: active && state.sortDirection === "asc" ? "desc" : "asc",
      }),
    );
    header.append(button);
    return header;
  }

  private renderTableRow(row: ComplaintRow): HTMLTableRowElement {
    const strings = this.strings;
    const tableRow = element("tr", "mcrh-record");

    const reference = element("td");
    reference.dataset.label = strings.columnReference;
    reference.append(
      this.openButton(row),
      element("span", "mcrh-secondary", row.legalEntity),
    );

    const product = element("td");
    product.dataset.label = strings.columnProductBatch;
    product.append(
      element("strong", "", row.itemNumber || strings.notAvailable),
      element("span", "mcrh-secondary", row.batchNumber),
    );

    const risk = element("td");
    risk.dataset.label = strings.columnRisk;
    risk.append(riskBadge(row));

    const status = element("td");
    status.dataset.label = strings.columnStatus;
    status.textContent = row.lifecycle.label || strings.notAvailable;

    const impact = element("td");
    impact.dataset.label = strings.columnImpact;
    impact.textContent = row.customerImpact || strings.notAvailable;
    tableRow.append(reference, product, risk, status, impact);
    return tableRow;
  }

  private renderList(rows: ComplaintRow[]): HTMLElement {
    const strings = this.strings;
    const list = element("ul", "mcrh-list");
    list.setAttribute("aria-label", strings.tableCaption);
    for (const row of rows) {
      const item = element("li", "mcrh-card");
      const header = element("div", "mcrh-card__header");
      header.append(this.openButton(row), riskBadge(row));
      item.append(
        header,
        element(
          "p",
          "mcrh-card__product",
          row.itemNumber || strings.notAvailable,
        ),
        element(
          "p",
          "mcrh-secondary",
          `${row.legalEntity} · ${row.batchNumber}`,
        ),
        element(
          "p",
          "mcrh-card__statuses",
          row.lifecycle.label || strings.notAvailable,
        ),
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

  private openButton(row: ComplaintRow): HTMLButtonElement {
    const open = element(
      "button",
      "mcrh-link",
      row.reference || this.strings.notAvailable,
    );
    open.type = "button";
    open.dataset.focusKey = `open-${row.id}`;
    open.setAttribute(
      "aria-label",
      interpolateResource(this.strings.openComplaint, row.reference),
    );
    open.addEventListener("click", () => this.actions.openComplaint(row.id));
    return open;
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

function riskBadge(row: ComplaintRow): HTMLElement {
  const name = riskName(row)?.toLocaleLowerCase() ?? "unknown";
  return element("span", `mcrh-risk mcrh-risk--${name}`, row.risk.label || "—");
}

function riskLabel(risk: RiskName, strings: Strings): string {
  return {
    Low: strings.riskLow,
    Medium: strings.riskMedium,
    High: strings.riskHigh,
    Critical: strings.riskCritical,
  }[risk];
}

// Live regions announce text changes, so only touch them when the text differs.
function setText(target: HTMLElement, text: string): void {
  if (target.textContent !== text) target.textContent = text;
}

function setPressed(button: HTMLButtonElement, pressed: boolean): void {
  button.setAttribute("aria-pressed", String(pressed));
  button.classList.toggle("is-active", pressed);
}

function field(label: string, control: HTMLElement): HTMLElement {
  const wrapper = element("label", "mcrh-field");
  wrapper.append(element("span", "mcrh-field__label", label), control);
  return wrapper;
}

function select(name: string, options: [string, string][]): HTMLSelectElement {
  const control = element("select", "mcrh-select");
  control.name = name;
  for (const [value, label] of options) {
    const option = element("option", "", label);
    option.value = value;
    control.append(option);
  }
  return control;
}

function toggleButton(label: string, action: () => void): HTMLButtonElement {
  const button = element("button", "mcrh-button mcrh-button--toggle", label);
  button.type = "button";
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
