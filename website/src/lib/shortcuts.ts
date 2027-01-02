export type ShortcutGroupId =
  | "global"
  | "navigation"
  | "episode-player"
  | "episode-tabs"
  | "pages";

export type EpisodeTabId = "timeline" | "music-prompt" | "characters";

export interface ShortcutEntry {
  id: string;
  /**
   * Key display tokens. Use canonical tokens:
   * - "mod" -> ⌘ (Mac) / Ctrl (Win/Linux)
   * - "ctrl" -> ⌃ (Mac) / Ctrl (Win/Linux)
   * - "alt" -> ⌥ (Mac) / Alt (Win/Linux)
   * - "shift" -> ⇧ (Mac) / Shift (Win/Linux)
   * - "backspace" -> ⌫ (Mac) / Backspace (Win/Linux)
   * Combinations are joined by "+" (e.g. "mod+B", "ctrl+shift+1~9").
   * Sequences/alternatives are multiple entries in `keys` with `separator`.
   */
  keys: string[];
  /** "then" for sequences like G -> C; "or" for alternatives like [ / ]; "plus" for combos. */
  separator?: "then" | "or" | "plus";
  desc: string;
}

export interface ShortcutGroup {
  id: ShortcutGroupId;
  title: string;
  items: ShortcutEntry[];
}

export interface GChordItem {
  key: string;
  label: string;
  needsProject?: boolean;
}

export type ShortcutPlatform = "mac" | "windows" | "linux";

export type ShortcutKeyIcon =
  | "command"
  | "control"
  | "option"
  | "shift"
  | "windows"
  | "backspace"
  | "enter"
  | "space"
  | "arrow-left"
  | "arrow-right"
  | "arrow-up"
  | "arrow-down";

export interface ShortcutKeyPart {
  /** Optional vector icon to render for modifier / special keys. */
  icon?: ShortcutKeyIcon;
  /** Accessible / plain-text label for this key part. */
  label: string;
  /** Render both the icon and text label (e.g. Space keycap). */
  showLabelWithIcon?: boolean;
}

export function detectShortcutPlatform(
  platformOverride?: string,
): ShortcutPlatform {
  const raw =
    platformOverride !== undefined
      ? platformOverride
      : typeof navigator === "undefined"
        ? "MacIntel"
        : ((navigator as Navigator & { userAgentData?: { platform?: string } })
            .userAgentData?.platform ??
          navigator.platform ??
          navigator.userAgent ??
          "");

  if (/mac|iphone|ipad|ipod/i.test(raw)) return "mac";
  if (/win/i.test(raw)) return "windows";
  if (/linux|x11|cros/i.test(raw)) return "linux";
  return "windows";
}

export function detectMacOS(): boolean {
  return detectShortcutPlatform() === "mac";
}

const MAC_TOKENS: Record<string, string> = {
  mod: "⌘",
  ctrl: "⌃",
  alt: "⌥",
  meta: "⌘",
  super: "⌘",
  win: "⌘",
  shift: "⇧",
  backspace: "⌫",
  delete: "Del",
  enter: "⏎",
  return: "⏎",
  esc: "Esc",
  escape: "Esc",
  space: "Space",
};

const WIN_TOKENS: Record<string, string> = {
  mod: "Ctrl",
  ctrl: "Ctrl",
  alt: "Alt",
  meta: "Win",
  super: "Win",
  win: "Win",
  shift: "Shift",
  backspace: "Backspace",
  delete: "Del",
  enter: "Enter",
  return: "Enter",
  esc: "Esc",
  escape: "Esc",
  space: "Space",
};

const LINUX_TOKENS: Record<string, string> = {
  ...WIN_TOKENS,
  meta: "Super",
  super: "Super",
  win: "Super",
};

function resolvePlatform(
  platformOrIsMac: ShortcutPlatform | boolean,
): ShortcutPlatform {
  if (typeof platformOrIsMac === "boolean") {
    return platformOrIsMac ? "mac" : "windows";
  }
  return platformOrIsMac;
}

