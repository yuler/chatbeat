import React from "react";
import { Composition } from "remotion";
import type { EpisodeScript } from "@chatbeat/shared";
import {
  ChatBeatComposition,
  type ChatBeatCompositionProps,
} from "./ChatBeatComposition";

const defaultScript: EpisodeScript = {
  slug: "demo-preview",
  title: "ChatBeat Preview",
  theme: "light",
  fps: 30,
  width: 1080,
  height: 1920,
  durationSec: 12,
  soundEffects: true,
  participants: {
    me: {
      id: "me",
      name: "我",
      avatarColor: "#07C160",
      avatarText: "我",
      isSelf: true,
    },
    other: {
      id: "other",
      name: "对方",
      avatarColor: "#27272A",
      avatarText: "Ta",
    },
  },
  scenes: [
    {
      id: "scene-1",
      title: "对方",
      unreadCount: 1,
      statusTime: "21:30",
      battery: 82,
      startTime: 0,
      transition: "none",
      messages: [
        {
          id: "m1",
          type: "time-divider",
          time: 0.1,
          text: "21:30",
        },
        {
          id: "m2",
          type: "text",
          senderId: "other",
          time: 1.0,
          text: "在吗？有个事想跟你说",
        },
        {
          id: "m3",
          type: "text",
          senderId: "me",
          time: 3.0,
          text: "在的，怎么啦？",
        },
      ],
    },
  ],
  lyrics: [
    {
      id: "l1",
      startTime: 1.0,
      endTime: 3.0,
      text: "每次收到「在吗」心跳就漏一拍",
      intensity: "normal",
    },
    {
      id: "l2",
      startTime: 3.0,
      endTime: 6.0,
      text: "表面波澜不惊，内心已经写完三套预案",
      intensity: "chorus",
    },
  ],
};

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
