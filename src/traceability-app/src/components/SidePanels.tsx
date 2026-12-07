import type { ComplaintWorkbenchItem } from "../types";
import { StatusPill } from "./StatusPill";

interface SidePanelsProps {
  complaint: ComplaintWorkbenchItem;
}

export function SidePanels({ complaint }: SidePanelsProps) {
  return (
    <aside className="side-panels" aria-label="Selected complaint information">
      <DetailsPanel complaint={complaint} />
      <ReadinessPanel complaint={complaint} />
      <IntegrationPanel complaint={complaint} />
    </aside>
  );
}

function DetailsPanel({ complaint }: SidePanelsProps) {
  return (
    <section className="info-panel" aria-labelledby="details-title">
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">Selected complaint</p>
          <h2 id="details-title">Details</h2>
        </div>
        <StatusPill value={complaint.lifecycle} tone="info" />
      </div>
      <dl className="detail-grid">
        <Detail label="Reference" value={complaint.reference} />
        <Detail label="Legal entity" value={complaint.legalEntity} />
        <Detail label="Item" value={complaint.itemNumber} />
        <Detail label="Serial" value={complaint.serialNumber} />
        <Detail label="Batch" value={complaint.batchNumber} />
        <Detail label="Product" value={complaint.product?.name} />
        <Detail label="Product family" value={complaint.product?.family} />
        <Detail label="Batch quality" value={complaint.batch?.qualityStatus} />
        <Detail
          label="Investigation"
          value={
            complaint.investigation
              ? `${complaint.investigation.name} · ${complaint.investigation.status}`
              : undefined
          }
        />
      </dl>
      <div className="prose-detail">
        <h3>Reported issue</h3>
        <p>{complaint.description}</p>
      </div>
      <div className="prose-detail">
        <h3>Customer impact</h3>
        <p>{complaint.customerImpact ?? "Not recorded."}</p>
      </div>
    </section>
  );
}

function ReadinessPanel({ complaint }: SidePanelsProps) {
  const closure = complaint.closure;
  const tone =
    closure.state === "Ready"
      ? "positive"
      : closure.state === "Blocked"
        ? "danger"
        : closure.state === "Warning"
          ? "warning"
          : "neutral";

  return (
    <section className="info-panel" aria-labelledby="readiness-title">
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">Authoritative API result</p>
          <h2 id="readiness-title">Closure readiness</h2>
        </div>
        <StatusPill value={closure.state} tone={tone} />
      </div>
      <div className="metric-row">
        <div>
          <strong>{closure.blockers.length}</strong>
          <span>Blockers</span>
        </div>
        <div>
          <strong>{closure.warnings.length}</strong>
          <span>Warnings</span>
        </div>
        <div>
          <strong>{closure.riskLevel}</strong>
          <span>Risk</span>
        </div>
      </div>
      {closure.blockers.length ? (
        <ReasonList
          title="Blocking conditions"
          reasons={closure.blockers}
          tone="danger"
        />
      ) : null}
      {closure.warnings.length ? (
        <ReasonList
          title="Warnings"
          reasons={closure.warnings}
          tone="warning"
        />
      ) : null}
      {!closure.blockers.length && !closure.warnings.length ? (
        <p className="success-note">
          ✓ No current closure blockers or warnings.
        </p>
      ) : null}
      <p className="panel-footnote">
        Evaluated {formatDateTime(closure.evaluatedAtUtc)} · Rule version{" "}
        {closure.evaluationVersion}
      </p>
    </section>
  );
}

function IntegrationPanel({ complaint }: SidePanelsProps) {
  const unresolved = complaint.integration.failures.filter(
    (failure) => !failure.resolved,
  );
  const tone =
    complaint.integrationState === "Complete"
      ? "positive"
      : complaint.integrationState === "Failed"
        ? "danger"
        : "warning";

  return (
    <section className="info-panel" aria-labelledby="integration-title">
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">External operations</p>
          <h2 id="integration-title">Integration health</h2>
        </div>
        <StatusPill value={complaint.integrationState} tone={tone} />
      </div>
      <p className="correlation">
        <span>Correlation</span>
        <code>{complaint.correlationId}</code>
      </p>
      <ul className="request-list" aria-label="Integration requests">
        {complaint.integration.requests.map((request) => (
          <li key={request.name}>
            <div>
              <strong>{request.operation}</strong>
              <span>{request.name}</span>
            </div>
            <div className="request-list__status">
              <StatusPill value={request.state} />
              <span>
                {request.attempts}{" "}
                {request.attempts === 1 ? "attempt" : "attempts"}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {complaint.integration.failures.length ? (
        <details className="failure-details" open={unresolved.length > 0}>
          <summary>
            {unresolved.length} unresolved ·{" "}
            {complaint.integration.failures.length} total failure records
          </summary>
          <ul>
            {complaint.integration.failures.map((failure) => (
              <li key={failure.name}>
                <div>
                  <strong>{failure.category}</strong>{" "}
                  {failure.httpStatus ? `HTTP ${failure.httpStatus}` : ""}
                  {failure.resolved ? (
                    <StatusPill value="Resolved" tone="positive" />
                  ) : (
                    <StatusPill value="Open" tone="danger" />
                  )}
                </div>
                <p>{failure.message}</p>
              </li>
            ))}
          </ul>
        </details>
      ) : (
        <p className="success-note">✓ No integration failures recorded.</p>
      )}
    </section>
  );
}

function Detail({ label, value }: { label: string; value?: string }) {
  return (
    <div>
      <dt>{label}</dt>
      <dd>{value ?? "—"}</dd>
    </div>
  );
}

function ReasonList({
  title,
  reasons,
  tone,
}: {
  title: string;
  reasons: ComplaintWorkbenchItem["closure"]["blockers"];
  tone: "danger" | "warning";
}) {
  return (
    <div className={`reason-list reason-list--${tone}`}>
      <h3>{title}</h3>
      <ul>
        {reasons.map((reason) => (
          <li key={reason.code}>
            <span aria-hidden="true">{tone === "danger" ? "×" : "!"}</span>
            <div>
              <strong>{reason.message}</strong>
              <code>{reason.code}</code>
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}

function formatDateTime(value: string): string {
  return new Intl.DateTimeFormat("en", {
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    timeZone: "UTC",
    timeZoneName: "short",
  }).format(new Date(value));
}
