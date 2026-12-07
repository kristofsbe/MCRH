import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { App } from "./App";
import {
  createSyntheticDataProvider,
  type WorkbenchDataProvider,
} from "./dataProvider";
import { createDataverseDemoProvider } from "./dataverseDemoProvider";
import { rawSyntheticComplaints } from "./fixtures";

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

  it("labels a proven seed set and never renders unqueried live narratives", async () => {
    const liveDemoProvider = createDataverseDemoProvider({
      async getAll() {
        return {
          data: rawSyntheticComplaints.map(({ complaint }) => ({
            mcrh_name: complaint.mcrh_name,
            mcrh_legalentity: complaint.mcrh_legalentity,
            mcrh_itemnumber: complaint.mcrh_itemnumber,
            mcrh_batchnumber: complaint.mcrh_batchnumber,
            mcrh_description: "LIVE NARRATIVE MUST NOT RENDER",
            mcrh_customerimpact: "LIVE IMPACT MUST NOT RENDER",
          })),
        };
      },
    });

    render(<App provider={liveDemoProvider} initialDemoState="ready" />);

    expect(
      await screen.findByText(/Current-user Dataverse confirmed/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/Dataverse-confirmed canonical seed set/i),
    ).toBeInTheDocument();
    expect(screen.queryByText(/LIVE NARRATIVE/i)).not.toBeInTheDocument();
    expect(screen.queryByText(/LIVE IMPACT/i)).not.toBeInTheDocument();
    expect(screen.getByText("Portfolio demo")).toBeInTheDocument();
  });

  it("shows metadata-only truth labels and no details when seed proof fails", async () => {
    const unprovenProvider = createDataverseDemoProvider({
      async getAll() {
        return {
          data: rawSyntheticComplaints.slice(0, 1).map(({ complaint }) => ({
            mcrh_name: complaint.mcrh_name,
            mcrh_legalentity: complaint.mcrh_legalentity,
            mcrh_itemnumber: complaint.mcrh_itemnumber,
            mcrh_batchnumber: complaint.mcrh_batchnumber,
            mcrh_description: "UNPROVEN LIVE NARRATIVE",
          })),
        };
      },
    });

    render(<App provider={unprovenProvider} initialDemoState="ready" />);

    expect(
      await screen.findByText(/Synthetic seed proof failed/i),
    ).toBeInTheDocument();
    expect(
      screen.getByText(/No unverified narrative or detail rendered/i),
    ).toBeInTheDocument();
    expect(
      screen.queryByText(/UNPROVEN LIVE NARRATIVE/i),
    ).not.toBeInTheDocument();
    expect(
      screen.queryByRole("heading", { name: "Complaint details" }),
    ).not.toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Retry seed proof" }),
    ).toBeInTheDocument();
  });
});
