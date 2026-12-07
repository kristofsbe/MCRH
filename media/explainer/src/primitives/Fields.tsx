import React from "react";
import { useCurrentFrame } from "remotion";
import { colors, fonts, toneColors, type, type Tone } from "../theme";
import { progress } from "./motion";

export type Field = {
  label: string;
  value: string;
  /** Frame (scene-relative) at which the row fades in. */
  at?: number;
  /** Frame at which the row flashes to highlight a change. */
  highlightAt?: number;
  tone?: Tone;
};

/** Label/value rows for a diagrammatic record (not a product screen). */
export const Fields: React.FC<{ rows: Field[]; labelWidth?: number; size?: number }> = ({
  rows,
  labelWidth = 200,
  size = type.mono,
}) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 8 }}>
      {rows.map((row) => {
        const p = row.at === undefined ? 1 : progress(frame, row.at, 10);
        const h = row.highlightAt === undefined ? 0 : progress(frame, row.highlightAt, 8);
        const tone = row.tone ?? "accent";
        const tint = toneColors[tone];
        return (
          <div
            key={row.label}
            style={{
              display: "flex",
              alignItems: "baseline",
              gap: 12,
              opacity: p,
              padding: "3px 8px",
              marginLeft: -8,
              borderRadius: 6,
              background: h > 0 ? tint.fill : "transparent",
            }}
          >
            <span
              style={{
                width: labelWidth,
                flexShrink: 0,
                fontFamily: fonts.sans,
                fontSize: size - 2,
                color: colors.muted,
              }}
            >
              {row.label}
            </span>
            <span
              style={{
                fontFamily: fonts.mono,
                fontSize: size,
                color: h > 0 && row.tone ? tint.text : colors.ink,
                fontWeight: h > 0 ? 600 : 400,
                whiteSpace: "nowrap",
              }}
            >
              {row.value}
            </span>
          </div>
        );
      })}
    </div>
  );
};
