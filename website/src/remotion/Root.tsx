import React from "react";
import { Composition } from "remotion";
import type { EpisodeScript } from "@chatbeat/shared";
import demoScript from "../../../storage/projects/demo/episodes/demo-overtime/script.json";
import {
  ChatBeatComposition,
  type ChatBeatCompositionProps,
} from "./ChatBeatComposition";

const defaultScript = demoScript as unknown as EpisodeScript;

export const RemotionRoot: React.FC = () => {
  return (
    <Composition
      id="ChatBeat"
      component={ChatBeatComposition as unknown as React.FC<Record<string, unknown>>}
      durationInFrames={Math.max(1, Math.round(defaultScript.durationSec * defaultScript.fps))}
      fps={defaultScript.fps}
      width={defaultScript.width}
      height={defaultScript.height}
      defaultProps={{
        script: defaultScript,
        projectSlug: "demo",
      }}
      calculateMetadata={({ props }) => {
        const typedProps = props as unknown as ChatBeatCompositionProps;
        const s = typedProps.script ?? defaultScript;
        const fps = s.fps || 30;
        return {
          durationInFrames: Math.max(1, Math.round(s.durationSec * fps)),
          fps,
          width: s.width || 1080,
          height: s.height || 1920,
        };
      }}
    />
  );
};
