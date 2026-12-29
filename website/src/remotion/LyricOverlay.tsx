import React from "react";
import { interpolate, spring } from "remotion";
import type { LyricLine, ThemeMode } from "@chatbeat/shared";

interface LyricOverlayProps {
  lyric: LyricLine | null;
  timeSec: number;
  fps: number;
  bpm: number;
  theme: ThemeMode;
}

interface TextSegment {
  text: string;
  highlighted: boolean;
}

function parseHighlightedText(raw: string): TextSegment[] {
  const segments: TextSegment[] = [];
  const regex = /\*\*([^*]+)\*\*/g;
  let lastIndex = 0;
  let match: RegExpExecArray | null = regex.exec(raw);

  while (match !== null) {
    if (match.index > lastIndex) {
      segments.push({
        text: raw.slice(lastIndex, match.index),
        highlighted: false,
      });
    }
    segments.push({
      text: match[1],
      highlighted: true,
    });
    lastIndex = match.index + match[0].length;
    match = regex.exec(raw);
  }

  if (lastIndex < raw.length) {
    segments.push({
      text: raw.slice(lastIndex),
      highlighted: false,
    });
  }

  return segments.length > 0 ? segments : [{ text: raw, highlighted: false }];
}

export const LyricOverlay: React.FC<LyricOverlayProps> = ({
  lyric,
  timeSec,
  fps,
  bpm,
  theme,
}) => {
  if (!lyric || !lyric.text.trim()) return null;

  const intensity = lyric.intensity ?? "normal";
  const isDrop = intensity === "drop";
  const isChorus = intensity === "chorus";
  const isHighEnergy = isDrop || isChorus;

  const elapsedSec = Math.max(0, timeSec - lyric.startTime);
  const remainingSec = Math.max(0, lyric.endTime - timeSec);
  const elapsedFrames = Math.round(elapsedSec * fps);

  const enterSpring = spring({
    frame: elapsedFrames,
    fps,
    config: {
      damping: isHighEnergy ? 12 : 15,
      stiffness: isHighEnergy ? 240 : 190,
      mass: 0.72,
    },
  });

  const enterScale = interpolate(enterSpring, [0, 1], [0.84, 1]);
  const enterY = interpolate(enterSpring, [0, 1], [24, 0]);
  const fadeOut =
    remainingSec < 0.16 ? Math.max(0, remainingSec / 0.16) : 1;
  const opacity = Math.min(1, enterSpring * 1.4) * fadeOut;

  // Rhythmic BPM kick synced to the beat
  const safeBpm = bpm > 40 ? bpm : 112;
  const beatPhase = ((timeSec * safeBpm) / 60) % 1;
  const beatKick = Math.pow(Math.max(0, 1 - beatPhase * 3.4), 2);
  const beatScaleBoost = isDrop
    ? beatKick * 0.055
    : isChorus
      ? beatKick * 0.04
      : beatKick * 0.018;

  const finalScale = enterScale + beatScaleBoost;

  const segments = parseHighlightedText(lyric.text.trim());
  const fontSize = isDrop ? 56 : isChorus ? 52 : 46;
  const highlightColor = isDrop ? "#4ADE80" : "#FACC15";
  const accentGlow = isDrop
    ? "0 0 28px rgba(74, 222, 128, 0.55), 0 4px 16px rgba(0, 0, 0, 0.9)"
    : isChorus
      ? "0 0 24px rgba(250, 204, 21, 0.45), 0 4px 16px rgba(0, 0, 0, 0.9)"
      : "0 4px 14px rgba(0, 0, 0, 0.88)";

  const scrimBottomAlpha = theme === "light" ? 0.84 : 0.88;
  const scrimMidAlpha = theme === "light" ? 0.58 : 0.62;

  return (
    <div
      style={{
        position: "absolute",
        left: 0,
        right: 0,
        bottom: 216,
        zIndex: 15,
        pointerEvents: "none",
        padding: "64px 44px 28px",
        background: `linear-gradient(to top, rgba(0, 0, 0, ${scrimBottomAlpha}) 0%, rgba(0, 0, 0, ${scrimMidAlpha}) 58%, rgba(0, 0, 0, 0) 100%)`,
        display: "flex",
        flexDirection: "column",
        alignItems: "center",
        justifyContent: "flex-end",
        opacity,
      }}
    >
      <div
        style={{
          transform: `translateY(${enterY.toFixed(2)}px) scale(${finalScale.toFixed(4)})`,
          transformOrigin: "center bottom",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 12,
          maxWidth: "100%",
        }}
      >
        {lyric.subtext?.trim() && (
          <div
            style={{
              padding: "6px 18px",
              borderRadius: 999,
              backgroundColor: isDrop
                ? "rgba(34, 197, 94, 0.24)"
                : isChorus
                  ? "rgba(250, 204, 21, 0.22)"
                  : "rgba(255, 255, 255, 0.14)",
              border: `1.5px solid ${
                isDrop
                  ? "rgba(74, 222, 128, 0.55)"
                  : isChorus
                    ? "rgba(250, 204, 21, 0.5)"
                    : "rgba(255, 255, 255, 0.24)"
              }`,
              color: isDrop
                ? "#BBF7D0"
                : isChorus
                  ? "#FEF08A"
                  : "rgba(255, 255, 255, 0.88)",
              fontSize: 24,
              fontWeight: 700,
              letterSpacing: "0.02em",
              lineHeight: 1.25,
              textShadow: "0 2px 8px rgba(0, 0, 0, 0.7)",
            }}
          >
            {lyric.subtext.trim()}
          </div>
        )}

        <div
          style={{
            textAlign: "center",
            fontSize,
            fontWeight: isHighEnergy ? 900 : 800,
            lineHeight: 1.28,
            letterSpacing: "0.02em",
            color: "#FFFFFF",
            textShadow: accentGlow,
            wordBreak: "break-word",
            fontFamily:
              '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif',
          }}
        >
          {segments.map((seg, idx) =>
            seg.highlighted ? (
              <span
                key={idx}
                style={{
                  color: highlightColor,
                  textShadow: isDrop
                    ? "0 0 32px rgba(74, 222, 128, 0.75), 0 4px 14px rgba(0, 0, 0, 0.95)"
                    : "0 0 28px rgba(250, 204, 21, 0.7), 0 4px 14px rgba(0, 0, 0, 0.95)",
                }}
              >
                {seg.text}
              </span>
            ) : (
              <React.Fragment key={idx}>{seg.text}</React.Fragment>
            ),
          )}
        </div>

        {isHighEnergy && (
          <div
            style={{
              width: Math.round(120 + beatKick * 70),
              height: 6,
              borderRadius: 999,
              background: isDrop
                ? "linear-gradient(90deg, #22C55E, #4ADE80, #FACC15)"
                : "linear-gradient(90deg, #F59E0B, #FACC15, #FEF08A)",
              boxShadow: isDrop
                ? "0 0 18px rgba(74, 222, 128, 0.8)"
                : "0 0 16px rgba(250, 204, 21, 0.7)",
            }}
          />
        )}
      </div>
    </div>
  );
};
