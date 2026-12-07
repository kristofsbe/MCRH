import React from "react";
import { appearStyle, SceneFrame, Tag, useAppear } from "../primitives";
import { colors, type } from "../theme";

export const S1Title: React.FC = () => {
  const a = useAppear(4);
  const b = useAppear(14);
  const c = useAppear(26);
  return (
    <SceneFrame>
      <div style={{ position: "absolute", left: 160, top: 250, right: 160 }}>
        <div style={appearStyle(c, 8)}>
          <Tag tone="accent" size={type.body}>
            Architecture animation — not a screen recording
          </Tag>
        </div>
        <div
          style={{
            marginTop: 48,
            fontSize: 150,
            fontWeight: 700,
            letterSpacing: -4,
            color: colors.ink,
            lineHeight: 1,
            ...appearStyle(a, 20),
          }}
        >
          MCRH
        </div>
        <div
          style={{
            marginTop: 36,
            fontSize: type.headline,
            fontWeight: 600,
            color: colors.ink,
            lineHeight: 1.25,
            maxWidth: 1500,
            ...appearStyle(b, 14),
          }}
        >
          Manufacturing complaint resolution on Dataverse, integrated with F&amp;O
        </div>
        <div style={{ marginTop: 24, fontSize: type.sub, color: colors.muted, ...appearStyle(b, 14) }}>
          Manufacturing Complaint Resolution Hub — one complaint, from intake to closure
        </div>
        <div
          style={{
            marginTop: 72,
            height: 6,
            width: 220,
            borderRadius: 3,
            background: colors.accent,
            transform: `scaleX(${c})`,
            transformOrigin: "left",
          }}
        />
      </div>
    </SceneFrame>
  );
};
