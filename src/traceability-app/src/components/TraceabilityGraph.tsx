import { useId } from "react";
import { formatUtcDateTime } from "../display";
import type { ComplaintDetail, WorkbenchNode } from "../types";
import {
  edgeEndpoints,
  graphHeight,
  nodeHalfHeight,
  nodeHalfWidth,
  positions,
} from "./graphLayout";

interface TraceabilityGraphProps {
  graph: ComplaintDetail["graph"];
}

const nodeColors: Record<WorkbenchNode["type"], string> = {
  Complaint: "#d64545",
  Investigation: "#7c3aed",
  Serial: "#0f766e",
  Batch: "#0369a1",
  Item: "#1d4ed8",
  ProductionOrder: "#a16207",
  SalesOrder: "#b45309",
  CustomerAccount: "#475569",
};

export function TraceabilityGraph({ graph }: TraceabilityGraphProps) {
  const titleId = useId();
  const descriptionId = useId();
  const nodePositions = positions(graph.nodes);

  return (
    <section className="visual-card graph-panel" aria-labelledby="graph-title">
      <div className="section-heading section-heading--compact">
        <div>
          <p className="eyebrow">Cross-system context</p>
          <h2 id="graph-title">Traceability graph</h2>
        </div>
        <span className="freshness">
          Snapshot {formatUtcDateTime(graph.retrievedAtUtc)}
        </span>
      </div>
      <div className="graph-scroll">
        <svg
          className="trace-graph"
          viewBox={`0 0 770 ${graphHeight(graph.nodes.length)}`}
          role="img"
          aria-labelledby={`${titleId} ${descriptionId}`}
        >
          <title id={titleId}>Traceability relationship graph</title>
          <desc id={descriptionId}>
            {graph.nodes.length} records connected by {graph.edges.length}{" "}
            relationships. A text equivalent follows the graph.
          </desc>
          <defs>
            <marker
              id="arrowhead"
              markerWidth="7"
              markerHeight="7"
              refX="6"
              refY="3.5"
              orient="auto"
            >
              <polygon points="0 0, 7 3.5, 0 7" fill="#829ab1" />
            </marker>
          </defs>
          {graph.edges.map((edge) => {
            const start = nodePositions.get(edge.source);
            const end = nodePositions.get(edge.target);
            if (!start || !end) return null;
            const { from, to } = edgeEndpoints(start, end);
            return (
              <g key={`${edge.source}:${edge.target}:${edge.relationship}`}>
                <line
                  x1={from.x}
                  y1={from.y}
                  x2={to.x}
                  y2={to.y}
                  className="graph-edge"
                  markerEnd="url(#arrowhead)"
                />
              </g>
            );
          })}
          {graph.nodes.map((node) => {
            const position = nodePositions.get(node.id)!;
            return (
              <g
                key={node.id}
                transform={`translate(${position.x} ${position.y})`}
              >
                <rect
                  x={-nodeHalfWidth}
                  y={-nodeHalfHeight}
                  width={2 * nodeHalfWidth}
                  height={2 * nodeHalfHeight}
                  rx="14"
                  fill="white"
                  stroke={nodeColors[node.type]}
                  strokeWidth="2"
                />
                <circle cx="-59" cy="-14" r="5" fill={nodeColors[node.type]} />
                <text x="-48" y="-10" className="graph-node-type">
                  {node.type}
                </text>
                <text
                  x="0"
                  y="13"
                  textAnchor="middle"
                  className="graph-node-label"
                >
                  {truncate(node.label, 21)}
                </text>
              </g>
            );
          })}
        </svg>
      </div>
      <details className="graph-equivalent">
        <summary>Text relationship view</summary>
        <ul>
          {graph.edges.map((edge) => {
            const source = graph.nodes.find((node) => node.id === edge.source);
            const target = graph.nodes.find((node) => node.id === edge.target);
            return (
              <li
                key={`${edge.source}:${edge.target}:${edge.relationship}:text`}
              >
                <strong>{source?.label}</strong> {edge.relationship}{" "}
                <strong>{target?.label}</strong>
              </li>
            );
          })}
        </ul>
      </details>
    </section>
  );
}

function truncate(value: string, maxLength: number): string {
  return value.length > maxLength ? `${value.slice(0, maxLength - 1)}…` : value;
}
