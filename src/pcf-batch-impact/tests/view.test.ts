import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_STATE,
  deriveExplorerView,
  type ExplorerState,
} from "../BatchImpactExplorer/domain";
import { interpolateResource } from "../BatchImpactExplorer/i18n";
import {
  BatchImpactView,
  SEARCH_DELAY_MS,
  type PagingStatus,
  type ViewActions,
} from "../BatchImpactExplorer/view";
import { SYNTHETIC_COMPLAINTS_100 } from "./fixtures/complaints";
import { STRINGS } from "./resources";

const ROW_LIMIT = 20000;

describe("BatchImpactView", () => {
  let container: HTMLDivElement;
  let actions: ViewActions;
  let view: BatchImpactView;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
    actions = { updateState: vi.fn(), openComplaint: vi.fn() };
    view = new BatchImpactView(container, STRINGS, actions, ROW_LIMIT);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it.each([
    ["loading", STRINGS.loadingTitle, "status"],
    ["empty", STRINGS.emptyTitle, "status"],
    ["permission", STRINGS.permissionTitle, "alert"],
    ["error", STRINGS.errorTitle, "alert"],
  ] as const)(
    "renders the %s state with only localized copy",
    (kind, title, role) => {
      view.render({ kind });
      expect(
        container.querySelector(`.mcrh-state[role="${role}"]`)?.textContent,
      ).toContain(title);
      expect(container.querySelector("form")?.hidden).toBe(true);
    },
  );

  it("does not rebuild (and re-announce) an unchanged dataset state", () => {
    view.render({ kind: "error" });
    const alert = container.querySelector('[role="alert"]');
    view.render({ kind: "error" });
    expect(container.querySelector('[role="alert"]')).toBe(alert);
  });

  it("renders exact metrics, six compact bars and the 100-row table", () => {
    renderReady();
    expect(metricValues()).toEqual(["100", "80", "10", "8", "10"]);
    expect(container.querySelectorAll(".mcrh-bar")).toHaveLength(6);
    expect(container.querySelectorAll('[role="img"]')).toHaveLength(6);
    expect(container.querySelectorAll("tbody .mcrh-record")).toHaveLength(100);
    expect(container.querySelector("caption")?.textContent).toBe(
      STRINGS.tableCaption,
    );
    expect(container.querySelector(".mcrh-results__summary")?.textContent).toBe(
      interpolateResource(STRINGS.resultsSummary, 100, 100),
    );
  });

  it("gives each record one tab stop: the open button", () => {
    renderReady();
    const row = container.querySelector<HTMLTableRowElement>(".mcrh-record")!;
    expect(row.hasAttribute("tabindex")).toBe(false);
    expect(row.hasAttribute("aria-label")).toBe(false);

    row.querySelector<HTMLButtonElement>(".mcrh-link")!.click();
    const firstId = deriveExplorerView(SYNTHETIC_COMPLAINTS_100, DEFAULT_STATE)
      .rows[0]!.id;
    expect(actions.openComplaint).toHaveBeenCalledWith(firstId);
  });

  it("renders the list layout with one button per card", () => {
    renderReady({ viewMode: "list" });
    const cards = container.querySelectorAll(".mcrh-card");
    expect(cards).toHaveLength(100);
    expect(cards[0]!.hasAttribute("tabindex")).toBe(false);
    expect(cards[0]!.querySelectorAll("button")).toHaveLength(1);
  });

  it("debounces search input into a single state update", () => {
    vi.useFakeTimers();
    renderReady();
    const search = control<HTMLInputElement>('input[name="search"]');
    for (const value of ["p", "pu", "pump"]) {
      search.value = value;
      search.dispatchEvent(new Event("input", { bubbles: true }));
    }
    expect(actions.updateState).not.toHaveBeenCalled();
    vi.advanceTimersByTime(SEARCH_DELAY_MS);
    expect(actions.updateState).toHaveBeenCalledTimes(1);
    expect(actions.updateState).toHaveBeenCalledWith({ search: "pump" });
  });

  it("emits segment, risk, sort, direction and layout changes", () => {
    renderReady({ search: "pump", segment: "open", risk: "High" });
    changeSelect("segment", "criticalOpen");
    changeSelect("risk", "Critical");
    changeSelect("sort", "reference");
    control<HTMLButtonElement>(
      `.mcrh-button[aria-label="${STRINGS.sortDescending}"]`,
    ).click();
    container
      .querySelectorAll<HTMLButtonElement>(".mcrh-button--toggle")[1]!
      .click();

    expect(actions.updateState).toHaveBeenCalledWith({
      segment: "criticalOpen",
    });
    expect(actions.updateState).toHaveBeenCalledWith({ risk: "Critical" });
    expect(actions.updateState).toHaveBeenCalledWith({
      sortField: "reference",
    });
    expect(actions.updateState).toHaveBeenCalledWith({ sortDirection: "asc" });
    expect(actions.updateState).toHaveBeenCalledWith({ viewMode: "list" });
  });

  it("clears the filters and moves focus to the search field", () => {
    renderReady({ search: "pump", segment: "open" });
    const clear = control<HTMLButtonElement>(".mcrh-button--secondary");
    clear.focus();
    clear.click();
    expect(actions.updateState).toHaveBeenCalledWith({
      search: "",
      segment: "all",
      risk: "all",
    });
    expect(document.activeElement).toBe(control('input[name="search"]'));
  });

  it("sorts from a table header", () => {
    renderReady();
    sortButton(STRINGS.columnReference).click();
    expect(actions.updateState).toHaveBeenCalledWith({
      sortField: "reference",
      sortDirection: "asc",
    });
  });

  it("keeps focus on a sort header when the rows are rebuilt", () => {
    renderReady();
    sortButton(STRINGS.columnReference).focus();
    renderReady({ sortField: "reference", sortDirection: "asc" });
    const active = document.activeElement as HTMLElement;
    expect(active.dataset.focusKey).toBe("sort-reference");
    expect(container.contains(active)).toBe(true);
  });

  it("keeps the filter controls and typed search text across a re-render", () => {
    renderReady();
    const search = control<HTMLInputElement>('input[name="search"]');
    const toggle = container.querySelector<HTMLButtonElement>(
      ".mcrh-button--toggle",
    )!;
    search.focus();
    search.value = "pum";
    renderReady();
    expect(control('input[name="search"]')).toBe(search);
    expect(search.value).toBe("pum");
    expect(document.activeElement).toBe(search);
    expect(container.querySelector(".mcrh-button--toggle")).toBe(toggle);
  });

  it("updates the toggle and direction controls from state", () => {
    renderReady({ viewMode: "list", sortDirection: "asc" });
    const [table, list] = container.querySelectorAll(".mcrh-button--toggle");
    expect(table!.getAttribute("aria-pressed")).toBe("false");
    expect(list!.getAttribute("aria-pressed")).toBe("true");
    expect(
      container.querySelector(`[aria-label="${STRINGS.sortAscending}"]`),
    ).not.toBeNull();
  });

  it.each([
    ["complete", ""],
    ["loading", STRINGS.pagingLoading],
    [
      "capped",
      interpolateResource(STRINGS.pagingCapped, ROW_LIMIT.toLocaleString()),
    ],
  ] as const)("shows the %s paging notice", (paging, text) => {
    renderReady({}, paging);
    expect(container.querySelector('[role="status"]')?.textContent).toBe(text);
  });

  it("shows a no-results message when the filters match nothing", () => {
    renderReady({ search: "does-not-exist" });
    expect(container.textContent).toContain(STRINGS.noResultsTitle);
    expect(container.querySelector("table")).toBeNull();
  });

  it("gives each instance its own element ids", () => {
    const second = document.createElement("div");
    document.body.append(second);
    const secondView = new BatchImpactView(second, STRINGS, actions, ROW_LIMIT);
    renderReady();
    const state = { ...DEFAULT_STATE };
    secondView.render({
      kind: "ready",
      explorer: deriveExplorerView(SYNTHETIC_COMPLAINTS_100, state),
      state,
      paging: "complete",
    });

    const ids = [...document.querySelectorAll("[id]")].map((node) => node.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const host of [container, second]) {
      for (const labelled of host.querySelectorAll("[aria-labelledby]")) {
        const target = document.getElementById(
          labelled.getAttribute("aria-labelledby")!,
        );
        expect(host.contains(target)).toBe(true);
      }
    }
  });

  it("removes its DOM on destroy", () => {
    renderReady();
    view.destroy();
    expect(container.childElementCount).toBe(0);
  });

  function renderReady(
    statePatch: Partial<ExplorerState> = {},
    paging: PagingStatus = "complete",
  ): void {
    const state = { ...DEFAULT_STATE, ...statePatch };
    view.render({
      kind: "ready",
      explorer: deriveExplorerView(SYNTHETIC_COMPLAINTS_100, state),
      state,
      paging,
    });
  }

  function control<T extends HTMLElement>(selector: string): T {
    return container.querySelector<T>(selector)!;
  }

  function sortButton(label: string): HTMLButtonElement {
    return [
      ...container.querySelectorAll<HTMLButtonElement>(".mcrh-sort"),
    ].find((button) => button.textContent?.startsWith(label))!;
  }

  function metricValues(): string[] {
    return [...container.querySelectorAll(".mcrh-metric strong")].map(
      (node) => node.textContent ?? "",
    );
  }

  function changeSelect(name: string, value: string): void {
    const select = control<HTMLSelectElement>(`select[name="${name}"]`);
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
});
