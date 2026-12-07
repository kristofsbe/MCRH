import { fireEvent, waitFor, within } from "@testing-library/dom";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { ClosureApiError, type ClosureApi } from "../ClosureReadiness/api";
import { ClosureReadiness } from "../ClosureReadiness/index";
import { type ClosureApiPayload } from "../ClosureReadiness/model";
import { COMPLAINT_ID, createContext, createInputs } from "./mocks";

const response: ClosureApiPayload = {
  BlockingConditionsJson: '[{"code":"MANDATORY_TASK_OPEN","message":"Task remains open"}]',
  EvaluatedAtUtc: "2026-07-13T21:00:00.400Z",
  EvaluationVersion: "1.0.0",
  ReadyForClosure: false,
  WarningsJson: "[]",
};

describe("ClosureReadiness control", () => {
  let container: HTMLDivElement;

  beforeEach(() => {
    container = document.createElement("div");
    document.body.replaceChildren(container);
  });

  function start(api: ClosureApi, context = createContext()): ClosureReadiness {
    const control = new ClosureReadiness(api);
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);
    return control;
  }

  function refreshButton(): HTMLButtonElement {
    return within(container).getByRole("button");
  }

  it("evaluates the form's record and keeps the reasons until a later evaluation is saved", async () => {
    let resolveRequest: ((value: ClosureApiPayload) => void) | undefined;
    const api: ClosureApi = {
      evaluate: vi.fn(
        () =>
          new Promise<ClosureApiPayload>((resolve) => {
            resolveRequest = resolve;
          }),
      ),
    };
    const control = start(api);

    expect(container.textContent).toContain("State_Blocked_Title");
    fireEvent.click(refreshButton());
    expect(refreshButton()).toHaveTextContent("Refresh_Loading");
    expect(api.evaluate).toHaveBeenCalledWith(COMPLAINT_ID, expect.any(AbortSignal));

    resolveRequest?.(response);
    await waitFor(() => expect(container.textContent).toContain("MANDATORY_TASK_OPEN"));
    expect(refreshButton()).toHaveTextContent("Refresh_Button");

    // The form reloads the columns the custom API saved; Dataverse drops the milliseconds.
    const saved = createInputs();
    saved.blockerCount.raw = 1;
    saved.warningCount.raw = 0;
    saved.closureEvaluatedAt.raw = new Date("2026-07-13T21:00:00Z");
    control.updateView(createContext({ inputs: saved }));
    expect(container.textContent).toContain("MANDATORY_TASK_OPEN");

    saved.closureEvaluatedAt.raw = new Date("2026-07-13T21:05:00Z");
    control.updateView(createContext({ inputs: saved }));
    expect(container.textContent).not.toContain("MANDATORY_TASK_OPEN");
    expect(control.getOutputs()).toEqual({});

    control.destroy();
    expect(container.childElementCount).toBe(0);
  });

  it("formats the saved timestamp with the user's settings", () => {
    start({ evaluate: vi.fn() });
    expect(container.querySelector("time")?.textContent).toBe(
      "formatted:1:2026-07-13T20:30:00.000Z",
    );
  });

  it("keeps the reasons panel open and focus on Refresh across an unrelated updateView", async () => {
    const api: ClosureApi = { evaluate: vi.fn(async () => response) };
    const control = start(api);
    fireEvent.click(refreshButton());
    await waitFor(() => expect(container.textContent).toContain("MANDATORY_TASK_OPEN"));

    const details = container.querySelector("details")!;
    details.open = true;
    refreshButton().focus();
    const focused = document.activeElement;

    control.updateView(createContext());

    expect(container.querySelector("details")).toBe(details);
    expect(details.open).toBe(true);
    expect(document.activeElement).toBe(focused);
  });

  it("shows a permission failure as a banner, keeps the saved values and allows a retry", async () => {
    const evaluate = vi
      .fn<ClosureApi["evaluate"]>()
      .mockRejectedValueOnce(new ClosureApiError("permission", "denied", 403))
      .mockResolvedValueOnce(response);
    start({ evaluate });

    fireEvent.click(refreshButton());
    await waitFor(() =>
      expect(within(container).getByRole("alert")).toHaveTextContent("RefreshError_Permission"),
    );
    expect(container.textContent).toContain("State_Blocked_Title");
    expect(refreshButton()).toBeEnabled();

    fireEvent.click(refreshButton());
    await waitFor(() => expect(container.textContent).toContain("MANDATORY_TASK_OPEN"));
    expect(within(container).getByRole("alert")).toHaveTextContent("");
  });

  it("shows a transient failure as a banner over the saved values", async () => {
    start({
      evaluate: vi.fn(async () => Promise.reject(new ClosureApiError("server", "boom", 500))),
    });

    fireEvent.click(refreshButton());
    await waitFor(() =>
      expect(within(container).getByRole("alert")).toHaveTextContent("RefreshError_Failed"),
    );
    expect(container.textContent).toContain("BlockerCount_Plural");
    expect(refreshButton()).toBeEnabled();
  });

  it("treats a malformed API response as a failed refresh", async () => {
    start({ evaluate: vi.fn(async () => ({ ...response, BlockingConditionsJson: "[1]" })) });

    fireEvent.click(refreshButton());
    await waitFor(() =>
      expect(within(container).getByRole("alert")).toHaveTextContent("RefreshError_Failed"),
    );
  });

  it("aborts an in-flight evaluation when the form moves to another record", () => {
    let requestSignal: AbortSignal | undefined;
    const api: ClosureApi = {
      evaluate: vi.fn((_recordId: string, signal?: AbortSignal) => {
        requestSignal = signal;
        return new Promise<ClosureApiPayload>(() => undefined);
      }),
    };
    const control = start(api);
    fireEvent.click(refreshButton());

    control.updateView(createContext({ entityId: "22222222-2222-4222-8222-222222222222" }));

    expect(requestSignal?.aborted).toBe(true);
    expect(refreshButton()).toHaveTextContent("Refresh_Button");
    expect(refreshButton()).toBeEnabled();
  });

  it.each([null, ""])(
    "renders empty with refresh disabled for an unsaved record (%j)",
    (entityId) => {
      const api: ClosureApi = { evaluate: vi.fn() };
      start(api, createContext({ entityId }));
      expect(container.textContent).toContain("State_Empty_Title");
      expect(refreshButton()).toBeDisabled();
    },
  );

  it("disables refresh while offline", () => {
    start({ evaluate: vi.fn() }, createContext({ offline: true }));
    expect(refreshButton()).toBeDisabled();
  });

  it("keeps refresh available when the bound field is read-only", () => {
    start({ evaluate: vi.fn() }, createContext({ disabled: true }));
    expect(refreshButton()).toBeEnabled();
  });
});
