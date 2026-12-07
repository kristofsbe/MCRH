import React from "react";
import { appearStyle, SceneFrame, useAppear } from "../primitives";
import { colors, type } from "../theme";

export const S10End: React.FC = () => {
  const a = useAppear(4);
  const b = useAppear(14);
  return (
    <SceneFrame>
      <div style={{ position: "absolute", left: 0, right: 0, top: 360, textAlign: "center" }}>
        <div style={{ fontSize: 150, fontWeight: 700, letterSpacing: -4, color: colors.ink, lineHeight: 1, ...appearStyle(a, 16) }}>
          MCRH
        </div>
        <div style={{ marginTop: 40, fontSize: type.headline - 8, fontWeight: 500, color: colors.muted, ...appearStyle(b, 12) }}>
          Dataverse · Plug-ins · PCF · Azure Functions · F&amp;O integration design
        </div>
        <div
          style={{
            margin: "56px auto 0",
            height: 6,
            width: 220,
            borderRadius: 3,
            background: colors.accent,
            transform: `scaleX(${b})`,
          }}
        />
      </div>
    </SceneFrame>
  );
};
