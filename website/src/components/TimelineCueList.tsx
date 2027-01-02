import {
  FEATURED_CAMERA_EFFECTS,
  FEATURED_LYRIC_STYLES,
  FEATURED_SCENE_TRANSITIONS,
  FEATURED_STRIP_MOTIONS,
  FEATURED_STRIP_VFX,
  formatSec,
  normalizeCameraEffectType,
  type CameraEffect,
  type ChatMessage,
  type ChatScene,
  type DirectedMessageCue,
  type EpisodeScript,
  type FeaturedCameraEffectType,
  type FeaturedStripMotionPreset,
  type FeaturedStripVfxBackdrop,
  type LyricAnimationStyle,
  type LyricLine,
  type LyricStyle,
  type MemeAsset,
  type Participant,
  type ResolvedSceneTransition,
  type SceneTransition,
  type StageMode,
  type StripMotionPreset,
  type StripVfxBackdrop,
} from "@chatbeat/shared";
import {
  Clapperboard,
  Info,
  Music,
  Settings2,
  Shuffle,
  Sparkles,
} from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { CharacterAvatar } from "@/components/CharacterAvatar";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { ShortcutKbd } from "@/components/ui/kbd";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  CUE_FILTER_OPTIONS,
  EFFECT_LABELS,
  LYRIC_STYLE_LABELS,
  STRIP_MOTION_LABELS,
  STRIP_VFX_LABELS,
  TRANSITION_LABELS,
  type CueFilter,
  type CueItem,
  type TimelineGroup,
} from "@/lib/timelineCues";
import { cn } from "@/lib/utils";

