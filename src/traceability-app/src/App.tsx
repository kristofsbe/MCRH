import { useEffect, useMemo, useState } from "react";
import { ComplaintList } from "./components/ComplaintList";
import { Filters, type FilterValues } from "./components/Filters";
import { SidePanels } from "./components/SidePanels";
import { StatusPill } from "./components/StatusPill";
import { Timeline } from "./components/Timeline";
import { TraceabilityGraph } from "./components/TraceabilityGraph";
import {
  providerFromEnvironment,
  type WorkbenchDataProvider,
} from "./dataProvider";
import {
  WorkbenchLoadError,
  type ComplaintWorkbenchItem,
  type DemoState,
  type WorkbenchLoadResult,
} from "./types";

const defaultProvider = providerFromEnvironment();
const noComplaints: ComplaintWorkbenchItem[] = [];
const emptyFilters: FilterValues = {
  query: "",
  risk: "All",
  lifecycle: "All",
  integration: "All",
};
const demoStates: DemoState[] = [
  "ready",
  "empty",
  "error",
  "permission",
  "offline",
];

interface AppProps {
  provider?: WorkbenchDataProvider;
  initialDemoState?: DemoState;
}

type LoadState =
  | { status: "loading" }
  | { status: "loaded"; result: WorkbenchLoadResult }
  | { status: "error"; error: WorkbenchLoadError };

function configuredInitialState(): DemoState {
  const configured = import.meta.env.VITE_MCRH_DEMO_STATE;
  return demoStates.includes(configured as DemoState)
    ? (configured as DemoState)
    : "ready";
}

export function App({
  provider = defaultProvider,
  initialDemoState = configuredInitialState(),
}: AppProps) {
  const [demoState, setDemoState] = useState<DemoState>(initialDemoState);
  const [refreshSequence, setRefreshSequence] = useState(0);
  const [loadState, setLoadState] = useState<LoadState>({ status: "loading" });
  const [filters, setFilters] = useState<FilterValues>(emptyFilters);
  const [selectedReference, setSelectedReference] = useState<string>();

  useEffect(() => {
    const controller = new AbortController();
    provider
      .load(demoState, controller.signal)
      .then((result) => {
        setLoadState({ status: "loaded", result });
        setSelectedReference(
          (current) => current ?? result.complaints[0]?.reference,
        );
      })
      .catch((error: unknown) => {
        if (error instanceof DOMException && error.name === "AbortError")
          return;
        setLoadState({
          status: "error",
          error:
            error instanceof WorkbenchLoadError
              ? error
              : new WorkbenchLoadError(
                  "error",
                  "An unexpected local data error occurred.",
                ),
        });
      });
    return () => controller.abort();
  }, [demoState, provider, refreshSequence]);

  const complaints =
    loadState.status === "loaded" ? loadState.result.complaints : noComplaints;
  const filteredComplaints = useMemo(
    () => filterComplaints(complaints, filters),
    [complaints, filters],
  );
  const selectedComplaint =
    filteredComplaints.find(
      (complaint) => complaint.reference === selectedReference,
    ) ?? filteredComplaints[0];

  return (
    <div className="app-shell">
      <a className="skip-link" href="#main-content">
        Skip to workbench
      </a>
      <header className="app-header">
        <div className="brand-block">
          <span className="brand-mark" aria-hidden="true">
            M
          </span>
          <div>
            <p>Manufacturing Complaint Resolution Hub</p>
            <h1>Traceability Workbench</h1>
          </div>
        </div>
        <div className="header-actions">
          <StatusPill value="Read-only" tone="positive" />
          <div className="demo-state-field">
            <label htmlFor="demo-state">Demo state</label>
            <select
              id="demo-state"
              value={demoState}
              onChange={(event) => {
                setLoadState({ status: "loading" });
                setDemoState(event.currentTarget.value as DemoState);
                setSelectedReference(undefined);
              }}
            >
              {demoStates.map((state) => (
                <option key={state} value={state}>
                  {capitalize(state)}
                </option>
              ))}
            </select>
          </div>
          <button
            type="button"
            className="button button--header"
            onClick={() => {
              setLoadState({ status: "loading" });
              setRefreshSequence((value) => value + 1);
            }}
          >
            <span aria-hidden="true">↻</span> Refresh snapshot
          </button>
        </div>
      </header>

      <div className="truth-banner" role="note">
        <span aria-hidden="true">ⓘ</span>
        <p>
          {loadState.status === "loaded" &&
          loadState.result.source === "dataverse-demo"
            ? loadState.result.syntheticSeedVerified
              ? "Dataverse-confirmed canonical seed set · Reviewed synthetic details"
              : "Current-user Dataverse metadata check · No unverified narrative or detail rendered"
            : "Local synthetic demonstration · Closure results are displayed, never recalculated here."}
        </p>
      </div>

      <main id="main-content" tabIndex={-1}>
        {loadState.status === "loading" ? <LoadingState /> : null}
        {loadState.status === "error" ? (
          <ErrorState
            error={loadState.error}
            onRetry={() => {
              setLoadState({ status: "loading" });
              setRefreshSequence((value) => value + 1);
            }}
          />
        ) : null}
        {loadState.status === "loaded" && complaints.length === 0 ? (
          <EmptyState
            notice={loadState.result.notice}
            actionLabel={
              loadState.result.source === "dataverse-demo"
                ? "Retry seed proof"
                : "Load synthetic demo"
            }
            onReset={() => {
              setLoadState({ status: "loading" });
              setDemoState("ready");
              setRefreshSequence((value) => value + 1);
            }}
          />
        ) : null}
        {loadState.status === "loaded" && complaints.length > 0 ? (
          <>
            {loadState.result.notice && !loadState.result.stale ? (
              <div className="source-banner" role="note">
                <span aria-hidden="true">ⓘ</span>
                <p>{loadState.result.notice}</p>
              </div>
            ) : null}
            {loadState.result.stale ? (
              <div className="offline-banner" role="status">
                <span aria-hidden="true">⌁</span>
                <div>
                  <strong>Working offline</strong>
                  <p>{loadState.result.notice}</p>
                </div>
              </div>
            ) : null}
            <Filters
              values={filters}
              onChange={setFilters}
              onReset={() => setFilters(emptyFilters)}
            />
            <p className="sr-only" aria-live="polite">
              {filteredComplaints.length} complaint records match the current
              filters.
            </p>
            <div className="workbench-grid">
              <ComplaintList
                complaints={filteredComplaints}
                selectedReference={selectedComplaint?.reference}
                onSelect={setSelectedReference}
              />
              {selectedComplaint ? (
                <>
                  <div className="visual-column">
                    <TraceabilityGraph graph={selectedComplaint.graph} />
                    <Timeline events={selectedComplaint.timeline} />
                  </div>
                  <SidePanels complaint={selectedComplaint} />
                </>
              ) : (
                <section className="no-selection-state" role="status">
                  <h2>No matching traceability view</h2>
                  <p>Clear or adjust the filters to select a complaint.</p>
                </section>
              )}
            </div>
          </>
        ) : null}
      </main>
      <footer className="app-footer">
        <span>Portfolio demo</span>
        <p>
          All displayed people, customers, orders, and complaints are synthetic.
        </p>
      </footer>
    </div>
  );
}

