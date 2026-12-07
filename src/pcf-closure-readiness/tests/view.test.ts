import { fireEvent, within } from "@testing-library/dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { formatResource, type Localizer } from "../ClosureReadiness/localization";
import { type ClosureViewModel } from "../ClosureReadiness/model";
import { ClosureReadinessView, type ViewOptions } from "../ClosureReadiness/view";

const localizer: Localizer = {
  format: (key, ...values) => `${key}:${values.join(",")}`,
  get: (key) => key,
};

const idle: ViewOptions = { busy: false, canRefresh: true, offline: false };

function model(overrides: Partial<ClosureViewModel> = {}): ClosureViewModel {
  return {
    blockerCount: 2,
    evaluatedAt: new Date("2026-07-13T20:30:00Z"),
    state: "blocked",
    warningCount: 1,
    ...overrides,
  };
}

const apiModel = model({
  evaluationVersion: "1.0.0",
  reasons: {
    blockers: [
      { code: "MANDATORY_TASK_OPEN", message: "A mandatory task remains open" },
      { code: "MARKUP", message: '<img src=x onerror="alert(1)">' },
    ],
    warnings: [],
  },
});

describe("ClosureReadinessView", () => {
  let container: HTMLDivElement;
  let onRefresh: ReturnType<typeof vi.fn<() => void>>;
  let view: ClosureReadinessView;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
    onRefresh = vi.fn();
    view = new ClosureReadinessView(
      container,
      localizer,
      (value) => `formatted ${value.toISOString()}`,
      onRefresh,
    );
  });

  it("renders the cached state, counts, formatted timestamp and a refresh button", () => {
    view.render(model(), idle);
    const scope = within(container);

    expect(scope.getByRole("region")).toHaveAttribute("data-state", "blocked");
    expect(scope.getByRole("heading", { name: "State_Blocked_Title" })).toBeTruthy();
    expect(scope.getByText("2")).toBeTruthy();
    expect(scope.getByText("BlockerCount_Plural")).toBeTruthy();
    expect(scope.getByText("WarningCount_Singular")).toBeTruthy();
    expect(scope.getByText("Reasons_CachedOnly")).toBeTruthy();
    const time = container.querySelector("time");
    expect(time?.dateTime).toBe("2026-07-13T20:30:00.000Z");
    expect(time?.textContent).toBe("formatted 2026-07-13T20:30:00.000Z");

    fireEvent.click(scope.getByRole("button", { name: "Refresh_Button" }));
    expect(onRefresh).toHaveBeenCalledOnce();
  });

  it("renders API reasons as text without interpreting markup", () => {
    view.render(apiModel, idle);

    expect(container.querySelector("summary")?.textContent).toBe("Reasons_Summary");
    expect(container.textContent).toContain("MANDATORY_TASK_OPEN — A mandatory task remains open");
    expect(container.textContent).toContain('<img src=x onerror="alert(1)">');
    expect(container.querySelector("img")).toBeNull();
    expect(container.textContent).toContain("NoWarnings");
    expect(container.textContent).toContain("EvaluationVersion_Label:1.0.0");
  });

  it.each([
    ["unknown", "State_Unknown_Title", true],
    ["warning", "State_Warning_Title", true],
    ["ready", "State_Ready_Title", true],
    ["empty", "State_Empty_Title", false],
    ["permission", "State_Permission_Title", false],
    ["error", "State_Error_Title", false],
  ] as const)("renders the %s state with a text title", (state, title, showsData) => {
    view.render(model({ state }), idle);
    expect(within(container).getByRole("region")).toHaveAttribute("data-state", state);
    expect(within(container).getByRole("heading", { name: title })).toBeTruthy();
    expect(container.querySelector<HTMLElement>(".mcrh-closure-data")?.hidden).toBe(!showsData);
  });

  it("shows a busy refresh without replacing the current values", () => {
    view.render(model(), { ...idle, busy: true });

    expect(within(container).getByRole("region")).toHaveAttribute("aria-busy", "true");
    expect(within(container).getByRole("button", { name: "Refresh_Loading" })).toBeDisabled();
    expect(container.textContent).toContain("State_Blocked_Title");
  });

  it("explains and disables refresh while offline", () => {
    view.render(model(), { ...idle, offline: true });
    expect(container.querySelector<HTMLElement>(".mcrh-closure-offline")?.hidden).toBe(false);
    expect(within(container).getByRole("button")).toBeDisabled();
  });

  it("shows a refresh failure as a banner over the current values and keeps retry enabled", () => {
    view.render(model(), idle);
    const banner = within(container).getByRole("alert");
    expect(banner.textContent).toBe("");

    view.render(model(), { ...idle, refreshError: "permission" });
    expect(within(container).getByRole("alert")).toBe(banner);
    expect(banner.textContent).toBe("RefreshError_Permission");
    expect(container.textContent).toContain("State_Blocked_Title");
    expect(within(container).getByRole("button")).toBeEnabled();

    view.render(model(), idle);
    expect(banner.textContent).toBe("");
  });

  it("keeps the reasons panel open and the button focused across re-renders", () => {
    view.render(apiModel, idle);
    const details = container.querySelector("details")!;
    details.open = true;
    const button = within(container).getByRole("button");
    button.focus();

    view.render(apiModel, idle);
    view.render({ ...apiModel, warningCount: 1 }, idle);

    expect(container.querySelector("details")).toBe(details);
    expect(details.open).toBe(true);
    expect(document.activeElement).toBe(button);
  });

  it("does not rewrite unchanged live-region text", () => {
    view.render(model(), idle);
    const title = container.querySelector("h3")!;
    const observer = new MutationObserver(() => undefined);
    observer.observe(container.querySelector(".mcrh-closure-heading__text")!, {
      characterData: true,
      childList: true,
      subtree: true,
    });

    view.render(model(), idle);
    expect(observer.takeRecords()).toHaveLength(0);
    expect(container.querySelector("h3")).toBe(title);
    observer.disconnect();
  });

  it("gives each instance its own title id", () => {
    const other = document.createElement("div");
    document.body.append(other);
    new ClosureReadinessView(other, localizer, String, vi.fn()).render(model(), idle);
    view.render(model(), idle);

    const ids = Array.from(document.querySelectorAll("h3")).map((heading) => heading.id);
    expect(new Set(ids).size).toBe(2);
  });

  it("removes DOM and host styling on destroy", () => {
    view.render(model(), idle);
    view.destroy();
    expect(container.childElementCount).toBe(0);
    expect(container.classList.contains("mcrh-closure-host")).toBe(false);
  });
});

describe("localized formatting", () => {
  it("replaces repeated positional placeholders", () => {
    expect(formatResource("{0} / {1} / {0}", ["one", 2])).toBe("one / 2 / one");
  });
});
