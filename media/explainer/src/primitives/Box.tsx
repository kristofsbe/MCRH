import React from "react";
import { colors, fonts, radius, toneColors, type, type Tone } from "../theme";
import { appearStyle, useAppear } from "./motion";

export type BoxProps = {
  x: number;
  y: number;
  w: number;
  h?: number;
  /** Small uppercase label above the title, e.g. the platform ("Azure Functions"). */
  kicker?: string;
  title?: string;
  /** Monospace line under the title, e.g. a function or table name. */
  code?: string;
  tone?: Tone;
  /** Tints the fill with the tone colour instead of only the border. */
  filled?: boolean;
  dashed?: boolean;
  delay?: number;
  children?: React.ReactNode;
  style?: React.CSSProperties;
};

export const Box: React.FC<BoxProps> = ({
  x,
  y,
  w,
  h,
  kicker,
  title,
  code,
  tone = "neutral",
  filled = false,
  dashed = false,
  delay = 0,
  children,
  style,
}) => {
  const p = useAppear(delay);
  const t = toneColors[tone];
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: w,
        height: h,
        boxSizing: "border-box",
        padding: "20px 24px",
        borderRadius: radius,
        border: `${tone === "neutral" ? 2 : 3}px ${dashed ? "dashed" : "solid"} ${t.stroke}`,
        background: filled ? t.fill : colors.surface,
        boxShadow: "0 2px 0 rgba(22, 32, 44, 0.04)",
        fontFamily: fonts.sans,
        color: colors.ink,
        ...appearStyle(p),
        ...style,
      }}
    >
      {kicker ? (
        <div
          style={{
            fontSize: type.small,
            fontWeight: 600,
            letterSpacing: 1.2,
            textTransform: "uppercase",
            color: tone === "neutral" ? colors.muted : t.text,
            marginBottom: 6,
          }}
        >
          {kicker}
        </div>
      ) : null}
      {title ? (
        <div style={{ fontSize: type.boxTitle, fontWeight: 600, lineHeight: 1.2 }}>{title}</div>
      ) : null}
      {code ? (
        <div
          style={{
            fontFamily: fonts.mono,
            fontSize: type.mono,
            color: colors.muted,
            marginTop: 6,
            overflowWrap: "anywhere",
          }}
        >
          {code}
        </div>
      ) : null}
      {children}
    </div>
  );
};
