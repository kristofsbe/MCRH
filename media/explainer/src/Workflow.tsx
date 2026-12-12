import React from "react";
import { AbsoluteFill, Easing, Img, interpolate, Sequence, staticFile, useCurrentFrame } from "remotion";
import { fonts } from "./theme";

const fps = 12;
// Pixel coordinates in the original 1600 × 1000 Developer environment captures.
type Rect = [left: number, top: number, width: number, height: number];
type Shot = {
  seconds: number;
  section: string;
  title: string;
  caption: string;
  screen: string;
  crop: Rect;
  focus?: Rect;
  detail?: Rect;
};

const shots: Shot[] = [
  {
    seconds: 6, section: "Complaint review", title: "A pump failure stops a customer’s line",
    caption: "Two critical complaints name the same pump model and batch. The second is up for closure.",
    screen: "batch-impact", crop: [539, 698, 710, 153], focus: [546, 797, 695, 48],
  },
  {
    seconds: 7, section: "Batch impact", title: "Three reports in BE01, two in NL01",
    caption: "Both companies use BATCH-260421. The quality team checks the reports for BE01 together.",
    screen: "batch-impact", crop: [222, 125, 1350, 402], detail: [222, 403, 351, 125],
  },
  {
    seconds: 6, section: "Investigation", title: "Three mandatory tasks are still open",
    caption: "The investigator needs to contain the issue, trace the pump and establish the cause.",
    screen: "investigation-tasks", crop: [532, 280, 608, 187], focus: [815, 291, 130, 165],
  },
  {
    seconds: 8, section: "Closure readiness", title: "Four conditions block closure",
    caption: "The manager also needs a recorded root cause and an approved customer resolution.",
    screen: "complaint-form", crop: [402, 303, 538, 275], detail: [402, 430, 538, 144],
  },
  {
    seconds: 7, section: "Save refused", title: "The complaint stays open",
    caption: "Dataverse checks the work again on save. The manager must clear all four blockers to close.",
    screen: "closure-refused", crop: [534, 294, 532, 364],
  },
];

export const workflowFps = fps;
export const workflowDuration = shots.reduce((total, shot) => total + shot.seconds * fps, 0);

const Scene: React.FC<{ shot: Shot; index: number }> = ({ shot, index }) => {
  const frame = useCurrentFrame();
  const zoom = interpolate(frame, [fps * 2.5, fps * 3.3], [0, 1], {
    easing: Easing.inOut(Easing.cubic), extrapolateLeft: "clamp", extrapolateRight: "clamp",
  });
  const [x, y, w, h] = shot.crop.map((value, i) =>
    shot.detail ? value + (shot.detail[i] - value) * zoom : value,
  );
  const scale = Math.min(1440 / w, 520 / h);
  const accent = index === shots.length - 1 ? "#ffac91" : "#7de6d0";
  const focus = shot.focus;
  return (
    <AbsoluteFill style={{
      background: "linear-gradient(125deg,#102f3c,#0c1a2c 80%)", color: "white",
      padding: "52px 72px", fontFamily: fonts.sans,
    }}>
      <div style={{ display: "flex", alignItems: "center", fontSize: 26, fontWeight: 600 }}>
        <span style={{ fontFamily: fonts.mono, color: accent }}>MCRH &nbsp; / &nbsp; 0{index + 1}</span>
        <span style={{ marginLeft: 26 }}>{shot.section}</span>
        <span style={{ marginLeft: "auto", color: "#b9cad7", fontWeight: 400 }}>Power Apps &nbsp; · &nbsp; Synthetic data</span>
      </div>
      <div style={{ fontSize: 62, fontWeight: 700, letterSpacing: -2, marginTop: 16 }}>{shot.title}</div>
      <div style={{ height: 592, display: "flex", alignItems: "center", justifyContent: "center" }}>
        <div style={{
          width: w * scale, height: h * scale, position: "relative", overflow: "hidden", borderRadius: 16,
          boxShadow: "0 16px 42px #050e1855, 0 0 0 5px #ffffff20",
        }}>
          <Img src={staticFile(shot.screen + ".png")} style={{
            position: "absolute", left: -x * scale, top: -y * scale, width: 1600 * scale, maxWidth: "none",
          }} />
          {focus && <div style={{
            position: "absolute", left: (focus[0] - x) * scale, top: (focus[1] - y) * scale,
            width: focus[2] * scale, height: focus[3] * scale, borderRadius: 9,
            boxShadow: "inset 0 0 0 4px #087968, 0 0 0 2000px #0e253323",
            opacity: interpolate(frame, [fps, fps * 1.5], [0, 1], { extrapolateLeft: "clamp", extrapolateRight: "clamp" }),
          }} />}
        </div>
      </div>
      <div style={{ fontSize: 31, fontWeight: 500, color: "#e5f1f8", letterSpacing: -0.5 }}>{shot.caption}</div>
      <div style={{ display: "flex", gap: 12, marginTop: 33 }}>
        {shots.map((part, i) => <div key={part.section} style={{ flex: 1, height: 7, borderRadius: 4, background: "#ffffff29" }}>
          <div style={{
            height: "100%", borderRadius: 4, background: accent,
            width: i === index ? (100 * (frame + 1)) / (shot.seconds * fps) + "%" : i < index ? "100%" : "0%",
          }} />
        </div>)}
      </div>
    </AbsoluteFill>
  );
};

export const Workflow: React.FC = () => {
  let start = 0;
  return shots.map((shot, index) => {
    const from = start;
    start += shot.seconds * fps;
    return <Sequence key={shot.section} from={from} durationInFrames={shot.seconds * fps}>
      <Scene shot={shot} index={index} />
    </Sequence>;
  });
};
