import { fireEvent, waitFor, within } from "@testing-library/dom";
import { describe, expect, it, vi } from "vitest";

import { ClosureApiError, type ClosureApi } from "../ClosureReadiness/api";
import { ClosureReadiness } from "../ClosureReadiness/index";
import { type ClosureApiPayload } from "../ClosureReadiness/model";
import { createContext, createInputs } from "./mocks";

const response: ClosureApiPayload = {
  BlockingConditionsJson: '[{"code":"MANDATORY_TASK_OPEN","message":"Task remains open"}]',
  EvaluatedAtUtc: "2026-07-13T21:00:00Z",
  EvaluationVersion: "1.0.0",
  ReadyForClosure: false,
  RiskLevel: 100000003,
  WarningsJson: "[]",
};

describe("ClosureReadiness control lifecycle", () => {
  it("renders cached data, loads explicitly, and renders the custom API result", async () => {
    let resolveRequest: ((value: ClosureApiPayload) => void) | undefined;
    const api: ClosureApi = {
      evaluate: vi.fn(
        () =>
          new Promise<ClosureApiPayload>((resolve) => {
            resolveRequest = resolve;
          }),
      ),
    };
    const context = createContext();
    const container = document.createElement("div");
    const control = new ClosureReadiness(api);
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);

    expect(container.textContent).toContain("State_Blocked_Title");
    fireEvent.click(within(container).getByRole("button", { name: "Refresh_Button" }));
    expect(container.textContent).toContain("State_Loading_Title");
    expect(api.evaluate).toHaveBeenCalledWith(
      "11111111-1111-4111-8111-111111111111",
      expect.any(AbortSignal),
    );

    resolveRequest?.(response);
    await waitFor(() => expect(container.textContent).toContain("MANDATORY_TASK_OPEN"));
    expect(container.textContent).toContain("EvaluationVersion_Label");

    const persistedInputs = createInputs();
    persistedInputs.blockerCount.raw = 1;
    persistedInputs.warningCount.raw = 0;
    persistedInputs.closureEvaluatedAt.raw = new Date(response.EvaluatedAtUtc);
    control.updateView(createContext({ inputs: persistedInputs }));
    expect(container.textContent).toContain("MANDATORY_TASK_OPEN");

    persistedInputs.closureEvaluatedAt.raw = new Date("2026-07-13T21:05:00Z");
    control.updateView(createContext({ inputs: persistedInputs }));
    expect(container.textContent).not.toContain("MANDATORY_TASK_OPEN");
    expect(control.getOutputs()).toEqual({});

    control.destroy();
    expect(container.childElementCount).toBe(0);
  });

  it("maps an authorization failure to the permission state", async () => {
    const api: ClosureApi = {
      evaluate: vi.fn(async () => {
        throw new ClosureApiError("permission", "denied", 403);
      }),
    };
    const context = createContext();
    const container = document.createElement("div");
    const control = new ClosureReadiness(api);
    control.init(context, vi.fn(), {}, container);
    control.updateView(context);

    fireEvent.click(within(container).getByRole("button"));
    await waitFor(() => expect(container.textContent).toContain("State_Permission_Title"));
    expect(within(container).getByRole("button")).toBeDisabled();
  });

  it("aborts an in-flight evaluation when the bound record changes", () => {
    let requestSignal: AbortSignal | undefined;
    const api: ClosureApi = {
      evaluate: vi.fn((_recordId: string, signal?: AbortSignal) => {
        requestSignal = signal;
        return new Promise<ClosureApiPayload>(() => undefined);
      }),
    };
    const firstContext = createContext();
    const container = document.createElement("div");
    const control = new ClosureReadiness(api);
    control.init(firstContext, vi.fn(), {}, container);
    control.updateView(firstContext);
    fireEvent.click(within(container).getByRole("button"));

    const secondInputs = createInputs();
    secondInputs.complaintId.raw = "22222222-2222-4222-8222-222222222222";
    control.updateView(createContext({ inputs: secondInputs }));

    expect(requestSignal?.aborted).toBe(true);
    expect(container.textContent).toContain("State_Blocked_Title");
  });

  it("renders empty for an unsaved record and disables refresh while offline", () => {
    const api: ClosureApi = { evaluate: vi.fn(async () => response) };
    const inputs = createInputs();
    inputs.complaintId.raw = null;
    const emptyContext = createContext({ inputs });
    const container = document.createElement("div");
    const control = new ClosureReadiness(api);
    control.init(emptyContext, vi.fn(), {}, container);
    control.updateView(emptyContext);
    expect(container.textContent).toContain("State_Empty_Title");
    expect(within(container).getByRole("button")).toBeDisabled();

    const offlineContext = createContext({ offline: true });
    control.updateView(offlineContext);
    expect(within(container).getByRole("button")).toBeDisabled();
    expect(api.evaluate).not.toHaveBeenCalled();
  });
});
