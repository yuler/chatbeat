import React from "react";
import { spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  getActiveTypingLabel,
  getVisibleMessages,
  type ChatScene,
  type Participant,
} from "@chatbeat/shared";
import { estimateMessageHeight, MessageBubble } from "./MessageBubble";
import { NavBar } from "./NavBar";
import type { WeChatPalette } from "./theme";

interface WeChatSceneViewProps {
  scene: ChatScene;
  participants: Record<string, Participant>;
  palette: WeChatPalette;
  assetBaseUrl: string;
}

/**
 * Chrome heights subtracted from composition height to get available chat viewport:
 * 148 StatusBar + 120 NavBar + 216 BottomInputBar = 484px
 */
const CHROME_HEIGHT = 148 + 120 + 216;
const BOTTOM_PADDING = 54;

export const WeChatSceneView: React.FC<WeChatSceneViewProps> = ({
  scene,
  participants,
  palette,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const timeSec = frame / fps;
  const chatViewportHeight = Math.max(400, height - CHROME_HEIGHT);

  const visibleMessages = getVisibleMessages(scene, timeSec);
  const typingLabel = getActiveTypingLabel(scene, timeSec);
  const isGroup = Boolean(scene.isGroup);

  // Smooth deterministic scroll offset: interpolate each message's height contribution via spring
  let totalContentHeight = 36;
  for (const msg of visibleMessages) {
    const sender = "senderId" in msg ? participants[msg.senderId] : undefined;
    const h = estimateMessageHeight(msg, isGroup, Boolean(sender?.isSelf), timeSec);
    const localFrame = Math.max(0, frame - Math.round(msg.time * fps));
    const factor = spring({
      frame: localFrame,
      fps,
      config: { damping: 20, stiffness: 180, mass: 0.8 },
    });
    totalContentHeight += h * factor;
  }

  const maxVisibleHeight = chatViewportHeight - BOTTOM_PADDING;
  const scrollOffset = Math.max(0, totalContentHeight - maxVisibleHeight);

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        display: "flex",
        flexDirection: "column",
        backgroundColor: palette.bg,
        overflow: "hidden",
      }}
    >
      <NavBar
        title={scene.title}
        isGroup={scene.isGroup}
        memberCount={scene.memberCount}
        unreadCount={scene.unreadCount}
        typingLabel={typingLabel}
        palette={palette}
      />

      {/* Scrollable chat feed */}
      <div
        style={{
          flex: 1,
          overflow: "hidden",
          position: "relative",
          padding: "28px 34px 0",
          boxSizing: "border-box",
        }}
      >
        <div
          style={{
            position: "relative",
            top: scrollOffset > 0 ? -scrollOffset : undefined,
          }}
        >
          {visibleMessages.map((msg) => (
            <MessageBubble
              key={msg.id}
              message={msg}
              participants={participants}
              isGroup={isGroup}
              palette={palette}
              assetBaseUrl={assetBaseUrl}
            />
          ))}
        </div>
      </div>

      {/* Bottom: Authentic WeChat input bar + iOS Home Indicator (moves with page transition) */}
      <div
        style={{
          height: 216,
          flexShrink: 0,
          backgroundColor: palette.headerBg,
          borderTop: `2px solid ${palette.headerBorder}`,
          padding: "24px 32px 24px",
          display: "flex",
          flexDirection: "column",
          justifyContent: "space-between",
          boxSizing: "border-box",
        }}
      >
        <div style={{ display: "flex", alignItems: "center", gap: 24 }}>
          {/* Voice icon */}
          <svg width="74" height="74" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="9.5" stroke={palette.textPrimary} strokeWidth="1.5" />
            <circle cx="8.6" cy="12" r="1.05" fill={palette.textPrimary} />
            <path
              d="M11.1 9.6a3.4 3.4 0 0 1 0 4.8M13.5 7.7a6.2 6.2 0 0 1 0 8.6"
              stroke={palette.textPrimary}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>

          {/* Text input field */}
          <div
            style={{
              flex: 1,
              height: 98,
              borderRadius: 16,
              backgroundColor: palette.otherBubble,
            }}
          />

          {/* Emoji icon */}
          <svg width="74" height="74" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="9.5" stroke={palette.textPrimary} strokeWidth="1.5" />
            <circle cx="9" cy="10" r="1.15" fill={palette.textPrimary} />
            <circle cx="15" cy="10" r="1.15" fill={palette.textPrimary} />
            <path
              d="M8.5 14.3c1 1.6 2.2 2.3 3.5 2.3s2.5-.7 3.5-2.3"
              stroke={palette.textPrimary}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>

          {/* Plus icon */}
          <svg width="74" height="74" viewBox="0 0 24 24" fill="none" style={{ flexShrink: 0 }}>
            <circle cx="12" cy="12" r="9.5" stroke={palette.textPrimary} strokeWidth="1.5" />
            <path
              d="M12 7.8v8.4M7.8 12h8.4"
              stroke={palette.textPrimary}
              strokeWidth="1.5"
              strokeLinecap="round"
            />
          </svg>
        </div>

        <div style={{ display: "flex", justifyContent: "center" }}>
          <div
            style={{
              width: 368,
              height: 13,
              borderRadius: 99,
              backgroundColor: palette.homeIndicator,
              opacity: 0.85,
            }}
          />
        </div>
      </div>
    </div>
  );
};
