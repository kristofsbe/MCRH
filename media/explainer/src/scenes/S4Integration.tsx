import React from "react";
import { useCurrentFrame } from "remotion";
import { example } from "../example";
import { Arrow, Box, Fields, Packet, progress, SceneFrame, Tag } from "../primitives";
import { colors, fonts, toneColors, type, type Tone } from "../theme";

const REQ_Y = 420;
const RES_Y = 500;
const FN_RIGHT = 1310;
const SIM_LEFT = 1460;

type RowState = { state: string; attempts: string; tone?: Tone; changedAt?: number };

const rowState = (frame: number): RowState => {
  if (frame >= 230) return { state: "Complete", attempts: "2", tone: "success", changedAt: 230 };
  if (frame >= 172) return { state: "InProgress", attempts: "2", tone: "accent", changedAt: 172 };
  if (frame >= 140) return { state: "Pending · retry", attempts: "1", tone: "warning", changedAt: 140 };
  if (frame >= 76) return { state: "InProgress", attempts: "1", tone: "accent", changedAt: 76 };
  return { state: "Pending", attempts: "0" };
};

const LogLine: React.FC<{ at: number; tone: Tone; children: React.ReactNode }> = ({ at, tone, children }) => {
  const frame = useCurrentFrame();
  const p = progress(frame, at, 10);
  return (
    <div
      style={{
        display: "flex",
        alignItems: "center",
        gap: 16,
        opacity: p,
        transform: `translateX(${(1 - p) * -12}px)`,
        fontFamily: fonts.mono,
        fontSize: type.mono,
        color: colors.ink,
      }}
    >
      <span style={{ width: 14, height: 14, borderRadius: 7, background: toneColors[tone].stroke, flexShrink: 0 }} />
      {children}
    </div>
  );
};

export const S4Integration: React.FC = () => {
  const frame = useCurrentFrame();
  const s = rowState(frame);
  return (
    <SceneFrame
      step="03"
      headline="An Azure Function processes the integration request"
      sub="The worker reads the pending request, calls the F&O simulator and retries when it is throttled."
    >
      <Box x={96} y={300} w={620} kicker="Dataverse" title="Integration request" code="mcrh_integrationrequest" tone="accent" filled delay={8}>
        <Fields
          labelWidth={150}
          size={22}
          rows={[
            { label: "Name", value: `${example.reference}-ENRICH` },
            { label: "Operation", value: "EnrichProductBatch" },
            { label: "State", value: s.state, tone: s.tone, highlightAt: s.changedAt },
            { label: "Attempts", value: s.attempts, tone: s.tone, highlightAt: s.changedAt },
          ]}
        />
      </Box>

      <Box x={830} y={300} w={480} h={270} kicker="Azure Functions" title="processIntegrationRequest" tone="accent" delay={18}>
        <div style={{ fontFamily: fonts.mono, fontSize: 21, color: colors.muted, marginTop: 6 }}>queue: mcrh-integration-requests</div>
        <div style={{ fontSize: 21, color: colors.muted, marginTop: 14, lineHeight: 1.35 }}>
          + <span style={{ fontFamily: fonts.mono }}>reconcileIntegrationRequests</span>
          <br />
          timer, every 5 min, picks up stale rows
        </div>
      </Box>

      <Box x={SIM_LEFT} y={300} w={364} h={270} kicker="F&O simulator" title="Product + batch" code="synthetic fixtures" delay={28}>
        <div style={{ fontSize: 21, color: colors.muted, marginTop: 14 }}>keyed by legal entity</div>
      </Box>

      <Arrow points={[[716, 450], [830, 450]]} delay={48} label="read" />
      <Packet points={[[716, 450], [830, 450]]} start={54} duration={16} />

      {/* Attempt 1: throttled */}
      <Arrow points={[[FN_RIGHT, REQ_Y], [SIM_LEFT, REQ_Y]]} delay={86} label="attempt 1" fadeOutAt={160} />
      <Arrow points={[[SIM_LEFT, RES_Y], [FN_RIGHT, RES_Y]]} delay={108} tone="danger" label="429" labelOffset={[0, 30]} fadeOutAt={160} />

      {/* Attempt 2: succeeds */}
      <Arrow points={[[FN_RIGHT, REQ_Y], [SIM_LEFT, REQ_Y]]} delay={176} label="attempt 2" />
      <Arrow points={[[SIM_LEFT, RES_Y], [FN_RIGHT, RES_Y]]} delay={200} tone="success" label="200" labelOffset={[0, 30]} />

      <div style={{ position: "absolute", left: 830, top: 640, display: "flex", flexDirection: "column", gap: 18 }}>
        <LogLine at={114} tone="danger">
          attempt 1 → 429 Too Many Requests · THROTTLED · retryable
        </LogLine>
        <LogLine at={142} tone="warning">
          failure written to the row · next attempt after 30 s
        </LogLine>
        <LogLine at={206} tone="success">
          attempt 2 → 200 OK · product and batch returned
        </LogLine>
      </div>

      <div style={{ position: "absolute", left: 96, top: 640, width: 620 }}>
        <div style={{ fontSize: type.small, color: colors.muted, marginBottom: 10, opacity: progress(frame, 245, 10) }}>
          Same idempotency key on every attempt
        </div>
        <Tag tone="neutral" mono delay={245}>
          {example.idempotencyKey}
        </Tag>
      </div>
    </SceneFrame>
  );
};
