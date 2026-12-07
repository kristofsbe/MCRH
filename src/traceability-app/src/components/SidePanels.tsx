import { closureTone, formatUtcDateTime, integrationTone } from "../display";
import type { ComplaintWorkbenchItem, Reason } from "../types";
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
  const { detail } = complaint;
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
        {detail ? (
          <>
            <Detail label="Product" value={detail.product?.name} />
            <Detail label="Product family" value={detail.product?.family} />
            <Detail label="Batch quality" value={detail.batch?.qualityStatus} />
            <Detail
              label="Investigation"
              value={
                detail.investigation
                  ? `${detail.investigation.name} · ${detail.investigation.status}`
                  : undefined
              }
            />
          </>
        ) : null}
      </dl>
      {detail ? (
        <>
          <div className="prose-detail">
            <h3>Reported issue</h3>
            <p>{detail.description}</p>
          </div>
          <div className="prose-detail">
            <h3>Customer impact</h3>
            <p>{detail.customerImpact ?? "Not recorded."}</p>
          </div>
        </>
      ) : (
        <p className="panel-footnote">
          Description, product, batch and investigation are not read by this
          app.
        </p>
      )}
    </section>
  );
}

function ReadinessPanel({ complaint }: SidePanelsProps) {
  const evaluation = complaint.detail?.closure;
  const cached = complaint.cachedClosure;
  const state = evaluation?.state ?? cached.state;
  const blockers = evaluation?.blockers.length ?? cached.blockerCount;
  const warnings = evaluation?.warnings.length ?? cached.warningCount;
  const evaluatedAtUtc = evaluation?.evaluatedAtUtc ?? cached.evaluatedAtUtc;

  return (
    <section className="info-panel" aria-labelledby="readiness-title">
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">
            {evaluation
              ? "Closure evaluation"
              : "Cached on the complaint record"}
          </p>
          <h2 id="readiness-title">Closure readiness</h2>
        </div>
        <StatusPill value={state} tone={closureTone(state)} />
      </div>
      <div className="metric-row">
        <div>
          <strong>{blockers ?? "—"}</strong>
          <span>Blockers</span>
        </div>
        <div>
          <strong>{warnings ?? "—"}</strong>
          <span>Warnings</span>
        </div>
        <div>
          <strong>{evaluation?.riskLevel ?? complaint.risk}</strong>
          <span>Risk</span>
        </div>
      </div>
      {evaluation?.blockers.length ? (
        <ReasonList
          title="Blocking conditions"
          reasons={evaluation.blockers}
          tone="danger"
        />
      ) : null}
      {evaluation?.warnings.length ? (
        <ReasonList
          title="Warnings"
          reasons={evaluation.warnings}
          tone="warning"
        />
      ) : null}
      {evaluation &&
      !evaluation.blockers.length &&
      !evaluation.warnings.length ? (
        <p className="success-note">
          ✓ No current closure blockers or warnings.
        </p>
      ) : null}
      <p className="panel-footnote">
        {evaluatedAtUtc
          ? `Evaluated ${formatUtcDateTime(evaluatedAtUtc)}`
          : "Not evaluated yet"}
        {evaluation ? ` · Rule version ${evaluation.evaluationVersion}` : ""}
        {evaluation ? null : " · Reasons are not read by this app"}
      </p>
    </section>
  );
}

function IntegrationPanel({ complaint }: SidePanelsProps) {
  const integration = complaint.detail?.integration;

  return (
    <section className="info-panel" aria-labelledby="integration-title">
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">External operations</p>
          <h2 id="integration-title">Integration health</h2>
        </div>
        <StatusPill
          value={complaint.integrationState}
          tone={integrationTone(complaint.integrationState)}
        />
      </div>
      <p className="correlation">
        <span>Correlation</span>
        <code>{complaint.correlationId}</code>
      </p>
      {integration ? (
        <IntegrationHistory integration={integration} />
      ) : (
        <p className="panel-footnote">
          Integration requests and failures are not read by this app.
        </p>
      )}
    </section>
  );
}

function IntegrationHistory({
  integration,
}: {
  integration: NonNullable<ComplaintWorkbenchItem["detail"]>["integration"];
}) {
  const unresolved = integration.failures.filter(
    (failure) => !failure.resolved,
  );
  return (
    <>
      <ul className="request-list" aria-label="Integration requests">
        {integration.requests.map((request) => (
          <li key={request.name}>
            <div>
              <strong>{request.operation}</strong>
              <span>{request.name}</span>
            </div>
            <div className="request-list__status">
              <StatusPill
                value={request.state}
                tone={integrationTone(request.state)}
              />
              <span>
                {request.attempts}{" "}
                {request.attempts === 1 ? "attempt" : "attempts"}
              </span>
            </div>
          </li>
        ))}
      </ul>
      {integration.failures.length ? (
        <details className="failure-details" open={unresolved.length > 0}>
          <summary>
            {unresolved.length} unresolved · {integration.failures.length} total
            failure records
          </summary>
          <ul>
            {integration.failures.map((failure) => (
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
    </>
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
  reasons: Reason[];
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
