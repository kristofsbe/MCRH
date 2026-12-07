import { formatUtcDateTime } from "../display";
import type { ComplaintDetail } from "../types";
import { StatusPill } from "./StatusPill";

interface TimelineProps {
  events: ComplaintDetail["timeline"];
}

export function Timeline({ events }: TimelineProps) {
  return (
    <section
      className="visual-card timeline-panel"
      aria-labelledby="timeline-title"
    >
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">Operational history</p>
          <h2 id="timeline-title">Timeline</h2>
        </div>
        <span className="count-badge">
          {events.length}
          <span className="sr-only"> events</span>
        </span>
      </div>
      <ol className="timeline">
        {events.map((event) => (
          <li key={event.id}>
            <span className="timeline__marker" aria-hidden="true" />
            <div className="timeline__content">
              <div className="timeline__topline">
                <h3>{event.title}</h3>
                <time dateTime={event.occurredAtUtc}>
                  {formatUtcDateTime(event.occurredAtUtc)}
                </time>
              </div>
              <p>{event.detail}</p>
              <div className="timeline__tags">
                {event.direction ? (
                  <StatusPill value={event.direction} tone="info" />
                ) : null}
                <StatusPill value={event.state} />
              </div>
            </div>
          </li>
        ))}
      </ol>
    </section>
  );
}
