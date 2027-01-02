import React from "react";
import { WECHAT_FONT_STACK, type WeChatPalette } from "./theme";

interface StatusBarProps {
  timeText?: string;
  battery?: number;
  palette: WeChatPalette;
}

export const StatusBar: React.FC<StatusBarProps> = React.memo(({
  timeText = "02:47",
  battery = 14,
  palette,
}) => {
  const lowBattery = battery <= 20;
  const fillWidth = Math.max(5, Math.min(54, Math.round((battery / 100) * 54)));

  return (
    <div
      style={{
        height: 148,
        padding: "30px 76px 22px",
        display: "flex",
        alignItems: "center",
        justifyContent: "space-between",
        backgroundColor: palette.headerBg,
        color: palette.textPrimary,
        fontFamily: WECHAT_FONT_STACK,
        position: "relative",
        flexShrink: 0,
        boxSizing: "border-box",
      }}
    >
      {/* Time */}
      <div
        style={{
          fontSize: 44,
          fontWeight: 600,
          letterSpacing: -0.5,
          lineHeight: 1,
          minWidth: 140,
        }}
      >
        {timeText}
      </div>

      {/* Dynamic Island pill (iPhone 16 Pro proportions: ~126×37pt at top 11pt) */}
      <div
        style={{
          width: 330,
          height: 96,
          borderRadius: 48,
          backgroundColor: "#000000",
          position: "absolute",
          left: "50%",
          top: 30,
          transform: "translateX(-50%)",
        }}
      />

      {/* Signal + 5G + Battery */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 16,
        }}
      >
        {/* Cellular bars */}
        <svg width="48" height="32" viewBox="0 0 48 32" fill="none">
          <rect x="0" y="20" width="8.5" height="12" rx="2.5" fill={palette.textPrimary} />
          <rect x="13" y="15" width="8.5" height="17" rx="2.5" fill={palette.textPrimary} />
          <rect x="26" y="9" width="8.5" height="23" rx="2.5" fill={palette.textPrimary} />
          <rect
            x="39"
            y="2"
            width="8.5"
            height="30"
            rx="2.5"
            fill={palette.textPrimary}
            opacity="0.3"
          />
        </svg>

        <span style={{ fontSize: 36, fontWeight: 600, lineHeight: 1 }}>5G</span>

        {/* Battery */}
        <div style={{ display: "flex", alignItems: "center", gap: 4 }}>
          <div
            style={{
              width: 70,
              height: 34,
              borderRadius: 10,
              border: `3.5px solid ${lowBattery ? "#FA5151" : palette.textPrimary}`,
              padding: 4,
              display: "flex",
              alignItems: "center",
              boxSizing: "border-box",
            }}
          >
            <div
              style={{
                width: fillWidth,
                height: "100%",
                borderRadius: 4,
                backgroundColor: lowBattery ? "#FA5151" : palette.textPrimary,
              }}
            />
          </div>
          <div
            style={{
              width: 5,
              height: 13,
              borderRadius: "0 3px 3px 0",
              backgroundColor: lowBattery ? "#FA5151" : palette.textPrimary,
            }}
          />
        </div>
      </div>
    </div>
  );
});
