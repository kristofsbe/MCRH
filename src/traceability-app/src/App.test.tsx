import { act, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import {
  createSyntheticDataProvider,
  type WorkbenchDataProvider,
} from "./dataProvider";
import {
  closureChoices,
  integrationChoices,
  lifecycleChoices,
  riskChoices,
} from "./contracts";
import { createDataverseProvider } from "./dataverseProvider";
import type { WorkbenchLoadResult } from "./types";

const provider = createSyntheticDataProvider(0);

describe("Traceability Workbench", () => {
  it("renders the complete ready-state workspace and selects a complaint", async () => {
    const user = userEvent.setup();
    render(<App provider={provider} initialDemoState="ready" />);

    expect(
      await screen.findByRole("heading", { name: "Traceability graph" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("QC-DEMO-CRITICAL").length).toBeGreaterThan(0);
    expect(
      screen.getByRole("heading", { name: "Closure readiness" }),
    ).toBeInTheDocument();
    expect(screen.getByText("INVESTIGATION_INCOMPLETE")).toBeInTheDocument();
    expect(
      screen.getByRole("img", { name: /traceability relationship graph/i }),
    ).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: /QC-DEMO-READY/i }));
    expect(
      screen.getByText(/No current closure blockers or warnings\./),
    ).toBeInTheDocument();
    expect(screen.getByText("V100 Control Valve")).toBeInTheDocument();
  });

  it("filters by text and canonical choice values", async () => {
    const user = userEvent.setup();
    render(<App provider={provider} initialDemoState="ready" />);
    await screen.findByRole("heading", { name: "Traceability graph" });

    await user.selectOptions(screen.getByLabelText("Risk"), "Critical");
    const results = screen.getByRole("list", { name: "Complaint results" });
    expect(within(results).getAllByRole("button")).toHaveLength(1);
    expect(within(results).getByText("QC-DEMO-CRITICAL")).toBeInTheDocument();

    await user.type(screen.getByLabelText("Search complaints"), "not-present");
    expect(
      screen.getByText("No complaints match these filters."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "No matching traceability view" }),
    ).toBeInTheDocument();
  });

  it("shows a loading state without implying a write", () => {
    const pendingProvider: WorkbenchDataProvider = {
      source: "synthetic",
      load: () => new Promise(() => undefined),
    };
    render(<App provider={pendingProvider} />);

    expect(
      screen.getByRole("heading", { name: "Loading traceability snapshot" }),
    ).toBeInTheDocument();
    expect(screen.getByText("Read-only")).toBeInTheDocument();
  });

  it("renders empty, permission, error, and offline states", async () => {
    const { rerender } = render(
      <App provider={provider} initialDemoState="empty" />,
    );
    expect(
      await screen.findByRole("heading", {
        name: "No complaints are available",
      }),
    ).toBeInTheDocument();

    rerender(
      <App
        key="permission"
        provider={provider}
        initialDemoState="permission"
      />,
    );
    expect(
      await screen.findByRole("heading", {
        name: "Traceability access is not available",
      }),
    ).toBeInTheDocument();

    rerender(<App key="error" provider={provider} initialDemoState="error" />);
    expect(
      await screen.findByRole("heading", {
        name: "The snapshot could not be loaded",
      }),
    ).toBeInTheDocument();

    rerender(
      <App key="offline" provider={provider} initialDemoState="offline" />,
    );
    expect(await screen.findByText("Working offline")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Traceability graph" }),
    ).toBeInTheDocument();
  });

  it("provides native labels, selection semantics, and a text graph equivalent", async () => {
    render(<App provider={provider} initialDemoState="ready" />);
    await screen.findByRole("heading", { name: "Traceability graph" });

    expect(screen.getByLabelText("Search complaints")).toHaveAttribute(
      "type",
      "search",
    );
    expect(
      screen.getByRole("button", { name: /QC-DEMO-CRITICAL/i }),
    ).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText("Text relationship view")).toBeInTheDocument();
    expect(document.querySelector('a[href="#main-content"]')).toHaveTextContent(
      "Skip to workbench",
    );
  });

  it("labels synthetic data and offers the demo state selector", async () => {
    render(<App provider={provider} initialDemoState="ready" />);
    await screen.findByRole("heading", { name: "Traceability graph" });

    expect(screen.getByText(/^Synthetic fixtures/)).toBeInTheDocument();
    expect(screen.getByLabelText("Demo state")).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Integration health" }),
    ).toBeInTheDocument();
  });

  it("ignores a load that finishes after the demo state changed", async () => {
    const user = userEvent.setup();
    let finishReady: (result: WorkbenchLoadResult) => void = () => undefined;
    const slowProvider: WorkbenchDataProvider = {
      source: "synthetic",
      load: (state) =>
        state === "ready"
          ? new Promise((resolve) => (finishReady = resolve))
          : Promise.resolve({ complaints: [], stale: false }),
    };
    render(<App provider={slowProvider} initialDemoState="ready" />);

    await user.selectOptions(screen.getByLabelText("Demo state"), "empty");
    await screen.findByRole("heading", { name: "No complaints are available" });
    await act(async () => {
      finishReady(await provider.load("ready"));
    });

    expect(
      screen.getByRole("heading", { name: "No complaints are available" }),
    ).toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Traceability graph" }),
    ).not.toBeInTheDocument();
  });

  it("shows real Dataverse header columns and says what was not read", async () => {
    const dataverseProvider = createDataverseProvider({
      async getAll() {
        return {
          success: true,
          data: [
            {
              mcrh_name: "QC-20260713-AB12CD34",
              mcrh_legalentity: "BE01",
              mcrh_itemnumber: "PUMP-MX400",
              mcrh_batchnumber: "BATCH-260421",
              mcrh_calculatedrisk: riskChoices.High,
              mcrh_lifecycle: lifecycleChoices.Triage,
              mcrh_closurereadiness: closureChoices.Blocked,
              mcrh_blockercount: 2,
              mcrh_warningcount: 0,
              mcrh_correlationid: "corr-live-1",
              mcrh_integrationstate: integrationChoices.NotRequired,
            },
          ],
        };
      },
    });
    render(<App provider={dataverseProvider} initialDemoState="ready" />);

    expect(
      await screen.findByRole("heading", {
        name: "Traceability detail not loaded",
      }),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/^Dataverse complaint headers/),
    ).toBeInTheDocument();
    expect(screen.queryByLabelText("Demo state")).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Traceability graph" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByText("Cached on the complaint record"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("heading", { name: "Details" }),
    ).toBeInTheDocument();
    expect(screen.getAllByText("Blocked").length).toBeGreaterThan(0);
    expect(screen.getAllByText("QC-20260713-AB12CD34").length).toBeGreaterThan(
      0,
    );
  });

  it("shows the permission state when the SDK reports 403", async () => {
    const deniedProvider = createDataverseProvider({
      async getAll() {
        return {
          success: false,
          data: [],
          error: { message: "Forbidden", status: 403 },
        };
      },
    });
    render(<App provider={deniedProvider} initialDemoState="ready" />);

    expect(
      await screen.findByRole("heading", {
        name: "Traceability access is not available",
      }),
    ).toBeInTheDocument();
  });
});
