import React from "react";
import { Img } from "remotion";
import type { Participant } from "@chatbeat/shared";
import { WECHAT_FONT_STACK } from "./theme";

interface AvatarProps {
  participant?: Participant;
  assetBaseUrl: string;
  size?: number;
}

export const Avatar: React.FC<AvatarProps> = ({
  participant,
  assetBaseUrl,
  size = 108,
}) => {
  const bg = participant?.avatarColor ?? "#4A90E2";
  const label =
    participant?.avatarText ??
    (participant?.name ? participant.name.slice(0, 1) : "?");

  if (participant?.avatar) {
    const src =
      participant.avatar.startsWith("http") ||
      participant.avatar.startsWith("/") ||
      participant.avatar.startsWith("data:") ||
      participant.avatar.startsWith("blob:")
        ? participant.avatar
        : `${assetBaseUrl}/${participant.avatar}`;
    return (
      <div
        style={{
          width: size,
          height: size,
          borderRadius: 16,
          overflow: "hidden",
          flexShrink: 0,
          backgroundColor: bg,
        }}
      >
        <Img
          src={src}
          style={{ width: "100%", height: "100%", objectFit: "cover" }}
        />
      </div>
    );
  }

  return (
    <div
      style={{
        width: size,
        height: size,
        borderRadius: 16,
        background: `linear-gradient(145deg, ${bg}, ${bg}CC)`,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        color: "#FFFFFF",
        fontSize: Math.round(size * 0.44),
        fontWeight: 700,
        fontFamily: WECHAT_FONT_STACK,
        flexShrink: 0,
        boxShadow: "inset 0 2px 4px rgba(255,255,255,0.22)",
        userSelect: "none",
      }}
    >
      {label}
    </div>
  );
};
