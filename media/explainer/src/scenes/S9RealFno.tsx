import React from "react";
import { appearStyle, Arrow, Box, SceneFrame, Tag, useAppear } from "../primitives";
import { colors, fonts, radius, toneColors, type } from "../theme";

const Item: React.FC<{ kicker: string; name: string; note: string; delay: number }> = ({ kicker, name, note, delay }) => {
  const p = useAppear(delay);
  return (
    <div
      style={{
        marginTop: 16,
        padding: "12px 16px",
        borderRadius: 10,
        border: `2px dashed ${toneColors.design.stroke}`,
        background: colors.surface,
        ...appearStyle(p, 8),
      }}
    >
      <div style={{ fontSize: 19, fontWeight: 600, color: colors.design, textTransform: "uppercase", letterSpacing: 1 }}>{kicker}</div>
      <div style={{ fontFamily: fonts.mono, fontSize: 22, fontWeight: 600, color: colors.ink, marginTop: 4 }}>{name}</div>
      <div style={{ fontSize: 20, color: colors.muted, marginTop: 2 }}>{note}</div>
    </div>
  );
};

export const S9RealFno: React.FC = () => {
  const tag = useAppear(6);
  const note = useAppear(170);
  return (
    <SceneFrame
      step="08"
      headline="With a real F&O environment"
      sub="The simulator is replaced by F&O itself. This part is a design: there is no F&O environment behind this repo."
    >
      <div style={{ position: "absolute", right: 96, top: 70, ...appearStyle(tag, 8) }}>
        <Tag tone="design" size={type.body}>
          Design — not implemented here
        </Tag>
      </div>

      <Box x={96} y={270} w={600} kicker="Dynamics 365 F&O" title="Finance & Operations" tone="design" dashed filled delay={10}>
        <Item kicker="Business event" name="BatchStatusChanged" note="batch status changes in F&O" delay={26} />
        <Item kicker="X++ custom service" name="McrhIntegrationService" note="product, batch, traceability, commands" delay={40} />
        <Item kicker="Dual-write" name="products · batches · legal entities" note="table maps kept in sync with Dataverse" delay={54} />
      </Box>

      <Box x={860} y={330} w={440} kicker="Event handler" title="Azure Function or Power Automate" tone="design" dashed delay={70}>
        <div style={{ marginTop: 12, fontSize: type.small, color: colors.muted }}>same HTTP contract as the simulator</div>
      </Box>

      <Box x={1460} y={330} w={364} h={200} kicker="Dataverse" title="Complaints and snapshots" tone="accent" filled delay={84} />

      <Arrow points={[[696, 420], [860, 420]]} delay={100} tone="design" dashed label="event" />
      <Arrow points={[[860, 520], [696, 520]]} delay={116} tone="design" dashed label="calls" labelOffset={[0, 30]} />
      <Arrow points={[[1300, 440], [1460, 440]]} delay={130} tone="design" dashed label="update" />
      <Arrow points={[[696, 684], [1642, 684], [1642, 530]]} delay={146} tone="design" dashed label="dual-write" labelOffset={[0, -28]} />

      <div
        style={{
          position: "absolute",
          left: 860,
          top: 850,
          right: 96,
          padding: "14px 20px",
          borderRadius: radius,
          background: colors.surface,
          border: `2px solid ${colors.line}`,
          fontSize: type.small,
          color: colors.muted,
          ...appearStyle(note, 8),
        }}
      >
        In this repo: the F&amp;O simulator with synthetic fixtures, and X++ as reference code that is not compiled or deployed.
      </div>
    </SceneFrame>
  );
};
