import React from "react";
import { useCurrentFrame } from "remotion";
import { example } from "../example";
import { appearStyle, Arrow, Box, Packet, progress, SceneFrame } from "../primitives";
import { colors, fonts, type } from "../theme";
import { BLOCKERS, ConditionRow, Lifecycle, Verdict, WARNING } from "./closure";

const FIX_AT = (i: number) => 24 + i * 28;
const REEVALUATE = 150;

const FixRow: React.FC<{ text: string; at: number }> = ({ text, at }) => {
  const frame = useCurrentFrame();
  const p = progress(frame, at, 10);
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, fontSize: type.small, color: colors.ink, ...appearStyle(p, 6) }}>
      <span style={{ color: colors.success, fontWeight: 700 }}>✓</span>
      {text}
    </div>
  );
};

export const S8ClosureAllowed: React.FC = () => (
  <SceneFrame
    step="07"
    headline="Blockers are resolved, then the complaint closes"
    sub="Each completed piece of work clears one condition; warnings stay visible but do not block."
  >
    <Box x={96} y={290} w={520} kicker="Dataverse" title="Quality Complaint" code={example.reference} tone="accent" filled delay={-30}>
      <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 10 }}>
        {BLOCKERS.map((b, i) => (
          <FixRow key={b.code} text={b.fix} at={FIX_AT(i)} />
        ))}
      </div>
      <Lifecycle target="Closed" tone="success" at={REEVALUATE + 40} />
    </Box>

    <Box x={720} y={290} w={500} kicker="Custom API" title="Closure evaluation" code="mcrh_EvaluateComplaintClosure" tone="accent" delay={-30}>
      <div style={{ marginTop: 16, fontSize: type.small, color: colors.muted, lineHeight: 1.45 }}>
        re-evaluated after each change
      </div>
    </Box>

    <Arrow points={[[616, 400], [720, 400]]} delay={0} duration={1} />
    <Packet points={[[616, 400], [720, 400]]} start={REEVALUATE} duration={14} />
    <Arrow points={[[1220, 400], [1324, 400]]} delay={0} duration={1} tone="success" />

    <div style={{ position: "absolute", left: 1324, top: 270, width: 500, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: type.small, fontWeight: 600, color: colors.danger, letterSpacing: 1, textTransform: "uppercase" }}>
        Blocking conditions
      </div>
      {BLOCKERS.map((b, i) => (
        <ConditionRow key={b.code} code={b.code} tone="danger" at={-30} resolvedAt={FIX_AT(i) + 8} />
      ))}
      <div style={{ fontSize: type.small, fontWeight: 600, color: colors.warning, letterSpacing: 1, textTransform: "uppercase", marginTop: 10 }}>
        Warning (does not block)
      </div>
      <ConditionRow code={WARNING.code} note={WARNING.note} tone="warning" at={-30} />
    </div>

    <Verdict tone="success" at={REEVALUATE + 24}>
      <span style={{ fontFamily: fonts.mono }}>ReadyForClosure: true</span>
      <span style={{ fontWeight: 400 }}>— readiness Warning, transition to Closed allowed</span>
    </Verdict>
  </SceneFrame>
);
