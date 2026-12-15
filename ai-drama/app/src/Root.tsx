import React from "react";
import { Composition } from "remotion";
import { Drama, type Timeline } from "./Drama";

// The drama's timeline (audio/timeline.json) comes in as inputProps; its length decides the composition's length.
export const Root: React.FC = () => (
  <Composition
    id="Drama"
    component={Drama as unknown as React.FC<Record<string, unknown>>}
    width={1920}
    height={1080}
    fps={30}
    durationInFrames={30}
    defaultProps={{ timeline: null }}
    calculateMetadata={({ props }) => {
      const tl = (props as { timeline: Timeline | null }).timeline;
      if (!tl) throw new Error("inputProps.timeline is required (audio/timeline.json from ad.mjs voices)");
      if (tl.width !== 1920 || tl.height !== 1080) throw new Error("ai-drama is 1920x1080 only");
      return { durationInFrames: tl.totalFrames, fps: tl.fps, width: tl.width, height: tl.height };
    }}
  />
);
