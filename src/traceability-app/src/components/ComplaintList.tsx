import type { ComplaintWorkbenchItem } from "../types";
import { StatusPill } from "./StatusPill";

interface ComplaintListProps {
  complaints: ComplaintWorkbenchItem[];
  selectedReference?: string;
  onSelect: (reference: string) => void;
}

function riskTone(
  risk: ComplaintWorkbenchItem["risk"],
): "neutral" | "warning" | "danger" | "info" {
  if (risk === "Critical") return "danger";
  if (risk === "High") return "warning";
  if (risk === "Medium") return "info";
  return "neutral";
}

export function ComplaintList({
  complaints,
  selectedReference,
  onSelect,
}: ComplaintListProps) {
  return (
    <section
      className="complaint-list-panel"
      aria-labelledby="complaints-title"
    >
      <div className="section-heading">
        <div>
          <p className="eyebrow">Quality complaints</p>
          <h2 id="complaints-title">Matching records</h2>
        </div>
        <span
          className="count-badge"
          aria-label={`${complaints.length} records`}
        >
          {complaints.length}
        </span>
      </div>

      {complaints.length === 0 ? (
        <div className="inline-empty" role="status">
          <span className="state-icon" aria-hidden="true">
            0
          </span>
          <p>No complaints match these filters.</p>
          <p className="muted">Try a broader reference, item, or status.</p>
        </div>
      ) : (
        <ul className="complaint-list" aria-label="Complaint results">
          {complaints.map((complaint) => (
            <li key={complaint.reference}>
              <button
                type="button"
                className="complaint-card"
                aria-pressed={selectedReference === complaint.reference}
                onClick={() => onSelect(complaint.reference)}
              >
                <span className="complaint-card__topline">
                  <strong>{complaint.reference}</strong>
                  <StatusPill
                    value={complaint.risk}
                    tone={riskTone(complaint.risk)}
                  />
                </span>
                <span className="complaint-card__product">
                  {complaint.itemNumber} · {complaint.batchNumber ?? "No batch"}
                </span>
                <span className="complaint-card__meta">
                  <span>{complaint.legalEntity}</span>
                  <span>{complaint.lifecycle}</span>
                  <span>{complaint.integrationState}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