function LoadingState() {
  return (
    <section
      className="full-state loading-state"
      role="status"
      aria-live="polite"
    >
      <div className="spinner" aria-hidden="true" />
      <h2>Loading traceability snapshot</h2>
      <p>Adapting complaint, closure, and integration records…</p>
      <div className="skeleton-grid" aria-hidden="true">
        <span />
        <span />
        <span />
      </div>
    </section>
  );
}

function ErrorState({
  error,
  onRetry,
}: {
  error: WorkbenchLoadError;
  onRetry: () => void;
}) {
  const permission = error.kind === "permission";
  return (
    <section className="full-state error-state" role="alert">
      <span className="large-state-icon" aria-hidden="true">
        {permission ? "⛨" : "!"}
      </span>
      <p className="eyebrow">
        {permission ? "Permission required" : "Load failed"}
      </p>
      <h2>
        {permission
          ? "Traceability access is not available"
          : "The snapshot could not be loaded"}
      </h2>
      <p>{error.message}</p>
      <p className="muted">
        {permission
          ? "Ask a Power Platform administrator to verify the app user and Dataverse read permissions."
          : "Retry the read operation. This workbench never writes during recovery."}
      </p>
      <button
        type="button"
        className="button button--primary"
        onClick={onRetry}
      >
        Retry read
      </button>
    </section>
  );
}

function EmptyState({
  notice,
  actionLabel,
  onReset,
}: {
  notice?: string;
  actionLabel: string;
  onReset: () => void;
}) {
  return (
    <section className="full-state empty-state" role="status">
      <span className="large-state-icon" aria-hidden="true">
        ◌
      </span>
      <p className="eyebrow">No records</p>
      <h2>No complaints are available</h2>
      <p>
        {notice ??
          "The data source returned successfully, but it did not contain complaint traceability records."}
      </p>
      <button
        type="button"
        className="button button--primary"
        onClick={onReset}
      >
        {actionLabel}
      </button>
    </section>
  );
}

function filterComplaints(
  complaints: ComplaintWorkbenchItem[],
  filters: FilterValues,
): ComplaintWorkbenchItem[] {
  const query = filters.query.trim().toLocaleLowerCase();
  return complaints.filter((complaint) => {
    const searchable = [
      complaint.reference,
      complaint.itemNumber,
      complaint.batchNumber,
      complaint.serialNumber,
      complaint.product?.name,
    ]
      .filter(Boolean)
      .join(" ")
      .toLocaleLowerCase();
    return (
      (!query || searchable.includes(query)) &&
      (filters.risk === "All" || complaint.risk === filters.risk) &&
      (filters.lifecycle === "All" ||
        complaint.lifecycle === filters.lifecycle) &&
      (filters.integration === "All" ||
        complaint.integrationState === filters.integration)
    );
  });
}

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1);
}
