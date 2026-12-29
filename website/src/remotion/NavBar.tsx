import React from "react";
import { useCurrentFrame, useVideoConfig } from "remotion";
import { WECHAT_FONT_STACK, type WeChatPalette } from "./theme";

interface NavBarProps {
  title: string;
  isGroup?: boolean;
  memberCount?: number;
  unreadCount?: number;
  typingLabel?: string | null;
  palette: WeChatPalette;
}

export const NavBar: React.FC<NavBarProps> = ({
  title,
  isGroup,
  memberCount,
  unreadCount,
  typingLabel,
  palette,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();

  const dots = ".".repeat((Math.floor((frame / fps) * 3) % 3) + 1);
  const displayTitle = typingLabel
    ? `${typingLabel.replace(/\.+$/, "")}${dots}`
    : isGroup && memberCount
      ? `${title}(${memberCount})`
      : title;

  return (
    <div
      style={{
        height: 120,
        padding: "0 34px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: palette.headerBg,
        borderBottom: `2px solid ${palette.headerBorder}`,
        fontFamily: WECHAT_FONT_STACK,
        color: palette.textPrimary,
        flexShrink: 0,
        position: "relative",
      }}
    >
      {/* Back arrow + unread badge */}
      <div style={{ display: "flex", alignItems: "center", gap: 10, minWidth: 140 }}>
        <svg width="28" height="44" viewBox="0 0 28 44" fill="none">
          <path
            d="M21 8L7 22L21 36"
            stroke={palette.textPrimary}
            strokeWidth="4.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          />
        </svg>
        {typeof unreadCount === "number" && unreadCount > 0 && (
          <div
            style={{
              backgroundColor: "rgba(128,128,128,0.16)",
              color: palette.textPrimary,
              borderRadius: 999,
              padding: "4px 16px",
              fontSize: 32,
              fontWeight: 500,
              lineHeight: 1.2,
            }}
          >
            {unreadCount > 99 ? "99+" : unreadCount}
          </div>
        )}
      </div>

      {/* Centered title or typing indicator */}
      <div
        style={{
          position: "absolute",
          left: "50%",
          transform: "translateX(-50%)",
          maxWidth: 660,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
          fontSize: 46,
          fontWeight: 600,
          color: typingLabel ? palette.textSecondary : palette.textPrimary,
          letterSpacing: 0.4,
        }}
      >
        {displayTitle}
      </div>

      {/* Right menu (...) */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "flex-end",
          minWidth: 140,
          paddingRight: 8,
        }}
      >
        <svg width="46" height="12" viewBox="0 0 46 12" fill="none">
          <circle cx="6" cy="6" r="4.5" fill={palette.textPrimary} />
          <circle cx="23" cy="6" r="4.5" fill={palette.textPrimary} />
          <circle cx="40" cy="6" r="4.5" fill={palette.textPrimary} />
        </svg>
      </div>
    </div>
  );
};
