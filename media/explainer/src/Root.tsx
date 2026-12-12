import React from "react";
import { Composition } from "remotion";
import { Explainer, totalDuration } from "./Explainer";
import { Workflow, workflowDuration, workflowFps } from "./Workflow";
import { VIDEO } from "./theme";

export const RemotionRoot: React.FC = () => (
  <>
    <Composition
      id="McrhArchitecture"
      component={Explainer}
      durationInFrames={totalDuration}
      fps={VIDEO.fps}
      width={VIDEO.width}
      height={VIDEO.height}
    />
    <Composition
      id="ComplaintReview"
      component={Workflow}
      durationInFrames={workflowDuration}
      fps={workflowFps}
      width={1600}
      height={900}
    />
  </>
);
