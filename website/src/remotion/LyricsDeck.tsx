import React from "react";
import { interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import type { LyricLine } from "@chatbeat/shared";
import { WECHAT_FONT_STACK, type WeChatPalette } from "./theme";

interface LyricsDeckProps {
  lyric: LyricLine | null;
  palette: WeChatPalette;
}

export const LyricsDeck: React.FC<LyricsDeckProps> = ({ lyric, palette }) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeSec = frame / fps;

  const isChorus = lyric?.intensity === "chorus" || lyric?.intensity === "drop";
  const isDrop = lyric?.intensity === "drop";

  const progress = lyric
    ? interpolate(timeSec, [lyric.startTime, lyric.endTime], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      })
    : 0;

  const lineLocalFrame = lyric
    ? Math.max(0, frame - Math.round(lyric.startTime * fps))
    : 0;

  const pop = spring({
    frame: lineLocalFrame,
    fps,
    config: { damping: 14, stiffness: 200, mass: 0.7 },
  });

  const lyricScale = interpolate(pop, [0, 1], [0.94, isDrop ? 1.05 : 1]);
  const bars = [0, 1, 2, 3, 4, 5, 6];

  return (
    <div
      style={{
        height: 350,
        flexShrink: 0,
        background: isChorus ? palette.deckChorusBg : palette.deckBg,
        borderTop: `2px solid ${isChorus ? "rgba(255, 82, 102, 0.45)" : palette.deckBorder}`,
        padding: "26px 46px 24px",
        display: "flex",
        flexDirection: "column",
        justifyContent: "space-between",
        fontFamily: WECHAT_FONT_STACK,
        position: "relative",
        overflow: "hidden",
        boxSizing: "border-box",
      }}
    >
      {/* Top label row (mimics WeChat input header turned OS monitor) */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
        }}
      >
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 14,
          }}
        >
          <span
            style={{
              display: "inline-block",
              width: 14,
              height: 14,
              borderRadius: "50%",
              backgroundColor: isChorus ? "#FF4D6A" : "#07C160",
              boxShadow: isChorus ? "0 0 18px #FF4D6A" : "none",
            }}
          />
          <span
            style={{
              fontSize: 28,
              fontWeight: 700,
              letterSpacing: 1.5,
              color: isChorus ? "#FF8A9E" : palette.textMuted,
            }}
          >
            {lyric?.subtext ?? (isChorus ? "🔥 内心 OS 爆发" : "🎵 内心 OS")}
          </span>
        </div>

        {/* Mini beat visualizer */}
        <div style={{ display: "flex", alignItems: "flex-end", gap: 7, height: 34 }}>
          {bars.map((idx) => {
            const amp = lyric
              ? Math.abs(Math.sin(timeSec * (isChorus ? 13 : 6) + idx * 0.9))
              : 0.15;
            const h = Math.round(8 + amp * (isChorus ? 26 : 16));
            return (
              <div
                key={idx}
                style={{
                  width: 7,
                  height: h,
                  borderRadius: 4,
                  backgroundColor: isChorus ? "#FF5C77" : "#07C160",
                  opacity: lyric ? 0.95 : 0.35,
                }}
              />
            );
          })}
        </div>
      </div>

      {/* Main Karaoke Lyric Text */}
      <div
        style={{
          flex: 1,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          textAlign: "center",
          padding: "8px 10px",
          transform:
            Math.abs(lyricScale - 1) > 0.001 ? `scale(${lyricScale})` : undefined,
        }}
      >
        {lyric ? (() => {
          const chars = Array.from(lyric.text);
          const litCount = Math.round(progress * chars.length);
          const litText = chars.slice(0, litCount).join("");
          const unlitText = chars.slice(litCount).join("");

          return (
            <div
              style={{
                fontSize: isChorus ? 56 : 46,
                fontWeight: isChorus ? 900 : 700,
                lineHeight: 1.28,
                letterSpacing: 1,
              }}
            >
              <span
                style={{
                  color: isChorus ? "#FFE45E" : palette.textPrimary,
                  textShadow: isChorus
                    ? "0 4px 24px rgba(255, 77, 106, 0.55)"
                    : "none",
                }}
              >
                {litText}
              </span>
              <span
                style={{
                  color: isChorus
                    ? "rgba(255,255,255,0.3)"
                    : "rgba(128,128,128,0.42)",
                }}
              >
                {unlitText}
              </span>
            </div>
          );
        })() : (
          <div
            style={{
              width: "100%",
              height: 86,
              borderRadius: 16,
              backgroundColor: "rgba(128,128,128,0.12)",
              display: "flex",
              alignItems: "center",
              padding: "0 30px",
              color: palette.textMuted,
              fontSize: 34,
            }}
          >
            按住 说话（表面微笑，内心暴走）
          </div>
        )}
      </div>

      {/* Progress hairline + iOS Home Indicator */}
      <div style={{ display: "flex", flexDirection: "column", alignItems: "center", gap: 18 }}>
        <div
          style={{
            width: "100%",
            height: 6,
            borderRadius: 99,
            backgroundColor: isChorus
              ? "rgba(255,255,255,0.14)"
              : "rgba(128,128,128,0.16)",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${Math.round(progress * 100)}%`,
              height: "100%",
              borderRadius: 99,
              backgroundColor: isChorus ? "#FF5C77" : "#07C160",
            }}
          />
        </div>

        <div
          style={{
            width: 340,
            height: 11,
            borderRadius: 99,
            backgroundColor: isChorus ? "rgba(255,255,255,0.7)" : palette.homeIndicator,
            opacity: 0.85,
          }}
        />
      </div>
    </div>
  );
};
