import React from "react";
import { AbsoluteFill } from "remotion";
import { colors, fonts, type } from "../theme";
import { Caption } from "./Caption";

/** Common scene chrome: background, caption and the honesty footer. */
export const SceneFrame: React.FC<{
  headline?: string;
  sub?: string;
  step?: string;
  children: React.ReactNode;
}> = ({ headline, sub, step, children }) => (
  <AbsoluteFill style={{ background: colors.background, fontFamily: fonts.sans }}>
    {headline ? <Caption headline={headline} sub={sub} step={step} /> : null}
    {children}
    <div
      style={{
        position: "absolute",
        left: 96,
        right: 96,
        bottom: 36,
        display: "flex",
        justifyContent: "space-between",
        fontSize: type.small - 2,
        color: colors.faint,
      }}
    >
      <span>Architecture animation · synthetic example data · not a screen recording</span>
      <span style={{ fontWeight: 600, letterSpacing: 1 }}>MCRH</span>
    </div>
  </AbsoluteFill>
);
