import type { ThemeMode } from "@chatbeat/shared";

export interface WeChatPalette {
  bg: string;
  headerBg: string;
  headerBorder: string;
  textPrimary: string;
  textSecondary: string;
  textMuted: string;
  selfBubble: string;
  selfText: string;
  otherBubble: string;
  otherText: string;
  dividerText: string;
  redPacketBg: string;
  redPacketOpenedBg: string;
  redPacketFooter: string;
  transferBg: string;
  danger: string;
  deckBg: string;
  deckBorder: string;
  deckChorusBg: string;
  homeIndicator: string;
}

export const WECHAT_THEMES: Record<ThemeMode, WeChatPalette> = {
  light: {
    bg: "#EDEDED",
    headerBg: "#EDEDED",
    headerBorder: "rgba(0, 0, 0, 0.08)",
    textPrimary: "#111111",
    textSecondary: "#575757",
    textMuted: "#8C8C8C",
    selfBubble: "#95EC69",
    selfText: "#111111",
    otherBubble: "#FFFFFF",
    otherText: "#111111",
    dividerText: "#8C8C8C",
    redPacketBg: "#FA9D3B",
    redPacketOpenedBg: "#FCE1C3",
    redPacketFooter: "#FFFFFF",
    transferBg: "#FA9D3B",
    danger: "#FA5151",
    deckBg: "rgba(247, 247, 247, 0.96)",
    deckBorder: "rgba(0, 0, 0, 0.08)",
    deckChorusBg: "linear-gradient(135deg, #1E1014 0%, #3A1019 55%, #1A0E12 100%)",
    homeIndicator: "#111111",
  },
  dark: {
    bg: "#111111",
    headerBg: "#111111",
    headerBorder: "rgba(255, 255, 255, 0.08)",
    textPrimary: "#F2F2F2",
    textSecondary: "#A3A3A3",
    textMuted: "#737373",
    selfBubble: "#28B561",
    selfText: "#09180E",
    otherBubble: "#2C2C2C",
    otherText: "#F2F2F2",
    dividerText: "#737373",
    redPacketBg: "#D6822A",
    redPacketOpenedBg: "#6E4A24",
    redPacketFooter: "#262626",
    transferBg: "#D6822A",
    danger: "#FA5151",
    deckBg: "rgba(26, 26, 28, 0.96)",
    deckBorder: "rgba(255, 255, 255, 0.1)",
    deckChorusBg: "linear-gradient(135deg, #240A10 0%, #4E111E 55%, #1C080D 100%)",
    homeIndicator: "#F2F2F2",
  },
};

export const WECHAT_FONT_STACK =
  '-apple-system, BlinkMacSystemFont, "PingFang SC", "Noto Sans CJK SC", "Hiragino Sans GB", "Microsoft YaHei", sans-serif';
