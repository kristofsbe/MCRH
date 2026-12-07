import { fireEvent, within } from "@testing-library/dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { formatResource, type Localizer } from "../ClosureReadiness/localization";
import { type ClosureViewModel } from "../ClosureReadiness/model";
import { ClosureReadinessView } from "../ClosureReadiness/view";

const localizer: Localizer = {
  format: (key, ...values) => `${key}:${values.join(",")}`,
  get: (key) => key,
};

function model(overrides: Partial<ClosureViewModel> = {}): ClosureViewModel {
  return {
    blockerCount: 2,
    evaluatedAt: new Date("2026-07-13T20:30:00Z"),
    state: "blocked",
    warningCount: 1,
    ...overrides,
  };
}

describe("ClosureReadinessView", () => {
  let container: HTMLDivElement;
  let view: ClosureReadinessView;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
    view = new ClosureReadinessView(container, localizer);
  });

  it("renders cached blocked state, counts, timestamp, and refreshable cached reasons", () => {
    const onRefresh = vi.fn();
    view.render(model(), { disabled: false, offline: false, onRefresh });
    const scope = within(container);

    expect(scope.getByRole("region")).toHaveAttribute("data-state", "blocked");
    expect(scope.getByRole("heading", { name: "State_Blocked_Title" })).toBeTruthy();
    expect(scope.getByText("2")).toBeTruthy();
    expect(scope.getByText("BlockerCount_Plural")).toBeTruthy();
    expect(scope.getByText("WarningCount_Singular")).toBeTruthy();
    expect(scope.getByText("Reasons_CachedOnly")).toBeTruthy();
    expect(container.querySelector("time")?.dateTime).toBe("2026-07-13T20:30:00.000Z");

    const button = scope.getByRole("button", { name: "Refresh_Button" });
    expect(button.tagName).toBe("BUTTON");
    fireEvent.click(button);
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("renders expandable API reasons as text without interpreting markup", () => {
    view.render(
      model({
        evaluationVersion: "1.0.0",
        reasons: {
          blockers: [
            { code: "MANDATORY_TASK_OPEN", message: "A mandatory task remains open" },
            { message: '<img src=x onerror="alert(1)">' },
          ],
          warnings: [],
        },
      }),
      { disabled: false, offline: false, onRefresh: vi.fn() },
    );

    const details = container.querySelector("details");
    expect(details).toBeTruthy();
    expect(details?.querySelector("summary")?.textContent).toBe("Reasons_Summary");
    expect(container.textContent).toContain("MANDATORY_TASK_OPEN");
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("NoWarnings");
    expect(container.textContent).toContain("EvaluationVersion_Label:1.0.0");
  });

  it.each([
    ["unknown", "State_Unknown_Title", "region"],
    ["warning", "State_Warning_Title", "region"],
    ["ready", "State_Ready_Title", "region"],
    ["empty", "State_Empty_Title", "region"],
    ["permission", "State_Permission_Title", "alert"],
    ["error", "State_Error_Title", "alert"],
  ] as const)("renders the %s state with its non-colour title", (state, title, role) => {
    view.render(model({ state }), { disabled: false, offline: false, onRefresh: vi.fn() });
    expect(within(container).getByRole(role)).toHaveAttribute("data-state", state);
    expect(within(container).getByRole("heading", { name: title })).toBeTruthy();
  });

  it("renders loading as busy and disables repeated refresh", () => {
    view.render(model({ state: "loading" }), {
      disabled: false,
      offline: false,
      onRefresh: vi.fn(),
    });

    expect(within(container).getByRole("region")).toHaveAttribute("aria-busy", "true");
    expect(within(container).getByRole("button", { name: "Refresh_Loading" })).toBeDisabled();
  });

  it("uses the offline explanation and disables refresh", () => {
    view.render(model({ state: "error" }), {
      disabled: false,
      offline: true,
      onRefresh: vi.fn(),
    });

    expect(container.textContent).toContain("State_Offline_Description");
    expect(within(container).getByRole("button")).toBeDisabled();
  });

  it("removes DOM and host styling on destroy", () => {
    view.render(model(), { disabled: false, offline: false, onRefresh: vi.fn() });
    view.destroy();
    expect(container.childElementCount).toBe(0);
    expect(container.classList.contains("mcrh-closure-host")).toBe(false);
  });
});

describe("localized formatting", () => {
  it("replaces repeated positional placeholders", () => {
    expect(formatResource("%1 / %2 / %1", ["one", 2])).toBe("one / 2 / one");
  });
});