/** Splits a canonical combo token like "mod+shift+Z" into structured visual parts. */
export function parseShortcutToken(
  token: string,
  platform: ShortcutPlatform = detectShortcutPlatform(),
): ShortcutKeyPart[] {
  const rawParts = token === "+" ? ["+"] : token.split("+");
  return rawParts.map((raw) => {
    const part = raw.trim();
    const lower = part.toLowerCase();

    if (lower === "mod") {
      return platform === "mac"
        ? { icon: "command", label: "⌘" }
        : { label: "Ctrl" };
    }
    if (lower === "ctrl") {
      return platform === "mac"
        ? { icon: "control", label: "⌃" }
        : { label: "Ctrl" };
    }
    if (lower === "alt") {
      return platform === "mac"
        ? { icon: "option", label: "⌥" }
        : { label: "Alt" };
    }
    if (lower === "meta" || lower === "super" || lower === "win") {
      if (platform === "mac") return { icon: "command", label: "⌘" };
      if (platform === "windows") return { icon: "windows", label: "Win" };
      return { label: "Super" };
    }
    if (lower === "shift") {
      return {
        icon: "shift",
        label: platform === "mac" ? "⇧" : "Shift",
      };
    }
    if (lower === "backspace") {
      return {
        icon: "backspace",
        label: platform === "mac" ? "⌫" : "Backspace",
      };
    }
    if (lower === "delete" || lower === "del") {
      return { label: "Del" };
    }
    if (lower === "enter" || lower === "return") {
      return {
        icon: "enter",
        label: platform === "mac" ? "⏎" : "Enter",
      };
    }
    if (lower === "esc" || lower === "escape") {
      return { label: "Esc" };
    }
    if (lower === "space") {
      return { icon: "space", label: "Space", showLabelWithIcon: true };
    }
    if (part === "←" || lower === "arrowleft" || lower === "left") {
      return { icon: "arrow-left", label: "←" };
    }
    if (part === "→" || lower === "arrowright" || lower === "right") {
      return { icon: "arrow-right", label: "→" };
    }
    if (part === "↑" || lower === "arrowup" || lower === "up") {
      return { icon: "arrow-up", label: "↑" };
    }
    if (part === "↓" || lower === "arrowdown" || lower === "down") {
      return { icon: "arrow-down", label: "↓" };
    }
    return { label: part };
  });
}

/** Formats a single canonical combo string like "mod+shift+Z" into platform display text. */
export function formatShortcutToken(
  token: string,
  platformOrIsMac: ShortcutPlatform | boolean = detectShortcutPlatform(),
): string {
  const platform = resolvePlatform(platformOrIsMac);
  const map =
    platform === "mac"
      ? MAC_TOKENS
      : platform === "linux"
        ? LINUX_TOKENS
        : WIN_TOKENS;
  const parts = token === "+" ? ["+"] : token.split("+");
  const mapped = parts.map((part) => {
    const lower = part.toLowerCase();
    return map[lower] ?? part;
  });
  if (platform === "mac") {
    let out = "";
    for (let i = 0; i < mapped.length; i += 1) {
      const cur = mapped[i]!;
      const prev = i > 0 ? mapped[i - 1]! : "";
      const prevIsSymbol = prev.length === 1 && "⌘⌃⌥⇧".includes(prev);
      out += i === 0 ? cur : prevIsSymbol ? cur : `+${cur}`;
    }
    return out;
  }
  return mapped.join("+");
}

/** Formats a tooltip string with shortcut suffix, e.g. "收起侧边栏 (⌘B)". */
export function withShortcutTitle(
  label: string,
  shortcut: string,
  platformOrIsMac: ShortcutPlatform | boolean = detectShortcutPlatform(),
): string {
  return `${label} (${formatShortcutToken(shortcut, platformOrIsMac)})`;
}

export const G_CHORD_ITEMS: readonly GChordItem[] = [
  { key: "P", label: "切换项目" },
  { key: "H", label: "全部项目" },
  { key: "C", label: "全局角色库" },
  { key: "M", label: "全局梗图库" },
  { key: "R", label: "项目角色", needsProject: true },
  { key: "E", label: "当前剧集", needsProject: true },
];

