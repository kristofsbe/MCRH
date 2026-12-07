import { beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_STATE,
  deriveExplorerView,
} from "../BatchImpactExplorer/domain";
import { DEFAULT_STRINGS } from "../BatchImpactExplorer/i18n";
import { renderControl, type ViewActions } from "../BatchImpactExplorer/view";
import { SYNTHETIC_COMPLAINTS_100 } from "./fixtures/complaints";

describe("accessible view", () => {
  let container: HTMLDivElement;
  let actions: ViewActions;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
    actions = {
      updateState: vi.fn(),
      openComplaint: vi.fn(),
    };
  });

  it.each([
    ["loading", DEFAULT_STRINGS.loadingTitle],
    ["empty", DEFAULT_STRINGS.emptyTitle],
    ["permission", DEFAULT_STRINGS.permissionTitle],
  ] as const)(
    "renders the %s state with accessible status copy",
    (kind, expected) => {
      renderControl(container, { kind }, DEFAULT_STRINGS, actions);
      expect(container.textContent).toContain(expected);
      expect(
        container.querySelector('[role="status"], [role="alert"]'),
      ).not.toBeNull();
    },
  );

  it("renders only localized sanitized copy for an error", () => {
    renderControl(container, { kind: "error" }, DEFAULT_STRINGS, actions);
    expect(container.textContent).toContain(DEFAULT_STRINGS.errorDescription);
    expect(container.textContent).not.toContain("INTERNAL-NODE-42");
  });

  it("renders exact metrics, six compact bars and the accessible 100-row table", () => {
    renderReady();
    expect(metricValues()).toEqual(["100", "80", "10", "8", "10"]);
    expect(container.querySelectorAll(".mcrh-bar")).toHaveLength(6);
    expect(container.querySelectorAll("tbody .mcrh-record")).toHaveLength(100);
    expect(container.querySelector("caption")?.textContent).toContain(
      "standard form",
    );
    expect(container.querySelectorAll('[role="img"]')).toHaveLength(6);
  });

  it("emits search, segment, risk, sorting, direction, clear and layout state changes", () => {
    renderReady({ search: "pump", segment: "open", risk: "High" });
    const search =
      container.querySelector<HTMLInputElement>("#mcrh-batch-search")!;
    search.value = "batch";
    search.dispatchEvent(new Event("input", { bubbles: true }));
    expect(actions.updateState).toHaveBeenCalledWith({ search: "batch" });

    changeSelect("#mcrh-batch-segment", "criticalOpen");
    changeSelect("#mcrh-batch-risk", "Critical");
    changeSelect("#mcrh-batch-sort", "reference");
    container
      .querySelector<HTMLButtonElement>(
        '.mcrh-button[aria-label="Sorted descending"]',
      )!
      .click();
    container
      .querySelectorAll<HTMLButtonElement>(".mcrh-button--toggle")[1]!
      .click();
    container
      .querySelector<HTMLButtonElement>(".mcrh-button--secondary")!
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
    expect(actions.updateState).toHaveBeenCalledWith({
      search: "",
      segment: "all",
      risk: "all",
    });
  });

  it("supports table-header sorting, button navigation and row keyboard navigation", () => {
    renderReady();
    const referenceSort = [
      ...container.querySelectorAll<HTMLButtonElement>(".mcrh-sort"),
    ].find((button) =>
      button.textContent?.includes(DEFAULT_STRINGS.columnReference),
    )!;
    referenceSort.click();
    expect(actions.updateState).toHaveBeenCalledWith({
      sortField: "reference",
      sortDirection: "asc",
    });

    container.querySelector<HTMLButtonElement>(".mcrh-link")!.click();
    const firstVisibleId = deriveExplorerView(
      SYNTHETIC_COMPLAINTS_100,
      DEFAULT_STATE,
    ).rows[0]!.id;
    expect(actions.openComplaint).toHaveBeenCalledWith(firstVisibleId);

    const row = container.querySelector<HTMLTableRowElement>(".mcrh-record")!;
    row.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    row.dispatchEvent(
      new KeyboardEvent("keydown", { key: " ", bubbles: true }),
    );
    expect(actions.openComplaint).toHaveBeenCalledTimes(3);
  });

  it("renders the list fallback and preserves keyboard navigation", () => {
    renderReady({ viewMode: "list" });
    expect(container.querySelectorAll(".mcrh-card")).toHaveLength(100);
    const card = container.querySelector<HTMLLIElement>(".mcrh-card")!;
    card.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    const firstVisibleId = deriveExplorerView(SYNTHETIC_COMPLAINTS_100, {
      ...DEFAULT_STATE,
      viewMode: "list",
    }).rows[0]!.id;
    expect(actions.openComplaint).toHaveBeenCalledWith(firstVisibleId);
  });

  it("renders no-results, partial-data and navigation-error messages", () => {
    renderReady({ search: "does-not-exist" }, true, true);
    expect(container.textContent).toContain(DEFAULT_STRINGS.noResultsTitle);
    expect(container.textContent).toContain(DEFAULT_STRINGS.partialData);
    expect(container.textContent).toContain(DEFAULT_STRINGS.navigationError);
    expect(container.querySelector('[role="alert"]')).not.toBeNull();
  });

  function renderReady(
    statePatch: Partial<typeof DEFAULT_STATE> = {},
    partial = false,
    navigationError = false,
  ): void {
    const state = { ...DEFAULT_STATE, ...statePatch };
    renderControl(
      container,
      {
        kind: "ready",
        explorer: deriveExplorerView(SYNTHETIC_COMPLAINTS_100, state),
        state,
        partial,
        navigationError,
      },
      DEFAULT_STRINGS,
      actions,
    );
  }

  function metricValues(): string[] {
    return [...container.querySelectorAll(".mcrh-metric strong")].map(
      (element) => element.textContent ?? "",
    );
  }

  function changeSelect(selector: string, value: string): void {
    const select = container.querySelector<HTMLSelectElement>(selector)!;
    select.value = value;
    select.dispatchEvent(new Event("change", { bubbles: true }));
  }
});
