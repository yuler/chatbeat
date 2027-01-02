import React from "react";
import { Img, interpolate, spring } from "remotion";
import type { ChatMessage, Participant } from "@chatbeat/shared";
import { Avatar } from "./Avatar";
import { WECHAT_FONT_STACK, type WeChatPalette } from "./theme";

const WECHAT_EMOJI_MAP: Record<string, string> = {
  "[微笑]": "🙂",
  "[裂开]": "🤯",
  "[流泪]": "😭",
  "[抱拳]": "🙏",
  "[捂脸]": "🤦",
  "[旺柴]": "🐶",
  "[破涕为笑]": "😂",
  "[苦涩]": "🥲",
  "[发怒]": "🤬",
  "[好的]": "👌",
  "[社会社会]": "😎",
  "[吃瓜]": "🍉",
  "[加油]": "💪",
  "[玫瑰]": "🌹",
  "[汗]": "😅",
};

function renderWeChatText(text: string): string {
  return text.replace(/\[[^\]]+\]/g, (token) => WECHAT_EMOJI_MAP[token] ?? token);
}

/**
 * Deterministic height estimate (px on 1080×1920 canvas) used to compute smooth
 * auto-scrolling without relying on DOM layout measurements during headless render.
 */
export function estimateMessageHeight(
  msg: ChatMessage,
  isGroup: boolean,
  isSelf: boolean,
  timeSec: number,
): number {
  const nameExtra = isGroup && !isSelf ? 44 : 0;

  switch (msg.type) {
    case "time-divider":
      return 86;
    case "recall":
      return 78;
    case "text": {
      const rendered = renderWeChatText(msg.text);
      const lines = Math.max(1, Math.ceil(rendered.length / 14));
      const bubbleH = Math.max(108, lines * 56 + 48);
      const rejectedExtra = msg.rejected && msg.rejectedNotice ? 82 : 0;
      return bubbleH + nameExtra + rejectedExtra + 38;
    }
    case "image": {
      const h = msg.height ?? 340;
      return h + nameExtra + 44;
    }
    case "red-packet":
      return 248 + nameExtra + 42;
    case "transfer":
      return 242 + nameExtra + 42;
    case "voice": {
      const showTranscript =
        Boolean(msg.transcript) &&
        timeSec >= msg.time + (msg.transcriptDelaySec ?? 0.6);
      const transcriptLines =
        showTranscript && msg.transcript
          ? Math.max(1, Math.ceil(msg.transcript.length / 15))
          : 0;
      const transcriptH = showTranscript ? transcriptLines * 50 + 48 : 0;
      return 108 + transcriptH + nameExtra + 42;
    }
  }
}

interface MessageBubbleProps {
  message: ChatMessage;
  participants: Record<string, Participant>;
  isGroup: boolean;
  palette: WeChatPalette;
  assetBaseUrl: string;
  /** Local frames elapsed since message appeared (clamped once entrance spring settles for React.memo) */
  enterFrame: number;
  fps: number;
  /** Voice wave animation phase (0 | 1 | 2); only varies for voice messages */
  voiceWavePhase: number;
  /** Whether voice transcript is currently expanded */
  showVoiceTranscript: boolean;
}

