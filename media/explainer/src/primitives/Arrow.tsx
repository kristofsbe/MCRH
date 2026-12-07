import React from "react";
import { useCurrentFrame } from "remotion";
import { colors, fonts, toneColors, type, type Tone } from "../theme";
import { progress } from "./motion";

export type Point = readonly [number, number];

const segmentLengths = (points: readonly Point[]): number[] =>
  points.slice(1).map((p, i) => Math.hypot(p[0] - points[i][0], p[1] - points[i][1]));

/** Point at fraction `t` (0..1) of the total length of a polyline. */
export const pointAlong = (points: readonly Point[], t: number): Point => {
  const lengths = segmentLengths(points);
  const total = lengths.reduce((a, b) => a + b, 0);
  let remaining = Math.max(0, Math.min(1, t)) * total;
  for (let i = 0; i < lengths.length; i++) {
    if (remaining <= lengths[i] || i === lengths.length - 1) {
      const f = lengths[i] === 0 ? 0 : Math.min(1, remaining / lengths[i]);
      const a = points[i];
      const b = points[i + 1];
      return [a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f];
    }
    remaining -= lengths[i];
  }
  return points[points.length - 1];
};

/** The visible part of a polyline after drawing fraction `t`. */
const partial = (points: readonly Point[], t: number): Point[] => {
  const lengths = segmentLengths(points);
  const total = lengths.reduce((a, b) => a + b, 0);
  let remaining = t * total;
  const out: Point[] = [points[0]];
  for (let i = 0; i < lengths.length; i++) {
    if (remaining >= lengths[i]) {
      out.push(points[i + 1]);
      remaining -= lengths[i];
    } else {
      const f = lengths[i] === 0 ? 0 : remaining / lengths[i];
      const a = points[i];
      const b = points[i + 1];
      out.push([a[0] + (b[0] - a[0]) * f, a[1] + (b[1] - a[1]) * f]);
      break;
    }
  }
  return out;
};

export type ArrowProps = {
  points: readonly Point[];
  delay?: number;
  duration?: number;
  tone?: Tone;
  dashed?: boolean;
  label?: string;
  /** Label anchor, relative to the midpoint of the arrow. */
  labelOffset?: Point;
  labelMono?: boolean;
  /** Fade the whole arrow out from this frame (relative to the scene). */
  fadeOutAt?: number;
};

export const Arrow: React.FC<ArrowProps> = ({
  points,
  delay = 0,
  duration = 18,
  tone = "neutral",
  dashed = false,
  label,
  labelOffset = [0, -28],
  labelMono = true,
  fadeOutAt,
}) => {
  const frame = useCurrentFrame();
  const p = progress(frame, delay, duration);
  const fade = fadeOutAt === undefined ? 1 : 1 - progress(frame, fadeOutAt, 10);
  if (p <= 0 || fade <= 0) return null;

  const stroke = tone === "neutral" ? colors.ink : toneColors[tone].stroke;
  const drawn = partial(points, p);
  const end = drawn[drawn.length - 1];
  const prev = drawn.length > 1 ? drawn[drawn.length - 2] : points[0];
  const angle = Math.atan2(end[1] - prev[1], end[0] - prev[0]);
  const head = 16;
  const headPoints = [
    end,
    [end[0] - head * Math.cos(angle - 0.45), end[1] - head * Math.sin(angle - 0.45)],
    [end[0] - head * Math.cos(angle + 0.45), end[1] - head * Math.sin(angle + 0.45)],
  ]
    .map((q) => q.join(","))
    .join(" ");
  const mid = pointAlong(points, 0.5);
  const labelOpacity = progress(frame, delay + duration * 0.6, 10);

  return (
    <>
      <svg
        width="1920"
        height="1080"
        style={{ position: "absolute", left: 0, top: 0, opacity: fade, overflow: "visible" }}
      >
        <polyline
          points={drawn.map((q) => q.join(",")).join(" ")}
          fill="none"
          stroke={stroke}
          strokeWidth={3}
          strokeDasharray={dashed ? "10 9" : undefined}
          strokeLinejoin="round"
        />
        {p > 0.98 ? <polygon points={headPoints} fill={stroke} /> : null}
      </svg>
      {label ? (
        <div
          style={{
            position: "absolute",
            left: mid[0] + labelOffset[0],
            top: mid[1] + labelOffset[1],
            transform: "translate(-50%, -50%)",
            whiteSpace: "nowrap",
            padding: "4px 10px",
            borderRadius: 8,
            background: colors.background,
            fontFamily: labelMono ? fonts.mono : fonts.sans,
            fontSize: type.small,
            color: tone === "neutral" ? colors.muted : toneColors[tone].text,
            opacity: labelOpacity * fade,
          }}
        >
          {label}
        </div>
      ) : null}
    </>
  );
};
