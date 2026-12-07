import React from "react";
import { colors, fonts, type } from "../theme";
import { appearStyle, useAppear } from "./motion";

/** Scene headline (one line) plus an optional one-line sub-caption. */
export const Caption: React.FC<{ headline: string; sub?: string; step?: string }> = ({
  headline,
  sub,
  step,
}) => {
  const p = useAppear(2);
  const q = useAppear(8);
  return (
    <div style={{ position: "absolute", left: 96, top: 64, right: 96, fontFamily: fonts.sans }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 24, ...appearStyle(p, 10) }}>
        {step ? (
          <span
            style={{
              fontFamily: fonts.mono,
              fontSize: type.sub,
              fontWeight: 600,
              color: colors.accent,
            }}
          >
            {step}
          </span>
        ) : null}
        <span style={{ fontSize: type.headline, fontWeight: 700, color: colors.ink, letterSpacing: -0.5 }}>
          {headline}
        </span>
      </div>
      {sub ? (
        <div
          style={{
            marginTop: 12,
            fontSize: type.sub,
            color: colors.muted,
            ...appearStyle(q, 10),
          }}
        >
          {sub}
        </div>
      ) : null}
    </div>
  );
};