export const MessageBubble: React.FC<MessageBubbleProps> = React.memo(({
  message,
  participants,
  isGroup,
  palette,
  assetBaseUrl,
  enterFrame,
  fps,
  voiceWavePhase,
  showVoiceTranscript,
}) => {
  const enter =
    enterFrame >= fps
      ? 1
      : spring({
          frame: enterFrame,
          fps,
          config: { damping: 16, stiffness: 230, mass: 0.72 },
        });

  const opacity = interpolate(enter, [0, 0.35, 1], [0, 1, 1]);
  const translateY = interpolate(enter, [0, 1], [34, 0]);
  const scale = interpolate(enter, [0, 1], [0.94, 1]);
  const isEntering = Math.abs(translateY) > 0.05 || Math.abs(scale - 1) > 0.001;

  if (message.type === "time-divider") {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          padding: "16px 0 24px",
          opacity,
          fontFamily: WECHAT_FONT_STACK,
        }}
      >
        <span
          style={{
            fontSize: 30,
            color: palette.dividerText,
            fontWeight: 500,
          }}
        >
          {message.text}
        </span>
      </div>
    );
  }

  if (message.type === "recall") {
    return (
      <div
        style={{
          display: "flex",
          justifyContent: "center",
          padding: "12px 48px 22px",
          opacity,
          transform: isEntering ? `translateY(${translateY * 0.4}px)` : undefined,
          fontFamily: WECHAT_FONT_STACK,
        }}
      >
        <span
          style={{
            fontSize: 30,
            color: palette.dividerText,
            textAlign: "center",
          }}
        >
          {message.text}
        </span>
      </div>
    );
  }

  const sender = participants[message.senderId];
  const isSelf = Boolean(sender?.isSelf);
  const bubbleBg = isSelf ? palette.selfBubble : palette.otherBubble;
  const bubbleColor = isSelf ? palette.selfText : palette.otherText;

  return (
    <div
      style={{
        display: "flex",
        flexDirection: "column",
        marginBottom: 34,
        opacity,
        transform: isEntering
          ? `translateY(${translateY}px) scale(${scale})`
          : undefined,
        transformOrigin: isSelf ? "right center" : "left center",
        fontFamily: WECHAT_FONT_STACK,
      }}
    >
      <div
        style={{
          display: "flex",
          flexDirection: isSelf ? "row-reverse" : "row",
          alignItems: "flex-start",
          gap: 24,
        }}
      >
        <Avatar participant={sender} assetBaseUrl={assetBaseUrl} size={108} />

        <div
          style={{
            display: "flex",
            flexDirection: "column",
            alignItems: isSelf ? "flex-end" : "flex-start",
            maxWidth: 710,
          }}
        >
          {isGroup && !isSelf && sender?.name && (
            <div
              style={{
                fontSize: 28,
                color: palette.textMuted,
                marginBottom: 10,
                marginLeft: 6,
              }}
            >
              {sender.name}
            </div>
          )}

          {/* TEXT BUBBLE */}
          {message.type === "text" && (
            <div
              style={{
                display: "flex",
                flexDirection: isSelf ? "row" : "row-reverse",
                alignItems: "center",
                gap: 18,
              }}
            >
              {message.rejected && (
                <div
                  style={{
                    width: 54,
                    height: 54,
                    borderRadius: "50%",
                    backgroundColor: palette.danger,
                    color: "#FFFFFF",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    fontSize: 36,
                    fontWeight: 800,
                    flexShrink: 0,
                  }}
                >
                  !
                </div>
              )}

              <div
                style={{
                  position: "relative",
                  backgroundColor: bubbleBg,
                  color: bubbleColor,
                  padding: "24px 32px",
                  borderRadius: 16,
                  fontSize: 40,
                  lineHeight: 1.4,
                  wordBreak: "break-word",
                  boxShadow: "0 2px 6px rgba(0,0,0,0.04)",
                }}
              >
                {/* Triangle tail */}
                <div
                  style={{
                    position: "absolute",
                    top: 34,
                    [isSelf ? "right" : "left"]: -12,
                    width: 24,
                    height: 24,
                    backgroundColor: bubbleBg,
                    transform: "rotate(45deg)",
                    borderRadius: 3,
                  }}
                />
                <span style={{ position: "relative", zIndex: 1 }}>
                  {renderWeChatText(message.text)}
                </span>
              </div>
            </div>
          )}

          {/* IMAGE / STICKER */}
          {message.type === "image" && (
            <div
              style={{
                borderRadius: 18,
                overflow: "hidden",
                backgroundColor: palette.otherBubble,
                boxShadow: "0 4px 16px rgba(0,0,0,0.08)",
                width: message.width ?? 360,
                height: message.height ?? 340,
                display: "flex",
                flexDirection: "column",
                alignItems: "center",
                justifyContent: "center",
                border: `2px solid ${palette.headerBorder}`,
              }}
            >
              {message.src ? (
                <Img
                  src={
                    message.src.startsWith("http")
                      ? message.src
                      : `${assetBaseUrl}/${message.src}`
                  }
                  style={{ width: "100%", height: "100%", objectFit: "cover" }}
                />
              ) : (
                <div
                  style={{
                    display: "flex",
                    flexDirection: "column",
                    alignItems: "center",
                    justifyContent: "center",
                    padding: 24,
                    gap: 16,
                    textAlign: "center",
                  }}
                >
                  <div style={{ fontSize: 128, lineHeight: 1 }}>
                    {message.emojiSticker ?? "🤡"}
                  </div>
                  {message.caption && (
                    <div
                      style={{
                        fontSize: 34,
                        fontWeight: 800,
                        color: palette.textPrimary,
                      }}
                    >
                      {message.caption}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          {/* RED PACKET */}
          {message.type === "red-packet" && (
            <div
              style={{
                width: 600,
                borderRadius: 16,
                overflow: "hidden",
                boxShadow: "0 3px 10px rgba(0,0,0,0.08)",
              }}
            >
              <div
                style={{
                  backgroundColor: message.opened
                    ? palette.redPacketOpenedBg
                    : palette.redPacketBg,
                  padding: "30px 30px 26px",
                  display: "flex",
                  alignItems: "center",
                  gap: 24,
                }}
              >
                <div
                  style={{
                    width: 88,
                    height: 104,
                    borderRadius: 12,
                    backgroundColor: "#E44A3C",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    position: "relative",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      width: 34,
                      height: 34,
                      borderRadius: "50%",
                      backgroundColor: "#F9D67A",
                      color: "#D34232",
                      fontWeight: 800,
                      fontSize: 22,
                      display: "flex",
                      alignItems: "center",
                      justifyContent: "center",
                    }}
                  >
                    ¥
                  </div>
                </div>
                <div style={{ color: "#FFFFFF", flex: 1 }}>
                  <div style={{ fontSize: 38, fontWeight: 600, lineHeight: 1.25 }}>
                    {message.title}
                  </div>
                  <div style={{ fontSize: 28, opacity: 0.9, marginTop: 8 }}>
                    {message.opened
                      ? `已被领完 ${message.amount ? `(${message.amount})` : ""}`
                      : (message.subtitle ?? "领取红包")}
                  </div>
                </div>
              </div>
              <div
                style={{
                  backgroundColor: palette.redPacketFooter,
                  color: palette.textMuted,
                  fontSize: 26,
                  padding: "14px 30px",
                }}
              >
                微信红包
              </div>
            </div>
          )}

          {/* TRANSFER */}
          {message.type === "transfer" && (
            <div
              style={{
                width: 600,
                borderRadius: 16,
                overflow: "hidden",
                boxShadow: "0 3px 10px rgba(0,0,0,0.08)",
              }}
            >
              <div
                style={{
                  backgroundColor: message.accepted
                    ? palette.redPacketOpenedBg
                    : palette.transferBg,
                  padding: "28px 30px",
                  display: "flex",
                  alignItems: "center",
                  gap: 24,
                }}
              >
                <div
                  style={{
                    width: 88,
                    height: 88,
                    borderRadius: "50%",
                    border: "5px solid #FFFFFF",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    color: "#FFFFFF",
                    fontSize: 40,
                    fontWeight: 700,
                    flexShrink: 0,
                  }}
                >
                  ⇄
                </div>
                <div style={{ color: "#FFFFFF" }}>
                  <div style={{ fontSize: 44, fontWeight: 700 }}>
                    ¥{message.amount}
                  </div>
                  <div style={{ fontSize: 28, opacity: 0.92, marginTop: 4 }}>
                    {message.note ?? (message.accepted ? "已收款" : "请收款")}
                  </div>
                </div>
              </div>
              <div
                style={{
                  backgroundColor: palette.redPacketFooter,
                  color: palette.textMuted,
                  fontSize: 26,
                  padding: "14px 30px",
                }}
              >
                微信转账
              </div>
            </div>
          )}

          {/* VOICE */}
          {message.type === "voice" && (() => {
            const bubbleWidth = Math.min(540, Math.max(210, 170 + message.durationSec * 7));
            const wavePhase = voiceWavePhase;
            const showTranscript = showVoiceTranscript;

            return (
              <div
                style={{
                  display: "flex",
                  flexDirection: "column",
                  alignItems: isSelf ? "flex-end" : "flex-start",
                  gap: 12,
                }}
              >
                <div
                  style={{
                    position: "relative",
                    width: bubbleWidth,
                    backgroundColor: bubbleBg,
                    color: bubbleColor,
                    padding: "24px 30px",
                    borderRadius: 16,
                    display: "flex",
                    flexDirection: isSelf ? "row-reverse" : "row",
                    alignItems: "center",
                    gap: 18,
                    fontSize: 36,
                    fontWeight: 500,
                  }}
                >
                  <div
                    style={{
                      position: "absolute",
                      top: 34,
                      [isSelf ? "right" : "left"]: -12,
                      width: 24,
                      height: 24,
                      backgroundColor: bubbleBg,
                      transform: "rotate(45deg)",
                      borderRadius: 3,
                    }}
                  />
                  {/* Voice wave icon */}
                  <svg
                    width="44"
                    height="44"
                    viewBox="0 0 38 38"
                    fill="none"
                    style={{
                      transform: isSelf ? "rotate(180deg)" : undefined,
                      position: "relative",
                      zIndex: 1,
                    }}
                  >
                    <circle cx="8" cy="19" r="3.5" fill={bubbleColor} />
                    <path
                      d="M16 12C19.5 15.5 19.5 22.5 16 26"
                      stroke={bubbleColor}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      opacity={wavePhase >= 1 ? 1 : 0.35}
                    />
                    <path
                      d="M23 7C29 13 29 25 23 31"
                      stroke={bubbleColor}
                      strokeWidth="3.5"
                      strokeLinecap="round"
                      opacity={wavePhase >= 2 ? 1 : 0.35}
                    />
                  </svg>
                  <span style={{ position: "relative", zIndex: 1 }}>
                    {message.durationSec}&quot;
                  </span>
                </div>

                {showTranscript && message.transcript && (
                  <div
                    style={{
                      backgroundColor: palette.otherBubble,
                      color: palette.textPrimary,
                      padding: "18px 26px",
                      borderRadius: 14,
                      fontSize: 36,
                      lineHeight: 1.4,
                      maxWidth: 640,
                      border: `2px solid ${palette.headerBorder}`,
                    }}
                  >
                    {message.transcript}
                  </div>
                )}
              </div>
            );
          })()}
        </div>
      </div>

      {/* Rejected notice below message */}
      {message.type === "text" && message.rejected && message.rejectedNotice && (
        <div
          style={{
            marginTop: 22,
            display: "flex",
            justifyContent: "center",
          }}
        >
          <div
            style={{
              backgroundColor: "rgba(128,128,128,0.16)",
              color: palette.textSecondary,
              fontSize: 28,
              padding: "10px 26px",
              borderRadius: 12,
            }}
          >
            {message.rejectedNotice}
          </div>
        </div>
      )}
    </div>
  );
});
