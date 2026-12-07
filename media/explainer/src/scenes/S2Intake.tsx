import React from "react";
import { example } from "../example";
import { Arrow, Box, Fields, Packet, SceneFrame, Tag } from "../primitives";
import { colors, type } from "../theme";

const Y = 560;

export const S2Intake: React.FC = () => (
  <SceneFrame
    step="01"
    headline="A complaint is submitted"
    sub="The public intake form posts to an Azure Function, which writes a Quality Complaint row to Dataverse."
  >
    <Box x={96} y={430} w={330} h={260} kicker="Public web" title="Intake form" delay={8}>
      <div style={{ marginTop: 14, fontSize: type.small, color: colors.muted, lineHeight: 1.45 }}>
        reporter · item · batch
        <br />
        legal entity · severity
      </div>
    </Box>

    <Box
      x={600}
      y={430}
      w={470}
      h={260}
      kicker="Azure Functions"
      title="submitComplaint"
      code="POST /api/intake/complaints"
      tone="accent"
      delay={22}
    >
      <div style={{ marginTop: 14, fontSize: type.small, color: colors.muted }}>
        validates · assigns reference
      </div>
    </Box>

    <Box
      x={1250}
      y={330}
      w={574}
      kicker="Dataverse"
      title="Quality Complaint"
      code="mcrh_qualitycomplaint"
      tone="accent"
      filled
      delay={60}
    >
      <Fields
        labelWidth={190}
        rows={[
          { label: "Reference", value: example.reference, at: 96 },
          { label: "Legal entity", value: example.legalEntity, at: 104 },
          { label: "Item", value: example.item, at: 112 },
          { label: "Batch", value: example.batch, at: 120 },
          { label: "Severity", value: "Major", at: 128 },
        ]}
      />
    </Box>

    <Arrow points={[[426, Y - 40], [600, Y - 40]]} delay={34} label="HTTPS" />
    <Packet points={[[426, Y - 40], [600, Y - 40]]} start={40} duration={18} />
    <Arrow points={[[1070, Y - 40], [1250, Y - 40]]} delay={70} label="upsert" />
    <Packet points={[[1070, Y - 40], [1250, Y - 40]]} start={76} duration={18} />

    <Arrow
      points={[[600, Y + 70], [426, Y + 70]]}
      delay={140}
      dashed
      tone="success"
      label="202"
      labelOffset={[0, 32]}
    />

    <div style={{ position: "absolute", left: 600, top: 760, display: "flex", gap: 16 }}>
      <Tag tone="neutral" delay={165}>
        Idempotency-Key header — a repeated submit gets the same reference, not a second row
      </Tag>
    </div>
  </SceneFrame>
);
