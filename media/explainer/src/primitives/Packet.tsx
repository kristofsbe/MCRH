import React from "react";
import { useCurrentFrame } from "remotion";
import { colors, fonts, toneColors, type, type Tone } from "../theme";
import { pointAlong, type Point } from "./Arrow";
import { progress } from "./motion";

/** A small labelled token that travels along a path between two frames. */
export const Packet: React.FC<{
  points: readonly Point[];
  start: number;
  duration?: number;
  label?: string;
  tone?: Tone;
}> = ({ points, start, duration = 24, label, tone = "accent" }) => {
  const frame = useCurrentFrame();
  if (frame < start || frame > start + duration + 6) return null;
  const t = progress(frame, start, duration);
  const [x, y] = pointAlong(points, t);
  const fadeOut = 1 - progress(frame, start + duration, 6);
  const c = toneColors[tone];
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        transform: "translate(-50%, -50%)",
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: label ? "6px 12px" : 0,
        width: label ? undefined : 22,
        height: label ? undefined : 22,
        borderRadius: 999,
        background: c.stroke,
        color: colors.surface,
        fontFamily: fonts.mono,
        fontSize: type.small,
        fontWeight: 600,
        whiteSpace: "nowrap",
        opacity: fadeOut,
        boxShadow: "0 0 0 6px rgba(255,255,255,0.8)",
      }}
    >
      {label}
    </div>
  );
};
