import React from "react";
import { Composition } from "remotion";
import { DramaShort, type Timeline } from "./DramaShort";

// 縦型 9:16（1080x1920）専用。台本の時間配分 audio/timeline.json（ads.mjs voices が作る）を inputProps で受け取り、その長さが動画の長さになる。
export const Root: React.FC = () => (
  <Composition
    id="DramaShort"
    component={DramaShort as unknown as React.FC<Record<string, unknown>>}
    width={1080}
    height={1920}
    fps={30}
    durationInFrames={30}
    defaultProps={{ timeline: null }}
    calculateMetadata={({ props }) => {
      const tl = (props as { timeline: Timeline | null }).timeline;
      if (!tl) throw new Error("inputProps.timeline is required (audio/timeline.json from ads.mjs voices)");
      if (tl.width !== 1080 || tl.height !== 1920) throw new Error("ai-drama-short is 1080x1920 (vertical 9:16) only");
      return { durationInFrames: tl.totalFrames, fps: tl.fps, width: tl.width, height: tl.height };
    }}
  />
);