function useIsPhoneLayout(): boolean {
  const [phone, setPhone] = useState(() =>
    typeof window !== "undefined"
      ? window.matchMedia("(max-width: 767px)").matches
      : false,
  );
  useEffect(() => {
    const media = window.matchMedia("(max-width: 767px)");
    const sync = () => setPhone(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, []);
  return phone;
}

function resolveParticipantAvatarSrc(
  participant: Participant | undefined,
  episodeBaseUrl: string,
): string | null {
  if (!participant?.avatar) return null;
  const raw = participant.avatar;
  if (
    raw.startsWith("http") ||
    raw.startsWith("/") ||
    raw.startsWith("data:") ||
    raw.startsWith("blob:")
  ) {
    return raw;
  }
  return `${episodeBaseUrl}/${raw}`;
}

interface TimelineCueListProps {
  script: EpisodeScript;
  groups: TimelineGroup[];
  cues: CueItem[];
  cueFilter: CueFilter;
  onCueFilterChange: (filter: CueFilter) => void;
  autoFollow: boolean;
  activePlaybackCueIdx: number;
  cueListRef: RefObject<HTMLDivElement | null>;
  cueItemRefs: RefObject<Map<string, HTMLDivElement>>;
  onUserScroll: () => void;
  onSeekCue: (time: number) => void;
  onSelectCue?: (cue: CueItem) => void;
  onSelectScene?: (group: TimelineGroup) => void;
  resolvedParticipants: Record<string, Participant>;
  episodeBaseUrl: string;
  activeStageMode: StageMode;
  firstSceneId: string | null;
  resolvedTransitions: Record<string, ResolvedSceneTransition>;
  resolvedLyricStyles: Record<string, LyricAnimationStyle>;
  directedMessageMap: Record<string, DirectedMessageCue>;
  memes: MemeAsset[];
  onChangeSceneTransition: (sceneId: string, next: SceneTransition) => void;
  onRerollSceneTransition: (sceneId: string) => void;
  onUpdateMessageStripConfig: (
    sceneId: string,
    messageId: string,
    patch: Partial<Pick<ChatMessage, "motion" | "vfx" | "meme">>,
    notice: string,
  ) => void;
  onChangeEffectType: (effectId: string, next: FeaturedCameraEffectType) => void;
  onChangeLyricStyle: (lyricId: string, next: LyricStyle) => void;
  onOpenMemesLibrary?: () => void;
}

export function TimelineCueList({
  script,
  groups,
  cues,
  cueFilter,
  onCueFilterChange,
  autoFollow,
  activePlaybackCueIdx,
  cueListRef,
  cueItemRefs,
  onUserScroll,
  onSeekCue,
  onSelectCue,
  onSelectScene,
  resolvedParticipants,
  episodeBaseUrl,
  activeStageMode,
  firstSceneId,
  resolvedTransitions,
  resolvedLyricStyles,
  directedMessageMap,
  memes,
  onChangeSceneTransition,
  onRerollSceneTransition,
  onUpdateMessageStripConfig,
  onChangeEffectType,
  onChangeLyricStyle,
  onOpenMemesLibrary,
}: TimelineCueListProps) {
  const phoneLayout = useIsPhoneLayout();
  const [adjustKey, setAdjustKey] = useState<string | null>(null);
  const cueIndexByKey = new Map(cues.map((cue, idx) => [cue.key, idx]));
  const adjustCue = cues.find((cue) => cue.key === adjustKey) ?? null;

  return (
    <div className="flex min-h-0 w-full flex-1 flex-col gap-3 overflow-hidden">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border border-border bg-card px-3.5 py-3">
        <div className="min-w-0 flex-1">
          <div className="text-xs font-semibold text-foreground">事件时间轴</div>
          <div className="mt-0.5 text-[11px] text-muted-foreground">
            当前筛选：{cues.length} 个时间点 · 按场景分组 · 点击任意条目可跳转预览
            {autoFollow ? " · 已自动跟随播放" : " · 已暂停自动跟随"}
          </div>
        </div>

        <Select
          value={cueFilter}
          items={CUE_FILTER_OPTIONS}
          onValueChange={(value) => {
            if (value) onCueFilterChange(value as CueFilter);
          }}
        >
          <SelectTrigger
            aria-label="筛选时间轴事件"
            title="筛选时间轴事件 (1~4)"
            className="min-w-28"
          >
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="end">
            {CUE_FILTER_OPTIONS.map((option, idx) => (
              <SelectItem key={option.value} value={option.value}>
                <span className="inline-flex items-center gap-1.5">
                  <ShortcutKbd keys={String(idx + 1)} />
                  <span>{option.label}</span>
                </span>
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div
        ref={cueListRef}
        onWheel={onUserScroll}
        onTouchMove={onUserScroll}
        className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto pr-1"
      >
        {groups.map((group, groupIndex) => {
          const scene = script.scenes.find((item) => item.id === group.sceneId);
          return (
            <section key={group.sceneId} className="flex flex-col gap-1.5">
              <SceneGroupHeader
                group={group}
                groupIndex={groupIndex}
                scene={scene}
                firstSceneId={firstSceneId}
                resolvedTransitions={resolvedTransitions}
                onSeek={() => {
                  onSeekCue(group.startTime);
                  onSelectScene?.(group);
                }}
                onChangeSceneTransition={onChangeSceneTransition}
                onRerollSceneTransition={onRerollSceneTransition}
              />
              {group.cues.map((cue) => {
                const idx = cueIndexByKey.get(cue.key) ?? 0;
                const prevCue = idx > 0 ? cues[idx - 1] : null;
                return (
                  <CueRow
                    key={cue.key}
                    cue={cue}
                    idx={idx}
                    prevCue={prevCue}
                    isHighlighted={idx === activePlaybackCueIdx}
                    isPassed={
                      activePlaybackCueIdx >= 0 && idx < activePlaybackCueIdx
                    }
                    expanded={!phoneLayout && adjustKey === cue.key}
                    cueItemRefs={cueItemRefs}
                    script={script}
                    resolvedParticipants={resolvedParticipants}
                    episodeBaseUrl={episodeBaseUrl}
                    activeStageMode={activeStageMode}
                    resolvedLyricStyles={resolvedLyricStyles}
                    directedMessageMap={directedMessageMap}
                    memes={memes}
                    onSeek={() => {
                      onSeekCue(cue.time);
                      onSelectCue?.(cue);
                    }}
                    onToggleAdjust={() =>
                      setAdjustKey((prev) => (prev === cue.key ? null : cue.key))
                    }
                    onUpdateMessageStripConfig={onUpdateMessageStripConfig}
                    onChangeEffectType={onChangeEffectType}
                    onChangeLyricStyle={onChangeLyricStyle}
                    onOpenMemesLibrary={onOpenMemesLibrary}
                  />
                );
              })}
            </section>
          );
        })}
      </div>

      {phoneLayout && adjustCue ? (
        <Dialog
          open
          onOpenChange={(open) => {
            if (!open) setAdjustKey(null);
          }}
        >
          <DialogContent className="top-auto bottom-0 left-0 max-w-none translate-x-0 translate-y-0 rounded-b-none rounded-t-xl">
            <DialogHeader>
              <DialogTitle>调整这一条</DialogTitle>
            </DialogHeader>
            <div className="mt-3">
              <CueAdjustFields
                cue={adjustCue}
                script={script}
                activeStageMode={activeStageMode}
                resolvedLyricStyles={resolvedLyricStyles}
                directedMessageMap={directedMessageMap}
                memes={memes}
                onUpdateMessageStripConfig={onUpdateMessageStripConfig}
                onChangeEffectType={onChangeEffectType}
                onChangeLyricStyle={onChangeLyricStyle}
                onOpenMemesLibrary={onOpenMemesLibrary}
              />
            </div>
          </DialogContent>
        </Dialog>
      ) : null}
    </div>
  );
}

function SceneGroupHeader({
  group,
  groupIndex,
  scene,
  firstSceneId,
  resolvedTransitions,
  onSeek,
  onChangeSceneTransition,
  onRerollSceneTransition,
}: {
  group: TimelineGroup;
  groupIndex: number;
  scene: ChatScene | undefined;
  firstSceneId: string | null;
  resolvedTransitions: Record<string, ResolvedSceneTransition>;
  onSeek: () => void;
  onChangeSceneTransition: (sceneId: string, next: SceneTransition) => void;
  onRerollSceneTransition: (sceneId: string) => void;
}) {
  const isFirstScene = scene?.id === firstSceneId;
  const sceneTransitionValue: SceneTransition = scene?.transition ?? "random";
  const sceneResolvedStyle = scene
    ? (resolvedTransitions[scene.id] ?? "slide-left")
    : undefined;
  const isLegacySceneTransition =
    sceneTransitionValue === "flip" ||
    sceneTransitionValue === "zoom-in" ||
    sceneTransitionValue === "slide-right" ||
    sceneTransitionValue === "fade";
  const sceneTransitionOptions: Array<{ value: SceneTransition; label: string }> =
    scene && !isFirstScene
      ? [
          {
            value: "random",
            label: `随机 (${sceneResolvedStyle ? TRANSITION_LABELS[sceneResolvedStyle] : ""})`,
          },
          ...FEATURED_SCENE_TRANSITIONS.map((mode) => ({
            value: mode,
            label: TRANSITION_LABELS[mode],
          })),
          ...(isLegacySceneTransition
            ? [
                {
                  value: sceneTransitionValue,
                  label: TRANSITION_LABELS[sceneTransitionValue],
                },
              ]
            : []),
          { value: "none", label: TRANSITION_LABELS.none },
        ]
      : [];

  return (
    <div className="sticky top-0 z-10 flex flex-wrap items-center gap-2 rounded-md border border-border bg-background/95 px-2.5 py-1.5 backdrop-blur-sm">
      <button
        type="button"
        onClick={onSeek}
        className="flex min-w-0 flex-1 cursor-pointer items-center gap-2 text-left"
      >
        <Clapperboard className="size-3.5 shrink-0 text-muted-foreground" />
        <span className="truncate text-xs font-semibold text-foreground">
          场景 {groupIndex + 1} · {group.title}
        </span>
        <span className="shrink-0 font-mono-tabular text-[11px] text-muted-foreground">
          {formatSec(group.startTime)}
        </span>
        <span className="shrink-0 text-[11px] text-muted-foreground">
          {group.cues.length} 条
        </span>
      </button>
      {scene && !isFirstScene ? (
        <div
          className="flex shrink-0 items-center gap-1"
          onClick={(event) => event.stopPropagation()}
          onKeyDown={(event) => event.stopPropagation()}
        >
          <Select
            value={sceneTransitionValue}
            items={sceneTransitionOptions}
            onValueChange={(value) => {
              if (value) onChangeSceneTransition(scene.id, value as SceneTransition);
            }}
          >
            <SelectTrigger size="sm" aria-label="选择场景切换风格">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="end">
              {sceneTransitionOptions.map((option) => (
                <SelectItem key={option.value} value={option.value}>
                  {option.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {sceneTransitionValue === "random" ? (
            <button
              type="button"
              title="重新随机切换风格"
              onClick={() => onRerollSceneTransition(scene.id)}
              className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded border border-input bg-background text-muted-foreground transition-colors hover:bg-accent hover:text-foreground"
            >
              <Shuffle className="size-3" />
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}

function CueRow({
  cue,
  idx,
  prevCue,
  isHighlighted,
  isPassed,
  expanded,
  cueItemRefs,
  script,
  resolvedParticipants,
  episodeBaseUrl,
  activeStageMode,
  resolvedLyricStyles,
  directedMessageMap,
  memes,
  onSeek,
  onToggleAdjust,
  onUpdateMessageStripConfig,
  onChangeEffectType,
  onChangeLyricStyle,
  onOpenMemesLibrary,
}: {
  cue: CueItem;
  idx: number;
  prevCue: CueItem | null;
  isHighlighted: boolean;
  isPassed: boolean;
  expanded: boolean;
  cueItemRefs: RefObject<Map<string, HTMLDivElement>>;
  script: EpisodeScript;
  resolvedParticipants: Record<string, Participant>;
  episodeBaseUrl: string;
  activeStageMode: StageMode;
  resolvedLyricStyles: Record<string, LyricAnimationStyle>;
  directedMessageMap: Record<string, DirectedMessageCue>;
  memes: MemeAsset[];
  onSeek: () => void;
  onToggleAdjust: () => void;
  onUpdateMessageStripConfig: TimelineCueListProps["onUpdateMessageStripConfig"];
  onChangeEffectType: TimelineCueListProps["onChangeEffectType"];
  onChangeLyricStyle: TimelineCueListProps["onChangeLyricStyle"];
  onOpenMemesLibrary?: TimelineCueListProps["onOpenMemesLibrary"];
}) {
  const sender =
    cue.kind === "message" && cue.senderId
      ? resolvedParticipants[cue.senderId]
      : undefined;
  const isConsecutiveSameSender = Boolean(
    cue.kind === "message" &&
      cue.senderId &&
      prevCue &&
      prevCue.kind === "message" &&
      prevCue.senderId === cue.senderId &&
      prevCue.sceneId === cue.sceneId,
  );
  const msgObj =
    cue.kind === "message" && cue.sceneId
      ? script.scenes
          .find((scene) => scene.id === cue.sceneId)
          ?.messages.find((message) => message.id === cue.targetId)
      : undefined;
  const lyricId = cue.kind === "lyric" ? cue.targetId : cue.pairedLyricId;
  const lyricObj = lyricId
    ? script.lyrics.find((lyric) => lyric.id === lyricId)
    : undefined;
  const effectObj =
    cue.kind === "effect"
      ? script.effects?.find((effect) => effect.id === cue.targetId)
      : undefined;
  const tags = collectOverrideTags({
    cue,
    msgObj,
    lyricObj,
    effectObj,
    memes,
    resolvedLyricStyles,
  });
  const canAdjustStrip =
    activeStageMode === "strip" &&
    cue.kind === "message" &&
    Boolean(msgObj) &&
    msgObj?.type !== "time-divider";
  const canAdjust = Boolean(canAdjustStrip || lyricObj || effectObj);

  return (
    <div
      ref={(el) => {
        if (el) cueItemRefs.current?.set(cue.key, el);
        else cueItemRefs.current?.delete(cue.key);
      }}
      className="flex flex-col gap-1.5"
    >
      <div
        role="button"
        tabIndex={0}
        onClick={onSeek}
        onKeyDown={(event) => {
          if (event.key === "Enter") {
            event.preventDefault();
            onSeek();
          }
        }}
        className={cn(
          "flex w-full cursor-pointer items-start gap-2 rounded-md border px-2.5 py-2 text-left text-xs transition-colors max-md:flex-wrap",
          isHighlighted
            ? "border-foreground bg-accent font-medium text-foreground shadow-xs"
            : isPassed
              ? "border-border/70 bg-card/60 text-muted-foreground hover:bg-muted/70 hover:text-foreground"
              : "border-border bg-card text-foreground/90 hover:bg-muted/70",
        )}
      >
        <div className="flex w-[92px] shrink-0 items-center gap-1.5 pt-0.5 max-md:w-auto max-md:max-w-[42%]">
          {cue.kind === "message" && cue.senderId ? (
            isConsecutiveSameSender ? (
              <span aria-hidden="true" className="h-6 w-full" />
            ) : (
              <>
                <CharacterAvatar
                  previewSrc={resolveParticipantAvatarSrc(sender, episodeBaseUrl)}
                  fallbackName={sender?.name ?? cue.senderId}
                  fallbackColor={sender?.avatarColor}
                  fallbackText={sender?.avatarText}
                  size="sm"
                  className="size-6 rounded-full text-[10px]"
                />
                <span
                  className="truncate text-[11px] font-medium"
                  title={sender?.name ?? cue.senderId}
                >
                  {sender?.name ?? cue.senderId}
                </span>
              </>
            )
          ) : (
            <>
              <span
                title={
                  cue.kind === "effect"
                    ? "特效"
                    : cue.kind === "lyric"
                      ? "歌词"
                      : "系统"
                }
                className={cn(
                  "flex size-6 shrink-0 items-center justify-center rounded-full",
                  cue.kind === "effect"
                    ? "bg-amber-500/15 text-amber-600 dark:text-amber-400"
                    : cue.kind === "lyric"
                      ? "bg-violet-500/15 text-violet-600 dark:text-violet-400"
                      : "bg-muted text-muted-foreground",
                )}
              >
                {cue.kind === "effect" ? (
                  <Sparkles className="size-3.5" />
                ) : cue.kind === "lyric" ? (
                  <Music className="size-3.5" />
                ) : (
                  <Info className="size-3.5" />
                )}
              </span>
              <span className="truncate text-[11px] font-medium text-muted-foreground">
                {cue.kind === "effect"
                  ? "特效"
                  : cue.kind === "lyric"
                    ? "歌词"
                    : "系统"}
              </span>
            </>
          )}
        </div>

        <span className="w-8 shrink-0 pt-0.5 font-mono-tabular text-[11px] text-muted-foreground">
          #{idx + 1}
        </span>

        <div className="min-w-0 flex-1 max-md:order-last max-md:basis-full">
          <div className="line-clamp-2 break-words leading-snug max-md:line-clamp-none">
            {cue.label}
          </div>
          {tags.length > 0 ? (
            <div className="mt-1 flex flex-wrap gap-1">
              {tags.map((tag) => (
                <span
                  key={tag}
                  className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground"
                >
                  {tag}
                </span>
              ))}
            </div>
          ) : null}
        </div>

        <span
          className={cn(
            "shrink-0 pt-0.5 font-mono-tabular text-[11px]",
            isHighlighted
              ? "font-semibold text-foreground"
              : "text-muted-foreground",
          )}
        >
          {formatSec(cue.time)}
        </span>

        {canAdjust ? (
          <Button
            type="button"
            variant={expanded ? "secondary" : "ghost"}
            size="xs"
            className="shrink-0"
            onClick={(event) => {
              event.stopPropagation();
              onToggleAdjust();
            }}
          >
            <Settings2 className="size-3" />
            调整
          </Button>
        ) : null}
      </div>

      {expanded ? (
        <div
          className="rounded-md border border-border bg-muted/40 px-3 py-2"
          onClick={(event) => event.stopPropagation()}
        >
          <CueAdjustFields
            cue={cue}
            script={script}
            activeStageMode={activeStageMode}
            resolvedLyricStyles={resolvedLyricStyles}
            directedMessageMap={directedMessageMap}
            memes={memes}
            onUpdateMessageStripConfig={onUpdateMessageStripConfig}
            onChangeEffectType={onChangeEffectType}
            onChangeLyricStyle={onChangeLyricStyle}
            onOpenMemesLibrary={onOpenMemesLibrary}
          />
        </div>
      ) : null}
    </div>
  );
}

function collectOverrideTags({
  cue,
  msgObj,
  lyricObj,
  effectObj,
  memes,
  resolvedLyricStyles,
}: {
  cue: CueItem;
  msgObj: ChatMessage | undefined;
  lyricObj: LyricLine | undefined;
  effectObj: CameraEffect | undefined;
  memes: MemeAsset[];
  resolvedLyricStyles: Record<string, LyricAnimationStyle>;
}): string[] {
  const tags: string[] = [];
  if (cue.pairedLyricId) tags.push("词曲同句");
  if (msgObj?.motion && msgObj.motion !== "auto") {
    tags.push(`动效 ${STRIP_MOTION_LABELS[msgObj.motion]}`);
  }
  if (msgObj?.vfx && msgObj.vfx !== "auto") {
    tags.push(`氛围 ${STRIP_VFX_LABELS[msgObj.vfx]}`);
  }
  if (msgObj?.meme?.id) {
    tags.push(
      msgObj.meme.id === "none"
        ? "无梗图"
        : `梗图 ${memes.find((meme) => meme.id === msgObj.meme?.id)?.name ?? msgObj.meme.id}`,
    );
  }
  if (lyricObj?.style && lyricObj.style !== "auto") {
    tags.push(`歌词 ${LYRIC_STYLE_LABELS[lyricObj.style]}`);
  } else if (lyricObj && resolvedLyricStyles[lyricObj.id] && cue.kind === "lyric") {
    // Auto lyric style stays quiet; manual overrides are the ones worth scanning.
  }
  if (effectObj) {
    tags.push(EFFECT_LABELS[normalizeCameraEffectType(effectObj.type)]);
  }
  return tags;
}

function CueAdjustFields({
  cue,
  script,
  activeStageMode,
  resolvedLyricStyles,
  directedMessageMap,
  memes,
  onUpdateMessageStripConfig,
  onChangeEffectType,
  onChangeLyricStyle,
  onOpenMemesLibrary,
}: {
  cue: CueItem;
  script: EpisodeScript;
  activeStageMode: StageMode;
  resolvedLyricStyles: Record<string, LyricAnimationStyle>;
  directedMessageMap: Record<string, DirectedMessageCue>;
  memes: MemeAsset[];
  onUpdateMessageStripConfig: TimelineCueListProps["onUpdateMessageStripConfig"];
  onChangeEffectType: TimelineCueListProps["onChangeEffectType"];
  onChangeLyricStyle: TimelineCueListProps["onChangeLyricStyle"];
  onOpenMemesLibrary?: TimelineCueListProps["onOpenMemesLibrary"];
}) {
  const msgObj =
    cue.kind === "message" && cue.sceneId
      ? script.scenes
          .find((scene) => scene.id === cue.sceneId)
          ?.messages.find((message) => message.id === cue.targetId)
      : undefined;
  const directedMsg =
    cue.kind === "message" && cue.sceneId
      ? directedMessageMap[`${cue.sceneId}:${cue.targetId}`]
      : undefined;
  const lyricId = cue.kind === "lyric" ? cue.targetId : cue.pairedLyricId;
  const lyricObj = lyricId
    ? script.lyrics.find((lyric) => lyric.id === lyricId)
    : undefined;
  const lyricStyleValue: LyricStyle = lyricObj?.style ?? "auto";
  const lyricResolvedStyle = lyricObj
    ? (resolvedLyricStyles[lyricObj.id] ?? "slam")
    : undefined;
  const effectObj =
    cue.kind === "effect"
      ? script.effects?.find((effect) => effect.id === cue.targetId)
      : undefined;
  const effectTypeOptions = FEATURED_CAMERA_EFFECTS.map((efType) => ({
    value: efType,
    label: EFFECT_LABELS[efType],
  }));

  return (
    <div className="flex flex-col gap-2">
      {activeStageMode === "strip" &&
      cue.kind === "message" &&
      cue.sceneId &&
      msgObj &&
      msgObj.type !== "time-divider" ? (
        <div className="flex flex-wrap items-center gap-2">
          <Select
            value={msgObj.motion ?? "auto"}
            items={[
              {
                value: "auto",
                label: `动效:自动(${directedMsg ? STRIP_MOTION_LABELS[directedMsg.motion] : ""})`,
              },
              ...FEATURED_STRIP_MOTIONS.map((motion) => ({
                value: motion,
                label: STRIP_MOTION_LABELS[motion],
              })),
            ]}
            onValueChange={(value) => {
              if (value && cue.sceneId) {
                const nextMotion = value as StripMotionPreset;
                onUpdateMessageStripConfig(
                  cue.sceneId,
                  msgObj.id,
                  { motion: nextMotion },
                  `气泡动效已设为：${STRIP_MOTION_LABELS[nextMotion]}`,
                );
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="选择气泡动效">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="auto">
                动效:自动(
                {directedMsg ? STRIP_MOTION_LABELS[directedMsg.motion] : ""})
              </SelectItem>
              {FEATURED_STRIP_MOTIONS.map((motion: FeaturedStripMotionPreset) => (
                <SelectItem key={motion} value={motion}>
                  {STRIP_MOTION_LABELS[motion]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={msgObj.vfx ?? "auto"}
            items={[
              {
                value: "auto",
                label: `氛围:自动(${directedMsg ? STRIP_VFX_LABELS[directedMsg.vfx] : "黑底"})`,
              },
              ...FEATURED_STRIP_VFX.map((vfx) => ({
                value: vfx,
                label: STRIP_VFX_LABELS[vfx],
              })),
            ]}
            onValueChange={(value) => {
              if (value && cue.sceneId) {
                const nextVfx = value as StripVfxBackdrop;
                onUpdateMessageStripConfig(
                  cue.sceneId,
                  msgObj.id,
                  { vfx: nextVfx },
                  `氛围特效已设为：${STRIP_VFX_LABELS[nextVfx]}`,
                );
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="选择情绪氛围特效">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="auto">
                氛围:自动(
                {directedMsg ? STRIP_VFX_LABELS[directedMsg.vfx] : "黑底"})
              </SelectItem>
              {FEATURED_STRIP_VFX.map((vfx: FeaturedStripVfxBackdrop) => (
                <SelectItem key={vfx} value={vfx}>
                  {STRIP_VFX_LABELS[vfx]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>

          <Select
            value={msgObj.meme?.id ?? "auto"}
            items={[
              {
                value: "auto",
                label: directedMsg?.meme
                  ? `梗图:自动(${memes.find((meme) => meme.id === directedMsg.meme?.id)?.name ?? "有"})`
                  : "梗图:自动(无)",
              },
              { value: "none", label: "无梗图" },
              ...memes.map((meme) => ({ value: meme.id, label: meme.name })),
              ...(onOpenMemesLibrary
                ? [{ value: "__manage_memes__", label: "+ 去梗图库添加…" }]
                : []),
            ]}
            onValueChange={(value) => {
              if (value === "__manage_memes__") {
                onOpenMemesLibrary?.();
                return;
              }
              if (value && cue.sceneId) {
                if (value === "auto") {
                  onUpdateMessageStripConfig(
                    cue.sceneId,
                    msgObj.id,
                    { meme: undefined },
                    "梗图伴舞已恢复自动导演",
                  );
                } else if (value === "none") {
                  onUpdateMessageStripConfig(
                    cue.sceneId,
                    msgObj.id,
                    { meme: { id: "none" } },
                    "已关闭该句梗图伴舞",
                  );
                } else {
                  const picked = memes.find((meme) => meme.id === value);
                  onUpdateMessageStripConfig(
                    cue.sceneId,
                    msgObj.id,
                    {
                      meme: {
                        ...msgObj.meme,
                        id: value,
                        src: picked?.src,
                      },
                    },
                    `梗图已设为：${picked?.name ?? value}`,
                  );
                }
              }
            }}
          >
            <SelectTrigger size="sm" aria-label="选择伴舞梗图">
              <SelectValue />
            </SelectTrigger>
            <SelectContent align="start">
              <SelectItem value="auto">
                {directedMsg?.meme
                  ? `梗图:自动(${memes.find((meme) => meme.id === directedMsg.meme?.id)?.name ?? "有"})`
                  : "梗图:自动(无)"}
              </SelectItem>
              <SelectItem value="none">无梗图</SelectItem>
              {memes.map((meme) => (
                <SelectItem key={meme.id} value={meme.id}>
                  {meme.name}
                </SelectItem>
              ))}
              {onOpenMemesLibrary ? (
                <SelectItem
                  value="__manage_memes__"
                  className="mt-1 border-t border-border/60 font-medium text-primary"
                >
                  + 去梗图库添加…
                </SelectItem>
              ) : null}
            </SelectContent>
          </Select>
        </div>
      ) : null}

      {lyricObj ? (
        <Select
          value={lyricStyleValue}
          items={[
            {
              value: "auto",
              label: `自动 (${lyricResolvedStyle ? LYRIC_STYLE_LABELS[lyricResolvedStyle] : ""})`,
            },
            ...FEATURED_LYRIC_STYLES.map((style) => ({
              value: style,
              label: LYRIC_STYLE_LABELS[style],
            })),
          ]}
          onValueChange={(value) => {
            if (value) onChangeLyricStyle(lyricObj.id, value as LyricStyle);
          }}
        >
          <SelectTrigger size="sm" aria-label="选择歌词动效风格">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            <SelectItem value="auto">
              自动 ({lyricResolvedStyle ? LYRIC_STYLE_LABELS[lyricResolvedStyle] : ""})
            </SelectItem>
            {FEATURED_LYRIC_STYLES.map((style) => (
              <SelectItem key={style} value={style}>
                {LYRIC_STYLE_LABELS[style]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}

      {effectObj ? (
        <Select
          value={normalizeCameraEffectType(effectObj.type)}
          items={effectTypeOptions}
          onValueChange={(value) => {
            if (value) {
              onChangeEffectType(effectObj.id, value as FeaturedCameraEffectType);
            }
          }}
        >
          <SelectTrigger size="sm" aria-label="选择镜头特效类型">
            <SelectValue />
          </SelectTrigger>
          <SelectContent align="start">
            {effectTypeOptions.map((option) => (
              <SelectItem key={option.value} value={option.value}>
                {option.label}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      ) : null}
    </div>
  );
}
