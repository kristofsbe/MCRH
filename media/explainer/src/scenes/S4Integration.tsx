import React from "react";
import { useCurrentFrame } from "remotion";
import { example } from "../example";
import { Arrow, Box, Fields, Packet, progress, SceneFrame, Tag, type Point } from "../primitives";
import { colors, fonts, toneColors, type, type Tone } from "../theme";

// Layout: outbox row on the left, dispatcher above processor in the middle, F&O simulator right.
const ROW_RIGHT = 676;
const FN_LEFT = 790;
const FN_RIGHT = 1290;
const FN_MID = 1040;
const SIM_LEFT = 1440;
const DISPATCH_Y = 250;
const PROCESS_Y = 520;
const FN_H = 170;
const CLAIM_Y = DISPATCH_Y + FN_H / 2;
const RECORD_Y = 640;
const REQ_Y = 575;
const RES_Y = 650;

const claimPath: Point[] = [[ROW_RIGHT, CLAIM_Y], [FN_LEFT, CLAIM_Y]];
const queuePath: Point[] = [[FN_MID, DISPATCH_Y + FN_H], [FN_MID, PROCESS_Y]];
const getPath: Point[] = [[FN_RIGHT, REQ_Y], [SIM_LEFT, REQ_Y]];
const responsePath: Point[] = [[SIM_LEFT, RES_Y], [FN_RIGHT, RES_Y]];
const recordPath: Point[] = [[FN_LEFT, RECORD_Y], [ROW_RIGHT, RECORD_Y]];

/** Scene-relative frames of the story beats. */
const T = {
  claim1: 40,
  queue1: 62,
  get1: 92,
  res1: 116,
  retry: 150,
  fadeAttempt1: 205,
  claim2: 222,
  queue2: 244,
  get2: 272,
  res2: 296,
  done: 320,
  notes: 345,
} as const;

type RowState = { state: string; attempt: string; next: string; tone?: Tone; changedAt?: number };

const rowState = (frame: number): RowState => {
  if (frame >= T.done + 10) return { state: "Complete", attempt: "2", next: "—", tone: "success", changedAt: T.done + 10 };
  if (frame >= T.claim2 + 10) return { state: "InProgress", attempt: "2", next: "—", tone: "accent", changedAt: T.claim2 + 10 };
  if (frame >= T.retry + 10) return { state: "Pending", attempt: "1", next: "now + 30 s", tone: "warning", changedAt: T.retry + 10 };
  if (frame >= T.claim1 + 10) return { state: "InProgress", attempt: "1", next: "—", tone: "accent", changedAt: T.claim1 + 10 };
  return { state: "Pending", attempt: "0", next: "—" };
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
        whiteSpace: "nowrap",
      }}
    >
      <span style={{ width: 14, height: 14, borderRadius: 7, background: toneColors[tone].stroke, flexShrink: 0 }} />
      {children}
    </div>
  );
};

const Note: React.FC<{ at: number; children: React.ReactNode }> = ({ at, children }) => {
  const frame = useCurrentFrame();
  return (
    <div style={{ fontSize: type.small, color: colors.muted, lineHeight: 1.35, opacity: progress(frame, at, 10) }}>{children}</div>
  );
};

const QueuePill: React.FC<{ delay: number }> = ({ delay }) => {
  const frame = useCurrentFrame();
  return (
    <div
      style={{
        position: "absolute",
        left: FN_MID,
        top: (DISPATCH_Y + FN_H + PROCESS_Y) / 2,
        transform: "translate(-50%, -50%)",
        padding: "6px 14px",
        borderRadius: 8,
        border: `2px solid ${colors.line}`,
        background: colors.surface,
        fontFamily: fonts.mono,
        fontSize: 20,
        color: colors.ink,
        whiteSpace: "nowrap",
        opacity: progress(frame, delay, 12),
      }}
    >
      queue: mcrh-integration-requests
    </div>
  );
};

