import React from "react";
import { example } from "../example";
import { Arrow, Box, Fields, Packet, SceneFrame } from "../primitives";
import { colors, fonts, type } from "../theme";
import { BLOCKERS, ConditionRow, Lifecycle, Verdict, WARNING } from "./closure";

export const S7ClosureBlocked: React.FC = () => (
  <SceneFrame
    step="06"
    headline="A close attempt is evaluated — and blocked"
    sub="The Custom API returns blocking conditions and warnings; the same rules guard the Closed transition."
  >
    <Box x={96} y={290} w={520} kicker="Dataverse" title="Quality Complaint" code={example.reference} tone="accent" filled delay={4}>
      <Fields labelWidth={110} size={22} rows={[{ label: "Risk", value: "High" }]} />
      <Lifecycle target="Closed" tone="danger" at={150} />
    </Box>

    <Box x={720} y={290} w={500} kicker="Custom API" title="Closure evaluation" code="mcrh_EvaluateComplaintClosure" tone="accent" delay={16}>
      <div style={{ marginTop: 16, fontSize: type.small, color: colors.muted, lineHeight: 1.45 }}>
        plug-in: <span style={{ fontFamily: fonts.mono }}>EvaluateComplaintClosure</span>
        <br />
        rules: <span style={{ fontFamily: fonts.mono }}>ClosureEvaluator</span>
      </div>
    </Box>

    <Arrow points={[[616, 400], [720, 400]]} delay={30} />
    <Packet points={[[616, 400], [720, 400]]} start={36} duration={14} />
    <Arrow points={[[1220, 400], [1324, 400]]} delay={60} tone="danger" />

    <div style={{ position: "absolute", left: 1324, top: 270, width: 500, display: "flex", flexDirection: "column", gap: 12 }}>
      <div style={{ fontSize: type.small, fontWeight: 600, color: colors.danger, letterSpacing: 1, textTransform: "uppercase" }}>
        Blocking conditions
      </div>
      {BLOCKERS.map((b, i) => (
        <ConditionRow key={b.code} code={b.code} tone="danger" at={70 + i * 10} />
      ))}
      <div style={{ fontSize: type.small, fontWeight: 600, color: colors.warning, letterSpacing: 1, textTransform: "uppercase", marginTop: 10 }}>
        Warning (does not block)
      </div>
      <ConditionRow code={WARNING.code} note={WARNING.note} tone="warning" at={116} />
    </div>

    <Verdict tone="danger" at={150}>
      <span style={{ fontFamily: fonts.mono }}>ReadyForClosure: false</span>
      <span style={{ fontWeight: 400 }}>— ValidateComplaintTransition rejects ClosureReview → Closed</span>
    </Verdict>
  </SceneFrame>
);
