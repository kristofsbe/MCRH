import React from "react";
import { interpolate, useCurrentFrame } from "remotion";
import { example } from "../example";
import { appearStyle, Arrow, Box, progress, SceneFrame, Tag, useAppear } from "../primitives";
import { colors, fonts, type } from "../theme";

const CHIP_W = 330;

const Chip: React.FC<{ x: number; y: number; reference: string; litAt?: number; current?: boolean; delay: number }> = ({
  x,
  y,
  reference,
  litAt,
  current,
  delay,
}) => {
  const frame = useCurrentFrame();
  const p = useAppear(delay);
  const lit = litAt === undefined ? 0 : progress(frame, litAt, 10);
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        width: CHIP_W,
        boxSizing: "border-box",
        padding: "14px 18px",
        borderRadius: 10,
        border: `3px solid ${lit > 0.5 ? colors.accent : colors.line}`,
        background: lit > 0.5 ? colors.accentSoft : colors.surface,
        fontFamily: fonts.mono,
        fontSize: 22,
        fontWeight: current ? 700 : 400,
        color: litAt === undefined ? colors.faint : colors.ink,
        ...appearStyle(p, 8),
      }}
    >
      {reference}
      <div style={{ fontFamily: fonts.sans, fontSize: 19, color: colors.muted, marginTop: 4, fontWeight: 400 }}>
        {current ? "this complaint" : "open complaint"}
      </div>
    </div>
  );
};

const GroupLabel: React.FC<{ x: number; y: number; text: string; delay: number; muted?: boolean }> = ({ x, y, text, delay, muted }) => {
  const p = useAppear(delay);
  return (
    <div
      style={{
        position: "absolute",
        left: x,
        top: y,
        fontFamily: fonts.mono,
        fontSize: type.mono,
        fontWeight: 600,
        color: muted ? colors.faint : colors.ink,
        ...appearStyle(p, 8),
      }}
    >
      {text}
    </div>
  );
};

export const S6BatchImpact: React.FC = () => {
  const frame = useCurrentFrame();
  const count = Math.round(interpolate(frame, [70, 112], [0, 3], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }));
  const X = 760;
  return (
    <SceneFrame
      step="05"
      headline="The Batch Impact control shows related complaints"
      sub="A PCF control on the Batch Cluster Complaints view groups complaints by legal entity, item and batch."
    >
      <Box x={96} y={300} w={520} kicker="PCF control" title="BatchImpactExplorer" tone="accent" delay={6}>
        <div style={{ marginTop: 14, fontSize: type.small, color: colors.muted, lineHeight: 1.4 }}>
          key: legal entity + item + batch
        </div>
      </Box>

      <Box x={96} y={560} w={520} h={250} kicker="Related in this batch" delay={60}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 18, marginTop: 8 }}>
          <span style={{ fontSize: 120, fontWeight: 700, color: colors.accent, lineHeight: 1 }}>{count}</span>
          <span style={{ fontSize: type.body, color: colors.muted }}>complaints</span>
        </div>
      </Box>

      <Arrow points={[[616, 400], [X - 30, 400]]} delay={48} tone="accent" />

      <GroupLabel x={X} y={300} text={`${example.legalEntity} · ${example.item} · ${example.batch}`} delay={18} />
      <Chip x={X} y={350} reference={example.reference} litAt={72} current delay={22} />
      <Chip x={X + CHIP_W + 24} y={350} reference="QC-20260709-B41D07E2" litAt={86} delay={26} />
      <Chip x={X + 2 * (CHIP_W + 24)} y={350} reference="QC-20260711-6C2F9A10" litAt={100} delay={30} />

      <GroupLabel x={X} y={560} text={`${example.otherLegalEntity} · ${example.item} · ${example.batch}`} delay={34} muted />
      <Chip x={X} y={610} reference="QC-20260703-0E8B5D44" delay={38} />
      <Chip x={X + CHIP_W + 24} y={610} reference="QC-20260712-9A7C3F01" delay={42} />

      <div style={{ position: "absolute", left: X, top: 760 }}>
        <Tag tone="warning" delay={130} size={type.body}>
          Same batch number, other legal entity → separate batch, not counted
        </Tag>
      </div>
    </SceneFrame>
  );
};
