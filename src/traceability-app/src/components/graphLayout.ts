import type { WorkbenchNode } from "../types";

/** Fixed grid layout for the traceability graph: four nodes per row. */
export interface Position {
  x: number;
  y: number;
}

const columns = 4;
const columnWidth = 190;
const rowHeight = 145;
const margin = 80;
/** Half the size of a node rectangle. */
export const nodeHalfWidth = 76;
export const nodeHalfHeight = 32;
/** Room between an edge end and the rectangle, so the arrowhead stays visible. */
const edgeGap = 3;

export function positions(nodes: WorkbenchNode[]): Map<string, Position> {
  return new Map(
    nodes.map((node, index) => [
      node.id,
      {
        x: 100 + (index % columns) * columnWidth,
        y: margin + Math.floor(index / columns) * rowHeight,
      },
    ]),
  );
}

/** Where the line from `from` to the centre of the `to` node meets its border. */
function borderPoint(from: Position, to: Position): Position {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const scale = Math.min(
    dx === 0 ? Infinity : (nodeHalfWidth + edgeGap) / Math.abs(dx),
    dy === 0 ? Infinity : (nodeHalfHeight + edgeGap) / Math.abs(dy),
  );
  return { x: to.x - dx * scale, y: to.y - dy * scale };
}

export function edgeEndpoints(
  start: Position,
  end: Position,
): { from: Position; to: Position } {
  return { from: borderPoint(end, start), to: borderPoint(start, end) };
}

export function graphHeight(nodeCount: number): number {
  const rows = Math.max(1, Math.ceil(nodeCount / columns));
  return 2 * margin + (rows - 1) * rowHeight;
}
