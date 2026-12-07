import React from "react";
import { Composition } from "remotion";
import { Explainer, totalDuration } from "./Explainer";
import { VIDEO } from "./theme";

export const RemotionRoot: React.FC = () => (
  <Composition
    id="McrhArchitecture"
    component={Explainer}
    durationInFrames={totalDuration}
    fps={VIDEO.fps}
    width={VIDEO.width}
    height={VIDEO.height}
  />
);
