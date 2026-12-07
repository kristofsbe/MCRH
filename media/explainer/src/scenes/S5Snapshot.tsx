import React from "react";
import { example } from "../example";
import { Arrow, Box, Fields, Packet, SceneFrame, Tag } from "../primitives";

export const S5Snapshot: React.FC = () => (
  <SceneFrame
    step="04"
    headline="Product and batch snapshots are written back"
    sub="Snapshots are keyed by legal entity, item and batch, and linked to the complaint."
  >
    <Box x={96} y={420} w={330} h={200} kicker="Azure Functions" title="Integration worker" code="after 200 OK" tone="accent" delay={4} />

    <Box x={540} y={280} w={680} kicker="Dataverse" title="Product snapshot" code="mcrh_productsnapshot" delay={22}>
      <Fields
        labelWidth={170}
        size={22}
        rows={[
          { label: "Key", value: `${example.legalEntity} · ${example.item}` },
          { label: "Product", value: example.productName },
          { label: "Family", value: example.productFamily },
        ]}
      />
    </Box>

    <Box x={540} y={600} w={680} kicker="Dataverse" title="Batch snapshot" code="mcrh_batchsnapshot" delay={40}>
      <Fields
        labelWidth={170}
        size={22}
        rows={[
          { label: "Key", value: `${example.legalEntity} · ${example.item} · ${example.batch}` },
          { label: "Prod. order", value: example.productionOrder },
          { label: "Quality status", value: example.batchQualityStatus },
        ]}
      />
    </Box>

    <Box x={1340} y={400} w={484} kicker="Dataverse" title="Quality Complaint" code={example.reference} tone="accent" filled delay={60}>
      <Fields
        labelWidth={170}
        size={22}
        rows={[
          { label: "Integration", value: "Complete", tone: "success", at: 120, highlightAt: 120 },
          { label: "Product", value: "linked", at: 96 },
          { label: "Batch", value: "linked", at: 104 },
        ]}
      />
    </Box>

    <Arrow points={[[426, 500], [490, 500], [490, 400], [540, 400]]} delay={20} />
    <Arrow points={[[426, 540], [490, 540], [490, 720], [540, 720]]} delay={36} />
    <Packet points={[[426, 500], [490, 500], [490, 400], [540, 400]]} start={26} duration={18} />
    <Packet points={[[426, 540], [490, 540], [490, 720], [540, 720]]} start={42} duration={18} />

    <Arrow points={[[1220, 400], [1280, 400], [1280, 540], [1340, 540]]} delay={84} tone="accent" />
    <Arrow points={[[1220, 720], [1280, 720], [1280, 580], [1340, 580]]} delay={92} tone="accent" />

    <div style={{ position: "absolute", left: 1340, top: 760 }}>
      <Tag tone="neutral" delay={140}>
        retrieved-at time kept for staleness checks
      </Tag>
    </div>
  </SceneFrame>
);
