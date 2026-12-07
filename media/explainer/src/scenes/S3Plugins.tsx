import React from "react";
import { useCurrentFrame } from "remotion";
import { appearStyle, progress, SceneFrame, Tag, useAppear } from "../primitives";
import { colors, fonts, radius, type } from "../theme";

// Pipeline grid. Stages and modes match each plug-in's RequirePipeline(...) call.
const LEFT = 276;
const GAP = 16;
const COLUMNS = [
  { stage: "10", name: "PreValidation", w: 410 },
  { stage: "20", name: "PreOperation", w: 360 },
  { stage: "30", name: "Main op.", w: 170 },
  { stage: "40", name: "PostOperation", w: 560 },
];
const colX = (i: number) => LEFT + COLUMNS.slice(0, i).reduce((s, c) => s + c.w + GAP, 0);
const ROWS = [
  { message: "Create", y: 360, h: 236 },
  { message: "Update", y: 620, h: 236 },
];

type Step = { col: number; row: number; slot?: 0 | 1; name: string; effect: string; mode: "sync" | "async"; at: number };

const STEPS: Step[] = [
  { row: 0, col: 1, name: "EnrichComplaintCreate", effect: "normalise · risk · response due", mode: "sync", at: 52 },
  { row: 0, col: 3, slot: 0, name: "InitializeInvestigation", effect: "investigation + 3 mandatory tasks", mode: "sync", at: 84 },
  { row: 0, col: 3, slot: 1, name: "PublishComplaintIntegrationRequest", effect: "integration request row (Pending)", mode: "async", at: 100 },
  { row: 1, col: 0, name: "ValidateComplaintTransition", effect: "lifecycle rules · closure blockers", mode: "sync", at: 150 },
  { row: 1, col: 1, name: "EnrichComplaintUpdate", effect: "recalculate risk if severity changes", mode: "sync", at: 168 },
  { row: 1, col: 3, slot: 1, name: "PublishComplaintIntegrationRequest", effect: "new request only if item/batch changed", mode: "async", at: 196 },
];

const PluginChip: React.FC<{ step: Step }> = ({ step }) => {
  const frame = useCurrentFrame();
  const p = useAppear(step.at);
  const flash = 1 - progress(frame, step.at + 10, 30);
  const row = ROWS[step.row];
  const h = step.slot === undefined ? row.h - 32 : (row.h - 48) / 2;
  const y = row.y + 16 + (step.slot ?? 0) * (h + 16);
  return (
    <div
      style={{
        position: "absolute",
        left: colX(step.col) + 12,
        top: y,
        width: COLUMNS[step.col].w - 24,
        height: h,
        boxSizing: "border-box",
        padding: "14px 14px",
        borderRadius: 10,
        border: `3px solid ${colors.accent}`,
        background: flash > 0 ? `rgba(31, 95, 209, ${0.08 + 0.12 * flash})` : colors.accentSoft,
        display: "flex",
        flexDirection: "column",
        justifyContent: "center",
        gap: 6,
        ...appearStyle(p, 10),
      }}
    >
      <div style={{ fontFamily: fonts.mono, fontSize: 21, fontWeight: 600, color: colors.ink }}>{step.name}</div>
      <div style={{ display: "flex", alignItems: "center", gap: 10, fontSize: 21, color: colors.muted }}>
        <span
          style={{
            fontFamily: fonts.mono,
            fontSize: 18,
            fontWeight: 600,
            padding: "1px 8px",
            borderRadius: 6,
            color: step.mode === "async" ? colors.design : colors.accent,
            border: `2px solid ${step.mode === "async" ? colors.design : colors.accent}`,
          }}
        >
          {step.mode}
        </span>
        {step.effect}
      </div>
    </div>
  );
};

export const S3Plugins: React.FC = () => {
  const head = useAppear(10);
  const grid = useAppear(18);
  return (
    <SceneFrame
      step="02"
      headline="Plug-ins run in the Dataverse event pipeline"
      sub="Each plug-in checks its message, table, stage and mode in code; synchronous steps call Dataverse only."
    >
      {COLUMNS.map((c, i) => (
        <div
          key={c.stage}
          style={{
            position: "absolute",
            left: colX(i),
            top: 270,
            width: c.w,
            textAlign: "center",
            ...appearStyle(head, 8),
          }}
        >
          <div style={{ fontFamily: fonts.mono, fontSize: type.small, color: colors.muted }}>stage {c.stage}</div>
          <div style={{ fontSize: type.body, fontWeight: 600, color: colors.ink, marginTop: 2 }}>{c.name}</div>
        </div>
      ))}

      {ROWS.map((r) => (
        <React.Fragment key={r.message}>
          <div
            style={{
              position: "absolute",
              left: 96,
              top: r.y,
              height: r.h,
              width: 160,
              display: "flex",
              alignItems: "center",
              fontFamily: fonts.mono,
              fontSize: type.body,
              fontWeight: 600,
              color: colors.ink,
              ...appearStyle(grid, 8),
            }}
          >
            {r.message}
          </div>
          {COLUMNS.map((c, i) => (
            <div
              key={c.stage}
              style={{
                position: "absolute",
                left: colX(i),
                top: r.y,
                width: c.w,
                height: r.h,
                boxSizing: "border-box",
                borderRadius: radius,
                border: `2px ${i === 2 ? "solid" : "dashed"} ${colors.line}`,
                background: i === 2 ? colors.grid : "transparent",
                display: "flex",
                alignItems: "center",
                justifyContent: "center",
                textAlign: "center",
                fontSize: type.small,
                color: colors.muted,
                padding: 12,
                ...appearStyle(grid, 8),
              }}
            >
              {i === 2 ? "row written" : STEPS.some((s) => s.col === i && ROWS[s.row] === r) ? "" : "no step"}
            </div>
          ))}
        </React.Fragment>
      ))}

      {STEPS.map((s) => (
        <PluginChip key={`${s.row}-${s.col}-${s.slot ?? "x"}`} step={s} />
      ))}

      <div style={{ position: "absolute", left: LEFT, top: 890, display: "flex", gap: 16 }}>
        <Tag tone="neutral" delay={225}>
          Example: severity Major + customer impact → risk High → response due in 24 h
        </Tag>
      </div>
    </SceneFrame>
  );
};
