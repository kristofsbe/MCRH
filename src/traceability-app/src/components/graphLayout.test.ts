import { describe, expect, it } from "vitest";
import {
  edgeEndpoints,
  graphHeight,
  nodeHalfHeight,
  nodeHalfWidth,
} from "./graphLayout";

function outsideNode(
  point: { x: number; y: number },
  centre: { x: number; y: number },
) {
  return (
    Math.abs(point.x - centre.x) >= nodeHalfWidth ||
    Math.abs(point.y - centre.y) >= nodeHalfHeight
  );
}

describe("graph layout", () => {
  it.each([
    ["horizontal", { x: 100, y: 80 }, { x: 290, y: 80 }],
    ["vertical", { x: 100, y: 80 }, { x: 100, y: 225 }],
    ["diagonal", { x: 670, y: 80 }, { x: 100, y: 225 }],
  ])("ends a %s edge outside both node rectangles", (_name, start, end) => {
    const { from, to } = edgeEndpoints(start, end);

    expect(outsideNode(from, start)).toBe(true);
    expect(outsideNode(to, end)).toBe(true);
    // The arrowhead end is close to the target border, not at its centre.
    expect(Math.hypot(to.x - end.x, to.y - end.y)).toBeLessThan(
      Math.hypot(nodeHalfWidth, nodeHalfHeight) + 5,
    );
  });

  it("grows the drawing height with the number of rows", () => {
    expect(graphHeight(4)).toBeLessThan(graphHeight(5));
    expect(graphHeight(8)).toBeLessThan(graphHeight(9));
    expect(graphHeight(9)).toBeGreaterThanOrEqual(
      80 + 2 * 145 + nodeHalfHeight,
    );
  });
});