export const S4Integration: React.FC = () => {
  const frame = useCurrentFrame();
  const s = rowState(frame);
  return (
    <SceneFrame
      step="03"
      headline="Azure Functions dispatch and process the request"
      sub="A timer claims due requests and queues them. The worker calls F&O over HTTP and retries on 429."
    >
      <Box x={96} y={DISPATCH_Y} w={580} h={440} kicker="Dataverse · outbox" title="Integration request" code="mcrh_integrationrequest" tone="accent" filled delay={6}>
        <Fields
          labelWidth={150}
          size={22}
          rows={[
            { label: "Name", value: `${example.reference}-ENRICH` },
            { label: "Operation", value: "EnrichProductBatch" },
            { label: "State", value: s.state, tone: s.tone, highlightAt: s.changedAt },
            { label: "Attempt", value: s.attempt, tone: s.tone, highlightAt: s.changedAt },
            { label: "Next attempt", value: s.next, tone: s.tone, highlightAt: s.changedAt },
          ]}
        />
      </Box>

      <Box x={FN_LEFT} y={DISPATCH_Y} w={FN_RIGHT - FN_LEFT} h={FN_H} kicker="Azure Functions · timer" title="dispatchIntegrationRequests" tone="accent" delay={14}>
        <div style={{ fontSize: 21, color: colors.muted, marginTop: 10 }}>claims due rows: InProgress, attempt + 1</div>
      </Box>

      <Box x={FN_LEFT} y={PROCESS_Y} w={FN_RIGHT - FN_LEFT} h={FN_H} kicker="Azure Functions · queue" title="processIntegrationRequest" tone="accent" delay={22}>
        <div style={{ fontSize: 21, color: colors.muted, marginTop: 10 }}>
          <span style={{ fontFamily: fonts.mono }}>HttpFnoClient</span> · F&amp;O API over HTTP
        </div>
      </Box>

      <Box x={SIM_LEFT} y={440} w={384} h={250} kicker="F&O simulator" title="Product + batch" code="/api/fno/…" delay={30}>
        <div style={{ fontSize: 21, color: colors.muted, marginTop: 10, lineHeight: 1.35 }}>
          locally: endpoints in the same Functions app
        </div>
      </Box>

      <Arrow points={queuePath} delay={26} />
      <QueuePill delay={26} />

      {/* Claim: the dispatcher sets the due row InProgress and increments the attempt. */}
      <Arrow points={claimPath} delay={T.claim1} label="claim" />
      <Packet points={claimPath} start={T.claim1 + 4} duration={14} />
      <Packet points={claimPath} start={T.claim2} duration={14} />

      {/* Attempt 1: throttled */}
      <Packet points={queuePath} start={T.queue1} duration={22} label="attempt 1" />
      <Arrow points={getPath} delay={T.get1} label="GET" fadeOutAt={T.fadeAttempt1} />
      <Arrow points={responsePath} delay={T.res1} tone="danger" label="429" labelOffset={[0, 30]} fadeOutAt={T.fadeAttempt1} />
      <Arrow points={recordPath} delay={T.retry} tone="warning" label="retry" fadeOutAt={T.fadeAttempt1} />

      {/* Attempt 2: succeeds */}
      <Packet points={queuePath} start={T.queue2} duration={22} label="attempt 2" />
      <Arrow points={getPath} delay={T.get2} label="GET" />
      <Arrow points={responsePath} delay={T.res2} tone="success" label="200" labelOffset={[0, 30]} />
      <Arrow points={recordPath} delay={T.done} tone="success" label="done" />

      <div style={{ position: "absolute", left: 96, top: 750, display: "flex", flexDirection: "column", gap: 18 }}>
        <LogLine at={T.res1 + 8} tone="danger">
          attempt 1 · GET …/BE01/products/{example.item} → 429 · Retry-After: 2
        </LogLine>
        <LogLine at={T.retry + 8} tone="warning">
          failure recorded · back to Pending · next attempt in 30 s
        </LogLine>
        <LogLine at={T.claim2 + 4} tone="accent">
          when due, the dispatcher claims it again · attempt 2
        </LogLine>
        <LogLine at={T.res2 + 8} tone="success">
          attempt 2 → 200 OK · snapshots written · request Complete
        </LogLine>
      </div>

      <div style={{ position: "absolute", left: 1300, top: 750, width: 524, display: "flex", flexDirection: "column", gap: 12 }}>
        <Note at={T.retry + 14}>Backoff 30 s × 2^(attempt − 1), at most 15 min, never shorter than Retry-After.</Note>
        <div>
          <Tag tone="danger" delay={T.notes}>
            404, or 5th failed attempt → Failed
          </Tag>
        </div>
        <Note at={T.notes + 10}>Same idempotency key on every attempt</Note>
        <div>
          <Tag tone="neutral" mono delay={T.notes + 10}>
            {example.idempotencyKey}
          </Tag>
        </div>
      </div>
    </SceneFrame>
  );
};
