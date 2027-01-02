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
const STATUS_BAR_HEIGHT = 148;
const NAV_BAR_HEIGHT = 120;
const BOTTOM_BAR_HEIGHT = 216;
const CHROME_HEIGHT = STATUS_BAR_HEIGHT + NAV_BAR_HEIGHT + BOTTOM_BAR_HEIGHT;
const FEED_TOP_PADDING = 28;
const BOTTOM_PADDING = 54;
const AVATAR_CENTER_OFFSET = 54; // half of 108px avatar height

export interface AvatarFocusTarget {
  isSelf: boolean;
  /** Vertical focal point in percentage of composition height (0-100) */
  focusY: number;
}

function computeChatScrollOffset(
  visibleMessages: ReturnType<typeof getVisibleMessages>,
  participants: Record<string, Participant>,
  isGroup: boolean,
  frame: number,
  fps: number,
  height: number,
): number {
  const timeSec = frame / fps;
  const chatViewportHeight = Math.max(400, height - CHROME_HEIGHT);

  let totalContentHeight = 36;
  for (const msg of visibleMessages) {
    const sender = "senderId" in msg ? participants[msg.senderId] : undefined;
    const h = estimateMessageHeight(msg, isGroup, Boolean(sender?.isSelf), timeSec);
    const localFrame = Math.max(0, frame - Math.round(msg.time * fps));
    const factor =
      localFrame >= fps
        ? 1
        : spring({
            frame: localFrame,
            fps,
            config: { damping: 20, stiffness: 180, mass: 0.8 },
          });
    totalContentHeight += h * factor;
  }

  const maxVisibleHeight = chatViewportHeight - BOTTOM_PADDING;
  return Math.max(0, totalContentHeight - maxVisibleHeight);
}

/**
 * Resolves the avatar focal point for a camera effect starting at `effectStartTime`.
 * - Locks onto the message with a sender that appears near `effectStartTime` (±0.15s),
 *   or otherwise the latest visible sender message at `effectStartTime`.
 * - Dynamically tracks that locked message's live Y position as the chat scrolls.
 */
export function resolveAvatarFocusForEffect(
  scene: ChatScene | undefined,
  participants: Record<string, Participant>,
  effectStartTime: number,
  frame: number,
  fps: number,
  height: number,
): AvatarFocusTarget | null {
  if (!scene) return null;

  const timeSec = frame / fps;
  const isGroup = Boolean(scene.isGroup);

  // Exclude messages already recalled at effectStartTime
  const recalledAtStart = new Set<string>();
  for (const msg of scene.messages) {
    if (msg.type === "recall" && msg.targetMessageId && effectStartTime >= msg.time) {
      recalledAtStart.add(msg.targetMessageId);
    }
  }

  const senderMessages = scene.messages.filter(
    (m) => "senderId" in m && !recalledAtStart.has(m.id),
  );
  if (senderMessages.length === 0) return null;

  // 1. Prefer a message appearing right around effectStartTime (±0.15s)
  let targetMsg: (typeof senderMessages)[number] | undefined;
  let bestDelta = Infinity;
  for (const msg of senderMessages) {
    const delta = Math.abs(msg.time - effectStartTime);
    if (delta <= 0.15 && (delta < bestDelta || (delta === bestDelta && msg.time >= (targetMsg?.time ?? -Infinity)))) {
      bestDelta = delta;
      targetMsg = msg;
    }
  }

  // 2. Otherwise pick the latest message already visible at effectStartTime
  if (!targetMsg) {
    for (const msg of senderMessages) {
      if (msg.time <= effectStartTime) {
        if (!targetMsg || msg.time >= targetMsg.time) {
          targetMsg = msg;
        }
      }
    }
  }

  // 3. Fallback for slightly early-triggered zoom: look ahead up to 0.35s
  if (!targetMsg) {
    for (const msg of senderMessages) {
      if (msg.time > effectStartTime && msg.time <= effectStartTime + 0.35) {
        targetMsg = msg;
        break;
      }
    }
  }

  if (!targetMsg || !("senderId" in targetMsg)) return null;

  const targetSender = participants[targetMsg.senderId];
  const isSelf = Boolean(targetSender?.isSelf);

  const visibleMessages = getVisibleMessages(scene, timeSec);
  const scrollOffset = computeChatScrollOffset(
    visibleMessages,
    participants,
    isGroup,
    frame,
    fps,
    height,
  );

  // Sum heights of visible messages rendered above targetMsg
  let yBefore = 0;
  for (const msg of visibleMessages) {
    if (msg.id === targetMsg.id) break;
    const sender = "senderId" in msg ? participants[msg.senderId] : undefined;
    yBefore += estimateMessageHeight(msg, isGroup, Boolean(sender?.isSelf), timeSec);
  }

  const avatarCenterY =
    STATUS_BAR_HEIGHT + NAV_BAR_HEIGHT + FEED_TOP_PADDING - scrollOffset + yBefore + AVATAR_CENTER_OFFSET;
  const focusY = (avatarCenterY / Math.max(1, height)) * 100;

  return {
    isSelf,
    focusY: Math.max(14, Math.min(84, focusY)),
  };
}

const BottomInputBar: React.FC<{ palette: WeChatPalette }> = React.memo(({ palette }) => (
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
));

export const WeChatSceneView: React.FC<WeChatSceneViewProps> = ({
  scene,
  participants,
  palette,
  assetBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const timeSec = frame / fps;

  const visibleMessages = getVisibleMessages(scene, timeSec);
  const typingLabel = getActiveTypingLabel(scene, timeSec);
  const typingDotCount = typingLabel ? (Math.floor(timeSec * 3) % 3) + 1 : 1;
  const voiceWavePhase = Math.floor(timeSec * 4) % 3;
  const isGroup = Boolean(scene.isGroup);

  const scrollOffset = computeChatScrollOffset(
    visibleMessages,
    participants,
    isGroup,
    frame,
    fps,
    height,
  );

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
        typingDotCount={typingDotCount}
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
          {visibleMessages.map((msg) => {
            const rawLocal = Math.max(0, frame - Math.round(msg.time * fps));
            const enterFrame = rawLocal >= fps ? fps : rawLocal;
            const showVoiceTranscript =
              msg.type === "voice" &&
              Boolean(msg.transcript) &&
              timeSec >= msg.time + (msg.transcriptDelaySec ?? 0.6);
            return (
              <MessageBubble
                key={msg.id}
                message={msg}
                participants={participants}
                isGroup={isGroup}
                palette={palette}
                assetBaseUrl={assetBaseUrl}
                enterFrame={enterFrame}
                fps={fps}
                voiceWavePhase={msg.type === "voice" ? voiceWavePhase : 0}
                showVoiceTranscript={showVoiceTranscript}
              />
            );
          })}
        </div>
      </div>

      {/* Bottom: Authentic WeChat input bar + iOS Home Indicator (moves with page transition) */}
      <BottomInputBar palette={palette} />
    </div>
  );
};
