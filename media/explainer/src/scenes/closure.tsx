import React from "react";
import { useCurrentFrame } from "remotion";
import { appearStyle, progress, useAppear } from "../primitives";
import { colors, fonts, radius, toneColors, type, type Tone } from "../theme";

/** Codes from Mcrh.Domain/ClosureEvaluator.cs (ClosureCodes). */
export const BLOCKERS = [
  { code: "INVESTIGATION_INCOMPLETE", fix: "Investigation completed" },
  { code: "MANDATORY_TASK_OPEN", fix: "Mandatory tasks completed" },
  { code: "ROOT_CAUSE_MISSING", fix: "Root cause recorded" },
  { code: "RESOLUTION_NOT_APPROVED", fix: "Customer resolution approved" },
] as const;

export const WARNING = { code: "ERP_SNAPSHOT_STALE", note: "snapshot older than 24 h" } as const;

export const ConditionRow: React.FC<{
  code: string;
  tone: Tone;
  at: number;
  /** Frame at which the condition is resolved (struck through, green). */
  resolvedAt?: number;
  note?: string;
}> = ({ code, tone, at, resolvedAt, note }) => {
  const frame = useCurrentFrame();
  const p = useAppear(at);
  const r = resolvedAt === undefined ? 0 : progress(frame, resolvedAt, 10);
  const c = toneColors[r > 0.5 ? "success" : tone];
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 14,
        padding: "10px 14px",
        borderRadius: 10,
        background: c.fill,
        border: `2px solid ${c.stroke}`,
        ...appearStyle(p, 8),
      }}
    >
      <span
        style={{
          width: 30,
          height: 30,
          borderRadius: 15,
          flexShrink: 0,
          background: c.stroke,
          color: colors.surface,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          fontSize: 20,
          fontWeight: 700,
          fontFamily: fonts.sans,
        }}
      >
        {r > 0.5 ? "✓" : tone === "warning" ? "!" : "×"}
      </span>
      <span style={{ display: "flex", flexDirection: "column" }}>
        <span
          style={{
            fontFamily: fonts.mono,
            fontSize: 22,
            fontWeight: 600,
            color: r > 0.5 ? colors.muted : colors.ink,
            textDecoration: r > 0.5 ? "line-through" : "none",
          }}
        >
          {code}
        </span>
        {note ? <span style={{ fontSize: 19, color: colors.muted }}>{note}</span> : null}
      </span>
    </div>
  );
};

/** Full-width status strip at the bottom of the closure scenes. */
export const Verdict: React.FC<{ tone: Tone; at: number; children: React.ReactNode }> = ({ tone, at, children }) => {
  const p = useAppear(at);
  const c = toneColors[tone];
  return (
    <div
      style={{
        position: "absolute",
        left: 96,
        right: 96,
        top: 780,
        padding: "18px 28px",
        borderRadius: radius,
        background: c.fill,
        border: `3px solid ${c.stroke}`,
        color: c.text,
        fontSize: type.body,
        fontWeight: 600,
        display: "flex",
        alignItems: "center",
        gap: 20,
        ...appearStyle(p, 10),
      }}
    >
      {children}
    </div>
  );
};

/** Lifecycle pill showing ClosureReview → target. */
export const Lifecycle: React.FC<{ target: string; tone: Tone; at: number }> = ({ target, tone, at }) => {
  const frame = useCurrentFrame();
  const p = progress(frame, at, 10);
  const c = toneColors[tone];
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, marginTop: 18, fontFamily: fonts.mono, fontSize: 22 }}>
      <span style={{ padding: "6px 12px", borderRadius: 8, border: `2px solid ${colors.line}` }}>ClosureReview</span>
      <span style={{ color: colors.muted }}>→</span>
      <span
        style={{
          padding: "6px 12px",
          borderRadius: 8,
          border: `2px solid ${p > 0.5 ? c.stroke : colors.line}`,
          background: p > 0.5 ? c.fill : "transparent",
          color: p > 0.5 ? c.text : colors.ink,
          fontWeight: 600,
          textDecoration: p > 0.5 && tone === "danger" ? "line-through" : "none",
        }}
      >
        {target}
      </span>
    </div>
  );
};
