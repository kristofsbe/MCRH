import React from "react";
import { fonts, toneColors, type, type Tone } from "../theme";
import { appearStyle, useAppear } from "./motion";

export const Tag: React.FC<{
  children: React.ReactNode;
  tone?: Tone;
  mono?: boolean;
  delay?: number;
  size?: number;
  style?: React.CSSProperties;
}> = ({ children, tone = "accent", mono = false, delay = 0, size = type.small, style }) => {
  const p = useAppear(delay);
  const c = toneColors[tone];
  return (
    <span
      style={{
        display: "inline-flex",
        alignItems: "center",
        gap: 8,
        padding: "5px 12px",
        borderRadius: 999,
        border: `2px solid ${c.stroke}`,
        background: c.fill,
        color: tone === "neutral" ? "#16202C" : c.text,
        fontFamily: mono ? fonts.mono : fonts.sans,
        fontSize: size,
        fontWeight: 600,
        whiteSpace: "nowrap",
        ...appearStyle(p, 8),
        ...style,
      }}
    >
      {children}
    </span>
  );
};