export const SHORTCUT_GROUPS: readonly ShortcutGroup[] = [
  {
    id: "global",
    title: "全局与面板",
    items: [
      { id: "command-palette", keys: ["mod+K"], desc: "打开 / 关闭快速操作面板" },
      { id: "help", keys: ["?"], desc: "打开 / 关闭快捷键指南" },
      { id: "esc", keys: ["Esc"], desc: "关闭浮层、弹窗或输入框失焦" },
      { id: "sidebar", keys: ["mod+B"], desc: "折叠 / 展开左侧边栏" },
      {
        id: "studio-theme",
        keys: ["alt+shift+T"],
        desc: "切换工作台浅色 / 深色界面",
      },
    ],
  },
  {
    id: "navigation",
    title: "项目与页面导航",
    items: [
      {
        id: "project-cycle",
        keys: ["[", "]"],
        separator: "or",
        desc: "切换上一 / 下一项目",
      },
      {
        id: "project-jump",
        keys: ["ctrl+shift+1~9"],
        desc: "直达第 1~9 个项目",
      },
      {
        id: "episode-cycle",
        keys: ["alt+[", "alt+]"],
        separator: "or",
        desc: "切换上一 / 下一剧集",
      },
      {
        id: "episode-tabs",
        keys: ["alt+1", "alt+2", "alt+3"],
        separator: "or",
        desc: "切换剧本与时间轴 / 音乐 / 本集角色",
      },
      {
        id: "episode-json-toggle",
        keys: ["alt+4"],
        desc: "展开 / 折叠剧本 JSON 面板",
      },
      {
        id: "go-switcher",
        keys: ["G", "P"],
        separator: "then",
        desc: "打开项目切换器（支持 ↑↓ 选择）",
      },
      {
        id: "go-lobby",
        keys: ["G", "H"],
        separator: "then",
        desc: "跳转：全部项目大厅",
      },
      {
        id: "go-characters",
        keys: ["G", "C"],
        separator: "then",
        desc: "跳转：全局角色库",
      },
      {
        id: "go-memes",
        keys: ["G", "M"],
        separator: "then",
        desc: "跳转：全局梗图库",
      },
      {
        id: "go-project-characters",
        keys: ["G", "R"],
        separator: "then",
        desc: "跳转：当前项目角色",
      },
      {
        id: "go-episode",
        keys: ["G", "E"],
        separator: "then",
        desc: "跳转：当前 / 首集工作台",
      },
    ],
  },
  {
    id: "episode-player",
    title: "剧集预览与播放",
    items: [
      {
        id: "ep-play",
        keys: ["Space"],
        desc: "播放 / 暂停（音乐试听中优先控试听）",
      },
      {
        id: "ep-seek-1s",
        keys: ["←", "→"],
        separator: "or",
        desc: "快退 / 快进 1 秒",
      },
      {
        id: "ep-seek-5s",
        keys: ["shift+←", "shift+→"],
        separator: "or",
        desc: "快退 / 快进 5 秒",
      },
      {
        id: "ep-frame-step",
        keys: [",", "."],
        separator: "or",
        desc: "上一帧 / 下一帧",
      },
      {
        id: "ep-cue-nav",
        keys: ["K", "J"],
        separator: "or",
        desc: "跳转上一条 / 下一条时间轴事件",
      },
      { id: "ep-restart", keys: ["0"], desc: "回到开头 (00:00)" },
      {
        id: "ep-speed",
        keys: ["-", "="],
        separator: "or",
        desc: "降低 / 提高播放倍速",
      },
      { id: "ep-mute", keys: ["M"], desc: "静音 / 取消静音" },
      { id: "ep-sfx", keys: ["S"], desc: "开关微信收发提示音" },
      { id: "ep-wechat-theme", keys: ["T"], desc: "切换微信聊天明暗主题" },
      { id: "ep-phone-frame", keys: ["V"], desc: "循环切换手机边框样式" },
      {
        id: "ep-reset-lyric",
        keys: ["shift+R"],
        desc: "复位字幕位置到默认",
      },
      { id: "ep-export", keys: ["E"], desc: "打开导出视频弹窗" },
      { id: "ep-new-episode", keys: ["shift+N"], desc: "当前项目新建剧集" },
    ],
  },
  {
    id: "episode-tabs",
    title: "剧集编辑面板（按当前 Tab）",
    items: [
      {
        id: "tab-timeline-filter",
        keys: ["1", "2", "3", "4"],
        separator: "or",
        desc: "时间轴：筛选全部 / 气泡 / 特效 / 歌词",
      },
      { id: "tab-timeline-follow", keys: ["F"], desc: "时间轴：恢复自动跟随" },
      { id: "tab-music-upload", keys: ["U"], desc: "音乐：上传音频" },
      { id: "tab-music-refresh", keys: ["R"], desc: "音乐：刷新配乐版本" },
      { id: "tab-music-copy-all", keys: ["C"], desc: "音乐：一键复制完整提示词" },
      {
        id: "tab-music-open-flow",
        keys: ["O"],
        desc: "音乐：复制并跳转 Flow Music 新建",
      },
      {
        id: "tab-music-copy-lyrics",
        keys: ["shift+C"],
        desc: "音乐：仅复制歌词",
      },
      { id: "tab-music-no-audio", keys: ["X"], desc: "音乐：切换为无配乐" },
      {
        id: "tab-music-versions",
        keys: ["1~9"],
        desc: "音乐：切换对应第 1~9 个配乐版本",
      },
      {
        id: "tab-chars-new",
        keys: ["N"],
        desc: "本集角色：新建并加入本集",
      },
      {
        id: "tab-json-apply",
        keys: ["mod+S", "mod+enter"],
        separator: "or",
        desc: "剧本 JSON：应用修改到预览（编辑中可用）",
      },
    ],
  },
  {
    id: "pages",
    title: "项目与角色管理页",
    items: [
      { id: "lobby-new", keys: ["N"], desc: "项目大厅：新建项目" },
      { id: "empty-new", keys: ["N"], desc: "空项目页：新建剧集" },
      {
        id: "chars-new",
        keys: ["N"],
        desc: "全局 / 项目角色页：新建角色",
      },
      { id: "proj-chars-search", keys: ["/"], desc: "项目角色页：聚焦搜索框" },
      {
        id: "proj-chars-filter",
        keys: ["F"],
        desc: "项目角色页：切换全部 / 已关联",
      },
      {
        id: "proj-chars-esc",
        keys: ["Esc"],
        desc: "项目角色搜索框：先清空搜索词，再按失焦",
      },
    ],
  },
];
