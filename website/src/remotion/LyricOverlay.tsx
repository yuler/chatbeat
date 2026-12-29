import React from "react";
import { Easing, interpolate, spring } from "remotion";
import {
  DEFAULT_LYRIC_POSITION,
  type LyricAnimationStyle,
  type LyricLine,
  type LyricPosition,
  type ThemeMode,
} from "@chatbeat/shared";

interface LyricOverlayProps {
  lyric: LyricLine | null;
  style: LyricAnimationStyle;
  timeSec: number;
  fps: number;
  bpm: number;
  theme: ThemeMode;
  position?: LyricPosition;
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

/**
 * Splits parsed text segments into snappy rhythmic chunks for `pop-word` style.
 * Preserves **highlighted** spans and breaks long unspaced CJK strings into
 * 2-4 character visual beats.
 */
function tokenizeForPopWord(segments: TextSegment[]): TextSegment[] {
  const tokens: TextSegment[] = [];

  for (const seg of segments) {
    // Split on spaces or keep punctuation attached to preceding chunk
    const parts = seg.text
      .split(/(\s+|[，。！？、；：,.!?]+)/)
      .filter((p) => p.length > 0);

    const merged: string[] = [];
    for (const part of parts) {
      if (/^\s+$/.test(part)) {
        if (merged.length > 0) {
          merged[merged.length - 1] += " ";
        }
        continue;
      }
      if (/^[，。！？、；：,.!?]+$/.test(part)) {
        if (merged.length > 0) {
          merged[merged.length - 1] += part;
        } else {
          merged.push(part);
        }
        continue;
      }
      merged.push(part);
    }

    for (const chunk of merged) {
      const chars = Array.from(chunk);
      // If it's a long continuous CJK phrase without spaces, split into 2-4 char beats
      const isMostlyAscii = /^[\x20-\x7E]+$/.test(chunk);
      if (!isMostlyAscii && chars.length > 4) {
        const step = chars.length <= 6 ? 3 : chars.length <= 8 ? 4 : 3;
        for (let i = 0; i < chars.length; i += step) {
          const remaining = chars.length - i;
          // Avoid a dangling single character at the end
          if (remaining === 1 && tokens.length > 0) {
            tokens[tokens.length - 1] = {
              text: tokens[tokens.length - 1].text + chars[i],
              highlighted: tokens[tokens.length - 1].highlighted,
            };
          } else {
            tokens.push({
              text: chars.slice(i, i + step).join(""),
              highlighted: seg.highlighted,
            });
          }
        }
      } else {
        tokens.push({ text: chunk, highlighted: seg.highlighted });
      }
    }
  }

  return tokens.length > 0 ? tokens : segments;
}

function hashSign(id: string): number {
  let h = 0;
  for (let i = 0; i < id.length; i++) {
    h = (h * 31 + id.charCodeAt(i)) | 0;
  }
  return h % 2 === 0 ? 1 : -1;
}

const LYRIC_FONT_FAMILY =
  '"PingFang SC", "Hiragino Sans GB", "Microsoft YaHei", "Noto Sans CJK SC", sans-serif';

export const LyricOverlay: React.FC<LyricOverlayProps> = ({
  lyric,
  style,
  timeSec,
  fps,
  bpm,
  theme,
  position,
}) => {
  if (!lyric || !lyric.text.trim()) return null;

  const intensity = lyric.intensity ?? "normal";
  const isDrop = intensity === "drop";
  const isChorus = intensity === "chorus";
  const isHighEnergy = isDrop || isChorus;

  const totalDur = Math.max(0.2, lyric.endTime - lyric.startTime);
  const elapsedSec = Math.max(0, timeSec - lyric.startTime);
  const remainingSec = Math.max(0, lyric.endTime - timeSec);
  const elapsedFrames = Math.max(0, Math.round(elapsedSec * fps));

  // Crisp fast exit over the last 0.12s
  const exitProgress =
    remainingSec < 0.12 ? Math.max(0, remainingSec / 0.12) : 1;
  const exitOpacity = Easing.out(Easing.quad)(exitProgress);
  const exitScale = interpolate(exitProgress, [0, 1], [0.94, 1]);

  // Very subtle rhythmic beat breath (max ~1.6%, never jarring)
  const safeBpm = bpm > 40 ? bpm : 112;
  const beatPhase = ((timeSec * safeBpm) / 60) % 1;
  const beatKick = Math.pow(Math.max(0, 1 - beatPhase * 4.2), 2);
  const beatBreath = isDrop
    ? beatKick * 0.018
    : isChorus
      ? beatKick * 0.012
      : beatKick * 0.006;

  const segments = parseHighlightedText(lyric.text.trim());
  const fontSize = isDrop ? 62 : isChorus ? 56 : 50;
  const highlightColor = isDrop ? "#4ADE80" : "#FFE600";
  const strokeWidth = isDrop ? 12 : 10;

  // Thick dark outline + crisp hard 3D shadow so text pops over light AND dark WeChat feeds
  const baseTextStyle: React.CSSProperties = {
    fontFamily: LYRIC_FONT_FAMILY,
    fontSize,
    fontWeight: 900,
    lineHeight: 1.24,
    letterSpacing: "0.02em",
    color: "#FFFFFF",
    WebkitTextStroke: `${strokeWidth}px #111111`,
    paintOrder: "stroke fill",
    textShadow:
      theme === "dark"
        ? "0 6px 0 rgba(0, 0, 0, 0.95), 0 12px 24px rgba(0, 0, 0, 0.72)"
        : "0 6px 0 rgba(17, 17, 17, 0.92), 0 12px 22px rgba(0, 0, 0, 0.34)",
    wordBreak: "break-word",
    textAlign: "center",
  };

  const renderSegments = (segs: TextSegment[], overrideColor?: string) =>
    segs.map((seg, idx) => (
      <span
        key={idx}
        style={{
          color: overrideColor ?? (seg.highlighted ? highlightColor : "#FFFFFF"),
        }}
      >
        {seg.text}
      </span>
    ));

  // Style-specific entrance & layout
  let content: React.ReactNode = null;

  if (style === "slam") {
    // 1. 重击闪入: high-impact slam from 1.48x -> 1.0x with crisp spring settle
    const slamSpring = spring({
      frame: elapsedFrames,
      fps,
      config: { damping: 13, stiffness: 320, mass: 0.62 },
    });
    const scale =
      interpolate(slamSpring, [0, 1], [1.46, 1]) * exitScale + beatBreath;
    const opacity = Math.min(1, elapsedFrames / 2) * exitOpacity;
    const tilt = interpolate(slamSpring, [0, 1], [-2.4, -0.8]);

    content = (
      <div
        style={{
          opacity,
          transform: `scale(${scale.toFixed(4)}) rotate(${tilt.toFixed(2)}deg)`,
          transformOrigin: "center center",
          maxWidth: "100%",
        }}
      >
        <div style={baseTextStyle}>{renderSegments(segments)}</div>
      </div>
    );
  } else if (style === "double") {
    // 2. 说唱双压 ×2: main pop-in + staggered offset echo layer + rotated ×2 stamp badge
    const mainSpring = spring({
      frame: elapsedFrames,
      fps,
      config: { damping: 14, stiffness: 290, mass: 0.66 },
    });
    const echoFrame = Math.max(0, elapsedFrames - 3);
    const echoSpring = spring({
      frame: echoFrame,
      fps,
      config: { damping: 14, stiffness: 260, mass: 0.7 },
    });
    const badgeFrame = Math.max(0, elapsedFrames - 4);
    const badgeSpring = spring({
      frame: badgeFrame,
      fps,
      config: { damping: 11, stiffness: 340, mass: 0.58 },
    });

    const mainScale =
      interpolate(mainSpring, [0, 1], [0.74, 1]) * exitScale + beatBreath;
    const mainOpacity = Math.min(1, elapsedFrames / 2) * exitOpacity;
    const echoOffsetX = interpolate(echoSpring, [0, 1], [0, 12]);
    const echoOffsetY = interpolate(echoSpring, [0, 1], [0, 10]);
    const echoOpacity =
      interpolate(echoSpring, [0, 0.35, 1], [0, 0.68, 0.34], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      }) * exitOpacity;
    const badgeScale = interpolate(badgeSpring, [0, 1], [1.9, 1]);
    const badgeOpacity =
      (elapsedFrames >= 4 ? Math.min(1, (elapsedFrames - 3) / 2) : 0) *
      exitOpacity;
    const accentBg = isDrop ? "#22C55E" : "#FFE600";
    const accentText = "#111111";

    content = (
      <div
        style={{
          position: "relative",
          display: "inline-flex",
          alignItems: "center",
          justifyContent: "center",
          maxWidth: "100%",
          transform: `scale(${mainScale.toFixed(4)})`,
          transformOrigin: "center center",
        }}
      >
        {/* Staggered double-track echo behind main lyric */}
        <div
          aria-hidden="true"
          style={{
            ...baseTextStyle,
            position: "absolute",
            inset: 0,
            opacity: echoOpacity,
            transform: `translate(${echoOffsetX.toFixed(1)}px, ${echoOffsetY.toFixed(1)}px)`,
            WebkitTextStroke: `${strokeWidth}px ${accentBg}`,
            textShadow: "none",
            pointerEvents: "none",
          }}
        >
          {renderSegments(segments, accentBg)}
        </div>

        {/* Main lyric */}
        <div style={{ ...baseTextStyle, position: "relative", opacity: mainOpacity }}>
          {renderSegments(segments)}
        </div>

        {/* ×2 kinetic rap stamp */}
        <div
          style={{
            position: "absolute",
            top: -34,
            right: -24,
            opacity: badgeOpacity,
            transform: `scale(${badgeScale.toFixed(3)}) rotate(-9deg)`,
            padding: "4px 16px",
            borderRadius: 12,
            backgroundColor: accentBg,
            color: accentText,
            border: "4px solid #111111",
            boxShadow: "4px 5px 0 #111111",
            fontFamily: LYRIC_FONT_FAMILY,
            fontSize: 30,
            fontWeight: 900,
            lineHeight: 1.1,
            letterSpacing: "0.02em",
          }}
        >
          ×2
        </div>
      </div>
    );
  } else if (style === "pop-word") {
    // 3. 逐词快闪: rhythmic chunk-by-chunk pop-in synced to the line pacing
    const tokens = tokenizeForPopWord(segments);
    const maxSpreadFrames = Math.max(
      1,
      Math.min(Math.round(fps * 0.48), Math.round(totalDur * fps * 0.52)),
    );
    const stepFrames =
      tokens.length > 1
        ? Math.max(2, Math.floor(maxSpreadFrames / (tokens.length - 1)))
        : 0;

    content = (
      <div
        style={{
          ...baseTextStyle,
          display: "flex",
          flexWrap: "wrap",
          justifyContent: "center",
          alignItems: "baseline",
          columnGap: 6,
          rowGap: 4,
          opacity: exitOpacity,
          transform: `scale(${(exitScale + beatBreath).toFixed(4)})`,
          maxWidth: "100%",
        }}
      >
        {tokens.map((tok, idx) => {
          const localFrame = elapsedFrames - idx * stepFrames;
          const visible = localFrame >= 0;
          const p = visible
            ? spring({
                frame: localFrame,
                fps,
                config: { damping: 14, stiffness: 320, mass: 0.55 },
              })
            : 0;
          const tokScale = visible ? interpolate(p, [0, 1], [0.58, 1]) : 0.58;
          const tokY = visible ? interpolate(p, [0, 1], [16, 0]) : 16;
          const tokOpacity = visible ? Math.min(1, localFrame / 2) : 0;

          return (
            <span
              key={idx}
              style={{
                display: "inline-block",
                color: tok.highlighted ? highlightColor : "#FFFFFF",
                opacity: tokOpacity,
                transform: `translateY(${tokY.toFixed(1)}px) scale(${tokScale.toFixed(3)})`,
                transformOrigin: "center bottom",
              }}
            >
              {tok.text}
            </span>
          );
        })}
      </div>
    );
  } else {
    // 4. 斜切滑入 (kinetic-slide): snappy angled horizontal whip-in + brake settle
    const dir = hashSign(lyric.id);
    const slideSpring = spring({
      frame: elapsedFrames,
      fps,
      config: { damping: 16, stiffness: 280, mass: 0.68 },
    });
    const tx = interpolate(slideSpring, [0, 1], [dir * 220, 0]);
    const skewX = interpolate(slideSpring, [0, 1], [-dir * 14, 0]);
    const opacity = Math.min(1, elapsedFrames / 3) * exitOpacity;
    const scale = exitScale + beatBreath;

    content = (
      <div
        style={{
          opacity,
          transform: `translateX(${tx.toFixed(1)}px) skewX(${skewX.toFixed(2)}deg) scale(${scale.toFixed(4)})`,
          transformOrigin: "center center",
          maxWidth: "100%",
        }}
      >
        <div style={baseTextStyle}>{renderSegments(segments)}</div>
      </div>
    );
  }

  // Positionable floating subtitle anchor (defaults to lower chat area { x: 50, y: 78 })
  const posX = Math.max(15, Math.min(85, position?.x ?? DEFAULT_LYRIC_POSITION.x));
  const posY = Math.max(16, Math.min(86, position?.y ?? DEFAULT_LYRIC_POSITION.y));
  const maxBoxWidthPct = Math.max(40, Math.min(92, Math.min(posX, 100 - posX) * 2 - 4));

  return (
    <div
      style={{
        position: "absolute",
        left: `${posX}%`,
        top: `${posY}%`,
        transform: "translate(-50%, -50%)",
        width: `${maxBoxWidthPct}%`,
        zIndex: 18,
        pointerEvents: "none",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
      }}
    >
      {content}
    </div>
  );
};
