import React from "react";
import { linearTiming, TransitionSeries } from "@remotion/transitions";
import { fade } from "@remotion/transitions/fade";
import { S1Title } from "./scenes/S1Title";
import { S2Intake } from "./scenes/S2Intake";
import { S3Plugins } from "./scenes/S3Plugins";
import { S4Integration } from "./scenes/S4Integration";
import { S5Snapshot } from "./scenes/S5Snapshot";
import { S6BatchImpact } from "./scenes/S6BatchImpact";
import { S7ClosureBlocked } from "./scenes/S7ClosureBlocked";
import { S8ClosureAllowed } from "./scenes/S8ClosureAllowed";
import { S9RealFno } from "./scenes/S9RealFno";
import { S10End } from "./scenes/S10End";
import { VIDEO } from "./theme";

/** Scene order and length in frames (30 fps). */
export const SCENES: { id: string; component: React.FC; frames: number }[] = [
  { id: "title", component: S1Title, frames: 150 },
  { id: "intake", component: S2Intake, frames: 235 },
  { id: "plugins", component: S3Plugins, frames: 290 },
  { id: "integration", component: S4Integration, frames: 300 },
  { id: "snapshot", component: S5Snapshot, frames: 200 },
  { id: "batch-impact", component: S6BatchImpact, frames: 230 },
  { id: "closure-blocked", component: S7ClosureBlocked, frames: 230 },
  { id: "closure-allowed", component: S8ClosureAllowed, frames: 270 },
  { id: "real-fno", component: S9RealFno, frames: 260 },
  { id: "end", component: S10End, frames: 120 },
];

const T = VIDEO.transitionFrames;

export const totalDuration = SCENES.reduce((sum, s) => sum + s.frames, 0) - T * (SCENES.length - 1);

/** Scene start frames in the final timeline (useful for stills). */
export const sceneStarts = SCENES.reduce<number[]>((acc, _scene, i) => {
  acc.push(i === 0 ? 0 : acc[i - 1] + SCENES[i - 1].frames - T);
  return acc;
}, []);

export const Explainer: React.FC = () => (
  <TransitionSeries>
    {SCENES.flatMap((scene, i) => {
      const Scene = scene.component;
      const seq = (
        <TransitionSeries.Sequence key={scene.id} durationInFrames={scene.frames}>
          <Scene />
        </TransitionSeries.Sequence>
      );
      return i === 0
        ? [seq]
        : [
            <TransitionSeries.Transition key={`${scene.id}-t`} presentation={fade()} timing={linearTiming({ durationInFrames: T })} />,
            seq,
          ];
    })}
  </TransitionSeries>
);
