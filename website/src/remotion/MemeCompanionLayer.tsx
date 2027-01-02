import React from "react";
import { Img, interpolate, spring } from "remotion";
import type { ResolvedMemeCue } from "@chatbeat/shared";
import { WECHAT_FONT_STACK } from "./theme";

interface MemeCompanionLayerProps {
  meme: ResolvedMemeCue | null;
  assetBaseUrl: string;
  localFrame: number;
  fps: number;
  timeSec: number;
  bpm: number;
}

function resolveMemeSrc(src: string, assetBaseUrl: string): string {
  if (
    src.startsWith("http") ||
    src.startsWith("/") ||
    src.startsWith("data:") ||
    src.startsWith("blob:")
  ) {
    return src;
  }
  const base = assetBaseUrl.replace(/\/+$/, "");
  return `${base}/${src.replace(/^\/+/, "")}`;
}

/**
 * Renders animated reaction meme/sticker companions in the black space above
 * and/or below the active Strip Stage chat strip (matching ref1 & ref2).
 */
export const MemeCompanionLayer: React.FC<MemeCompanionLayerProps> = ({
  meme,
  assetBaseUrl,
  localFrame,
  fps,
  timeSec,
  bpm,
}) => {
  if (!meme || !meme.src) return null;

  const enter = spring({
    frame: Math.max(0, localFrame),
    fps,
    config:
      meme.motion === "slam"
        ? { damping: 11, stiffness: 320, mass: 0.65 }
        : { damping: 14, stiffness: 250, mass: 0.72 },
  });

  const safeBpm = bpm > 40 ? bpm : 120;
  const beatPhase = ((timeSec * safeBpm) / 60) % 1;
  const beatBounce = Math.pow(Math.max(0, 1 - beatPhase * 3.8), 2);

  const baseScale = Math.max(0.5, Math.min(1.8, meme.scale || 1));
  const opacity = interpolate(localFrame, [0, 3], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });

  const computeTransform = (slotSign: 1 | -1): string => {
    let tx = 0;
    let ty = 0;
    let sc = baseScale;
    let rot = 0;

    switch (meme.motion) {
      case "slam":
        sc *= interpolate(enter, [0, 1], [1.65, 1]) + beatBounce * 0.06;
        rot = slotSign * interpolate(enter, [0, 1], [-10, -2.5]);
        break;
      case "spin-in":
        sc *= interpolate(enter, [0, 1], [0.25, 1]) + beatBounce * 0.04;
        rot = slotSign * interpolate(enter, [0, 1], [-180, 3]);
        break;
      case "wobble":
        sc *= interpolate(enter, [0, 1], [0.7, 1]);
        rot = slotSign * Math.sin(timeSec * 8.5) * 9.5;
        ty = Math.cos(timeSec * 8.5) * 8;
        break;
      case "pulse":
        sc *= interpolate(enter, [0, 1], [0.75, 1]) * (1 + beatBounce * 0.14);
        rot = slotSign * Math.sin(timeSec * 5) * 3.5;
        break;
      case "shake":
        sc *= interpolate(enter, [0, 1], [0.85, 1]) + beatBounce * 0.05;
        tx = Math.sin(localFrame * 3.1) * 14 * slotSign;
        ty = Math.cos(localFrame * 3.7) * 10;
        rot = Math.sin(localFrame * 2.5) * 5.5 * slotSign;
        break;
      case "bounce":
      default:
        sc *= interpolate(enter, [0, 1], [0.55, 1]) + beatBounce * 0.08;
        ty = interpolate(enter, [0, 1], [slotSign * 56, 0]) - beatBounce * 18;
        rot = slotSign * Math.sin(timeSec * 4.2) * 3;
        break;
    }

    return `translate(${tx.toFixed(1)}px, ${ty.toFixed(1)}px) scale(${sc.toFixed(3)}) rotate(${rot.toFixed(2)}deg)`;
  };

  const resolvedSrc = resolveMemeSrc(meme.src, assetBaseUrl);

  const renderCard = (slot: "top" | "bottom", slotSign: 1 | -1) => {
    const isDual = meme.placement === "dual";
    const size = isDual ? 340 : 410;
    const topPos = slot === "top" ? (isDual ? "18.5%" : "22%") : isDual ? "81.5%" : "76.5%";
    const leftOffset = isDual ? (slot === "top" ? "42%" : "58%") : "50%";

    return (
      <div
        key={slot}
        style={{
          position: "absolute",
          top: topPos,
          left: leftOffset,
          transform: `translate(-50%, -50%) ${computeTransform(slotSign)}`,
          opacity,
          zIndex: 14,
          pointerEvents: "none",
          display: "flex",
          flexDirection: "column",
          alignItems: "center",
          gap: 10,
        }}
      >
        <div
          style={{
            width: size,
            height: size,
            borderRadius: 28,
            overflow: "hidden",
            boxShadow:
              "0 22px 54px rgba(0, 0, 0, 0.55), 0 0 0 5px rgba(255, 255, 255, 0.14)",
            backgroundColor: "#FFFFFF",
          }}
        >
          <Img
            src={resolvedSrc}
            style={{
              width: "100%",
              height: "100%",
              objectFit: "cover",
            }}
          />
        </div>
        {meme.caption && (
          <div
            style={{
              fontFamily: WECHAT_FONT_STACK,
              fontSize: 38,
              fontWeight: 900,
              color: "#FFFFFF",
              WebkitTextStroke: "8px #111111",
              paintOrder: "stroke fill",
              textShadow: "0 5px 0 #111111",
              letterSpacing: "0.02em",
              textAlign: "center",
              maxWidth: 560,
            }}
          >
            {meme.caption}
          </div>
        )}
      </div>
    );
  };

  if (meme.placement === "dual") {
    return (
      <>
        {renderCard("top", -1)}
        {renderCard("bottom", 1)}
      </>
    );
  }

  return meme.placement === "top"
    ? renderCard("top", -1)
    : renderCard("bottom", 1);
};
