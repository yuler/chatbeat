import React, { useMemo } from "react";
import {
  AbsoluteFill,
  Audio,
  Easing,
  Sequence,
  interpolate,
  staticFile,
  useCurrentFrame,
  useVideoConfig,
} from "remotion";
import {
  getActiveEffects,
  getActiveLyric,
  getEffectiveStageMode,
  getSceneIndexAtTime,
  getSortedScenes,
  normalizeSceneTransition,
  resolveLyricStyles,
  resolveParticipants,
  resolveSceneTransitions,
  type Character,
  type ChatMessage,
  type ChatScene,
  type EpisodeScript,
  type MemeAsset,
  type Participant,
  type ResolvedSceneTransition,
} from "@chatbeat/shared";
import { evaluateCameraEffects } from "./effects";
import { LyricOverlay } from "./LyricOverlay";
import { StatusBar } from "./StatusBar";
import { StripStageView } from "./StripStageView";
import { WECHAT_FONT_STACK, WECHAT_THEMES } from "./theme";
import { resolveAvatarFocusForEffect, WeChatSceneView } from "./WeChatSceneView";

export interface ChatBeatCompositionProps {
  script: EpisodeScript;
  /** Project slug for default Remotion staticFile path */
  projectSlug?: string;
  /** Global characters used to resolve participants linked via characterId */
  characters?: Character[];
  /** Optional meme library (built-in + custom uploaded memes) for Strip Stage */
  memes?: MemeAsset[];
  /** Base URL for global character assets; defaults to Remotion staticFile("characters") */
  charactersBaseUrl?: string;
  /** Base URL for episode assets; defaults to Remotion staticFile("projects/<project>/episodes/<slug>") */
  episodeBaseUrl?: string;
  /** Skip mounting Remotion <Audio> elements when audio is muxed externally via FFmpeg */
  skipAudio?: boolean;
}

function getTransitionDurationSec(mode: ResolvedSceneTransition): number {
  switch (mode) {
    case "notif-drop":
      return 0.64;
    case "slide-up":
      return 0.4;
    case "slide-left":
    case "slide-right":
      return 0.36;
    case "snap-cut":
      return 0.24;
    case "fade":
      return 0.32;
    case "none":
      return 0;
    default:
      return 0.36;
  }
}

function summarizeNotifPreview(
  scene: ChatScene,
  participants: Record<string, Participant>,
): { senderName: string; preview: string; avatar?: Participant } {
  const firstActionable: ChatMessage | undefined = scene.messages.find(
    (m) => m.type !== "time-divider" && m.type !== "recall",
  );

  let avatar: Participant | undefined;
  let senderPrefix = "";
  if (firstActionable && "senderId" in firstActionable) {
    const p = participants[firstActionable.senderId];
    if (p) {
      avatar = p;
      if (scene.isGroup && p.name) {
        senderPrefix = `${p.name}: `;
      }
    }
  }

  let body = "发来一条新消息";
  if (firstActionable) {
    switch (firstActionable.type) {
      case "text":
        body = firstActionable.text;
        break;
      case "image":
        body = firstActionable.caption
          ? `[图片] ${firstActionable.caption}`
          : "[图片]";
        break;
      case "voice":
        body = `[语音] ${Math.round(firstActionable.durationSec)}"`;
        break;
      case "red-packet":
        body = `[微信红包] ${firstActionable.title}`;
        break;
      case "transfer":
        body = `[转账] ¥${firstActionable.amount}`;
        break;
    }
  }

  return {
    senderName: scene.title,
    preview: `${senderPrefix}${body}`,
    avatar,
  };
}

export const ChatBeatComposition: React.FC<ChatBeatCompositionProps> = ({
  script,
  characters,
  memes,
  charactersBaseUrl,
  episodeBaseUrl,
  skipAudio = false,
}) => {
  const frame = useCurrentFrame();
  const { fps, height } = useVideoConfig();
  const timeSec = frame / fps;

  const palette = WECHAT_THEMES[script.theme] ?? WECHAT_THEMES.light;
  const defaultStorageBase = useMemo(
    () => staticFile("").replace(/\/+$/, ""),
    [],
  );
  const assetBaseUrl = episodeBaseUrl ?? defaultStorageBase;
  const resolvedCharactersBaseUrl = charactersBaseUrl ?? defaultStorageBase;
  const participants = useMemo(
    () =>
      resolveParticipants(
        script.participants,
        characters,
        resolvedCharactersBaseUrl,
      ),
    [script.participants, characters, resolvedCharactersBaseUrl],
  );
  const scenes = useMemo(() => getSortedScenes(script), [script]);
  const resolvedTransitions = useMemo(
    () => resolveSceneTransitions(scenes, script.slug),
    [scenes, script.slug],
  );
  const resolvedLyricStyles = useMemo(
    () => resolveLyricStyles(script.lyrics, script.slug),
    [script.lyrics, script.slug],
  );
  const activeIdx = getSceneIndexAtTime(scenes, timeSec);
  const activeScene = scenes[activeIdx];
  const prevScene = activeIdx > 0 ? scenes[activeIdx - 1] : null;
  const nextScene = activeIdx + 1 < scenes.length ? scenes[activeIdx + 1] : null;
  const activeStageMode = getEffectiveStageMode(script, activeScene);
  const prevStageMode = prevScene ? getEffectiveStageMode(script, prevScene) : activeStageMode;
  const isStripStage = activeStageMode === "strip";
  const showLyricOverlay = !isStripStage || Boolean(script.showLyricsInStrip);

  const rawTransition: ResolvedSceneTransition = activeScene
    ? (resolvedTransitions[activeScene.id] ?? "slide-left")
    : "none";
  const activeTransition = normalizeSceneTransition(rawTransition);
  const transitionDur = getTransitionDurationSec(activeTransition);

  // Scene transition progress
  const sceneElapsed = activeScene ? timeSec - activeScene.startTime : 999;
  const inTransition =
    Boolean(prevScene) &&
    activeTransition !== "none" &&
    transitionDur > 0 &&
    sceneElapsed >= 0 &&
    sceneElapsed < transitionDur;

  const rawT = inTransition
    ? Math.max(0, Math.min(1, sceneElapsed / transitionDur))
    : 1;

  // Evaluate restrained camera effects with auto avatar focus
  const rawActiveEffects = getActiveEffects(script.effects, timeSec);
  const activeEffects = rawActiveEffects.map((item) => ({
    ...item,
    autoFocus: resolveAvatarFocusForEffect(
      activeScene,
      participants,
      item.effect.startTime,
      frame,
      fps,
      height,
    ),
  }));
  const activeLyric = getActiveLyric(script.lyrics, timeSec);
  const activeLyricStyle = activeLyric
    ? (resolvedLyricStyles[activeLyric.id] ?? "slam")
    : "slam";
  const bpm = script.musicPrompt?.bpm ?? 120;
  const fx = evaluateCameraEffects(activeEffects, frame);

  const audioSrc =
    !skipAudio && script.audio
      ? script.audio.startsWith("http")
        ? script.audio
        : `${assetBaseUrl}/${script.audio}`
      : null;

  const sfxBaseUrl = useMemo(
    () => (episodeBaseUrl ? episodeBaseUrl.replace(/\/+$/, "") : ""),
    [episodeBaseUrl],
  );

  // Collect SFX trigger frames for send/receive message bubbles (skipped when muxed externally)
  const sfxEvents = useMemo(() => {
    if (skipAudio || !script.soundEffects) {
      return [] as Array<{
        frame: number;
        isSelf: boolean;
        key: string;
        ducked: boolean;
      }>;
    }
    const events: Array<{
      frame: number;
      isSelf: boolean;
      key: string;
      ducked: boolean;
    }> = [];
    for (const scene of scenes) {
      for (const msg of scene.messages) {
        if (
          msg.type === "text" ||
          msg.type === "image" ||
          msg.type === "red-packet" ||
          msg.type === "transfer" ||
          msg.type === "voice"
        ) {
          const isSelf = Boolean(participants[msg.senderId]?.isSelf);
          const triggerFrame = Math.max(0, Math.round(msg.time * fps));
          const lyricAtMsg = getActiveLyric(script.lyrics, msg.time);
          const effectsAtMsg = getActiveEffects(script.effects, msg.time);
          const ducked =
            lyricAtMsg?.intensity === "chorus" ||
            lyricAtMsg?.intensity === "drop" ||
            effectsAtMsg.some((item) => item.effect.type === "beat-pulse");
          events.push({
            frame: triggerFrame,
            isSelf,
            key: `${scene.id}-${msg.id}`,
            ducked,
          });
        }
      }
    }
    return events;
  }, [skipAudio, script.soundEffects, scenes, participants, fps, script.lyrics, script.effects]);

  const getSceneTransforms = (): {
    prevStyle: React.CSSProperties;
    currStyle: React.CSSProperties;
    prevOnTop?: boolean;
    prevScrimOpacity: number;
    currShadeOpacity: number;
    notifBanner: {
      visible: boolean;
      translateY: number;
      scale: number;
      opacity: number;
    };
  } => {
    const hiddenNotif = { visible: false, translateY: -220, scale: 1, opacity: 0 };

    if (!inTransition) {
      return {
        prevStyle: { display: "none" },
        currStyle: {},
        prevScrimOpacity: 0,
        currShadeOpacity: 0,
        notifBanner: hiddenNotif,
      };
    }

    if (activeTransition === "fade") {
      const t = Easing.inOut(Easing.cubic)(rawT);
      return {
        prevStyle: { opacity: 1 - t },
        currStyle: { opacity: t },
        prevScrimOpacity: 0,
        currShadeOpacity: 0,
        notifBanner: hiddenNotif,
      };
    }

    if (activeTransition === "slide-right") {
      // iOS pop-back transition
      const t = Easing.bezier(0.25, 0.9, 0.25, 1)(rawT);
      return {
        prevOnTop: true,
        prevStyle: {
          transform: `translateX(${t * 100}%)`,
          boxShadow: "-24px 0 60px rgba(0,0,0,0.22)",
        },
        currStyle: {
          transform: `translateX(${(t - 1) * 22}%) scale(${0.98 + t * 0.02})`,
        },
        prevScrimOpacity: 0,
        currShadeOpacity: (1 - t) * 0.16,
        notifBanner: hiddenNotif,
      };
    }

    if (activeTransition === "slide-up") {
      // 4. iOS 丝滑上滑抽屉: refined modal sheet push-up with gentle background recede
      const t = Easing.bezier(0.22, 0.96, 0.32, 1)(rawT);
      const radius = (1 - t) * 36;
      return {
        prevStyle: {
          transform: `translateY(${t * 14}px) scale(${1 - t * 0.05})`,
          borderRadius: `${t * 32}px`,
          overflow: "hidden",
        },
        currStyle: {
          transform: `translateY(${(1 - t) * 100}%)`,
          boxShadow: "0 -22px 64px rgba(0,0,0,0.26)",
          borderTopLeftRadius: `${radius}px`,
          borderTopRightRadius: `${radius}px`,
          overflow: "hidden",
        },
        prevScrimOpacity: t * 0.24,
        currShadeOpacity: 0,
        notifBanner: hiddenNotif,
      };
    }

    if (activeTransition === "snap-cut") {
      // 3. 干脆微缩放闪切: ultra-crisp 0.24s short-video cut, zero white flash
      const prevOpacity = interpolate(rawT, [0, 0.42], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const prevScale = interpolate(rawT, [0, 0.45], [1, 1.035], {
        easing: Easing.out(Easing.quad),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const currT = interpolate(rawT, [0.08, 1], [0, 1], {
        easing: Easing.bezier(0.18, 0.95, 0.3, 1),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const currOpacity = interpolate(rawT, [0.08, 0.38], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

      return {
        prevStyle: {
          transform: `scale(${prevScale.toFixed(4)})`,
          opacity: prevOpacity,
        },
        currStyle: {
          transform: `scale(${(0.95 + currT * 0.05).toFixed(4)})`,
          opacity: currOpacity,
        },
        prevScrimOpacity: 0,
        currShadeOpacity: 0,
        notifBanner: hiddenNotif,
      };
    }

    if (activeTransition === "notif-drop") {
      // 2. 微信顶部消息横幅切入: authentic top WeChat notification drop -> tap -> crisp slide-in
      const dropT = interpolate(rawT, [0, 0.26], [0, 1], {
        easing: Easing.bezier(0.16, 1, 0.3, 1),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      // Subtle "tap press" dip before switching
      const tapDip =
        rawT >= 0.4 && rawT <= 0.56
          ? Math.sin(((rawT - 0.4) / 0.16) * Math.PI) * 0.035
          : 0;
      const dismissT = interpolate(rawT, [0.54, 0.78], [0, 1], {
        easing: Easing.in(Easing.cubic),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const bannerY =
        interpolate(dropT, [0, 1], [-220, 0]) -
        interpolate(dismissT, [0, 1], [0, 220]);
      const bannerOpacity = Math.min(1, dropT * 2.2) * (1 - dismissT);

      // Phase 2: crisp iOS push into the new chat
      const pushT = interpolate(rawT, [0.52, 1], [0, 1], {
        easing: Easing.bezier(0.22, 1, 0.36, 1),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });

      return {
        prevStyle: {
          transform: `translateX(${(-pushT * 22).toFixed(2)}%) scale(${(1 - pushT * 0.025).toFixed(4)})`,
        },
        currStyle:
          rawT < 0.52
            ? { display: "none" }
            : {
                transform: `translateX(${((1 - pushT) * 100).toFixed(2)}%)`,
                boxShadow: "-24px 0 60px rgba(0,0,0,0.22)",
              },
        prevScrimOpacity: pushT * 0.18,
        currShadeOpacity: 0,
        notifBanner: {
          visible: bannerOpacity > 0.01,
          translateY: bannerY,
          scale: 1 - tapDip,
          opacity: bannerOpacity,
        },
      };
    }

    // 1. 微信丝滑推拉 (slide-left): silky iOS WeChat push with subtle parallax & shadow
    const t = Easing.bezier(0.25, 0.9, 0.25, 1)(rawT);
    return {
      prevStyle: {
        transform: `translateX(${(-t * 22).toFixed(2)}%) scale(${(1 - t * 0.02).toFixed(4)})`,
      },
      currStyle: {
        transform: `translateX(${((1 - t) * 100).toFixed(2)}%)`,
        boxShadow: "-24px 0 60px rgba(0,0,0,0.22)",
      },
      prevScrimOpacity: t * 0.18,
      currShadeOpacity: 0,
      notifBanner: hiddenNotif,
    };
  };

  const {
    prevStyle,
    currStyle,
    prevOnTop,
    prevScrimOpacity,
    currShadeOpacity,
    notifBanner,
  } = getSceneTransforms();

  const notifInfo =
    notifBanner.visible && activeScene
      ? summarizeNotifPreview(activeScene, participants)
      : null;

  const hasCameraTransform =
    Math.abs(fx.tx) > 0.01 ||
    Math.abs(fx.ty) > 0.01 ||
    Math.abs(fx.scale - 1) > 0.0005 ||
    Math.abs(fx.rotateDeg) > 0.01 ||
    Math.abs(fx.rotateYDeg) > 0.01 ||
    Math.abs(fx.skewXDeg) > 0.01;

  const filterParts: string[] = [];
  if (Math.abs(fx.contrast - 1) > 0.005) {
    filterParts.push(`contrast(${fx.contrast.toFixed(3)})`);
  }
  if (Math.abs(fx.saturate - 1) > 0.005) {
    filterParts.push(`saturate(${fx.saturate.toFixed(3)})`);
  }
  if (Math.abs(fx.brightness - 1) > 0.005) {
    filterParts.push(`brightness(${fx.brightness.toFixed(3)})`);
  }
  const cameraFilter = filterParts.length > 0 ? filterParts.join(" ") : undefined;

  const renderSceneLayer = (
    sceneItem: ChatScene,
    sceneIdx: number,
    nextStart: number,
    mode: "phone" | "strip",
  ) =>
    mode === "strip" ? (
      <StripStageView
        script={script}
        scene={sceneItem}
        sceneIndex={sceneIdx}
        nextSceneStartTime={nextStart}
        participants={participants}
        palette={palette}
        assetBaseUrl={assetBaseUrl}
        memes={memes}
      />
    ) : (
      <WeChatSceneView
        scene={sceneItem}
        participants={participants}
        palette={palette}
        assetBaseUrl={assetBaseUrl}
      />
    );

  const prevLayer = inTransition && prevScene && (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: prevOnTop ? 2 : 1,
        ...prevStyle,
      }}
    >
      {renderSceneLayer(
        prevScene,
        activeIdx - 1,
        activeScene ? activeScene.startTime : script.durationSec,
        prevStageMode,
      )}
      {prevScrimOpacity > 0.005 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: `rgba(0, 0, 0, ${prevScrimOpacity.toFixed(3)})`,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );

  const currLayer = activeScene && (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: prevOnTop ? 1 : 2,
        ...currStyle,
      }}
    >
      {renderSceneLayer(
        activeScene,
        activeIdx,
        nextScene ? nextScene.startTime : script.durationSec,
        activeStageMode,
      )}
      {currShadeOpacity > 0.005 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            backgroundColor: `rgba(0, 0, 0, ${currShadeOpacity.toFixed(3)})`,
            pointerEvents: "none",
          }}
        />
      )}
    </div>
  );

  return (
    <AbsoluteFill
      style={{
        backgroundColor: script.theme === "dark" ? "#050505" : "#111111",
        overflow: "hidden",
      }}
    >
      {/* Main music track */}
      {audioSrc && <Audio src={audioSrc} />}

      {/* Optional WeChat ding-dong SFX (ducked during chorus/drop/beat-pulse) */}
      {!skipAudio &&
        sfxEvents.map((ev) => {
          const rel = ev.isSelf ? "sfx/send.wav" : "sfx/receive.wav";
          const src = sfxBaseUrl ? `${sfxBaseUrl}/${rel}` : staticFile(rel);
          return (
            <Sequence key={ev.key} from={ev.frame} durationInFrames={Math.round(fps * 0.45)}>
              <Audio src={src} volume={ev.ducked ? 0.1 : 0.32} />
            </Sequence>
          );
        })}

      {/* Main animated phone container (driven by restrained script.effects) */}
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: isStripStage ? "#000000" : palette.bg,
          transformOrigin: `${fx.originX.toFixed(1)}% ${fx.originY.toFixed(1)}%`,
          transform: hasCameraTransform
            ? `${Math.abs(fx.rotateYDeg) > 0.01 ? `perspective(1400px) rotateY(${fx.rotateYDeg.toFixed(2)}deg) ` : ""}translate(${fx.tx.toFixed(2)}px, ${fx.ty.toFixed(2)}px) scale(${fx.scale.toFixed(4)}) rotate(${fx.rotateDeg.toFixed(2)}deg) skewX(${fx.skewXDeg.toFixed(2)}deg)`
            : undefined,
          filter: cameraFilter,
        }}
      >
        {/* Fixed iOS Status Bar (hidden in Strip Stage for pure black cinema stage) */}
        {!isStripStage && (
          <StatusBar
            timeText={activeScene?.statusTime}
            battery={activeScene?.battery}
            palette={palette}
          />
        )}

        {/* Full WeChat / Strip page stage */}
        <div
          style={{
            flex: 1,
            position: "relative",
            overflow: "hidden",
            backgroundColor: isStripStage
              ? "#000000"
              : script.theme === "dark"
                ? "#050505"
                : "#141414",
          }}
        >
          {prevOnTop ? (
            <>
              {currLayer}
              {prevLayer}
            </>
          ) : (
            <>
              {prevLayer}
              {currLayer}
            </>
          )}

          {/* Authentic iOS WeChat Notification Banner for `notif-drop` transition */}
          {notifBanner.visible && notifInfo && (
            <div
              style={{
                position: "absolute",
                top: 22,
                left: 28,
                right: 28,
                zIndex: 12,
                pointerEvents: "none",
                opacity: notifBanner.opacity,
                transform: `translateY(${notifBanner.translateY.toFixed(1)}px) scale(${notifBanner.scale.toFixed(4)})`,
                transformOrigin: "center top",
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  gap: 24,
                  padding: "24px 28px",
                  borderRadius: 34,
                  backgroundColor:
                    script.theme === "dark"
                      ? "rgba(38, 38, 42, 0.94)"
                      : "rgba(255, 255, 255, 0.95)",
                  boxShadow:
                    "0 18px 46px rgba(0, 0, 0, 0.22), 0 2px 8px rgba(0, 0, 0, 0.08)",
                  border:
                    script.theme === "dark"
                      ? "1.5px solid rgba(255, 255, 255, 0.12)"
                      : "1.5px solid rgba(0, 0, 0, 0.06)",
                  fontFamily: WECHAT_FONT_STACK,
                }}
              >
                {/* WeChat green icon badge */}
                <div
                  style={{
                    width: 82,
                    height: 82,
                    borderRadius: 20,
                    backgroundColor: "#07C160",
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    flexShrink: 0,
                    color: "#FFFFFF",
                    fontSize: 38,
                    fontWeight: 800,
                  }}
                >
                  微信
                </div>

                {/* Notification text */}
                <div style={{ flex: 1, minWidth: 0 }}>
                  <div
                    style={{
                      display: "flex",
                      alignItems: "baseline",
                      justifyContent: "space-between",
                      gap: 12,
                      marginBottom: 6,
                    }}
                  >
                    <span
                      style={{
                        fontSize: 34,
                        fontWeight: 700,
                        color: script.theme === "dark" ? "#F5F5F5" : "#111111",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {notifInfo.senderName}
                    </span>
                    <span
                      style={{
                        fontSize: 26,
                        color:
                          script.theme === "dark"
                            ? "rgba(255,255,255,0.48)"
                            : "rgba(0,0,0,0.42)",
                        flexShrink: 0,
                      }}
                    >
                      现在
                    </span>
                  </div>
                  <div
                    style={{
                      fontSize: 31,
                      lineHeight: 1.3,
                      color:
                        script.theme === "dark"
                          ? "rgba(255,255,255,0.82)"
                          : "rgba(0,0,0,0.72)",
                      overflow: "hidden",
                      textOverflow: "ellipsis",
                      whiteSpace: "nowrap",
                    }}
                  >
                    {notifInfo.preview}
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Brief horizontal glitch tear slices */}
          {fx.glitchStrength > 0.05 &&
            activeScene &&
            fx.glitchSlices.map((slice, i) => (
              <div
                key={`glitch-slice-${i}`}
                style={{
                  position: "absolute",
                  inset: 0,
                  zIndex: 8,
                  pointerEvents: "none",
                  clipPath: `inset(${slice.topPct}% 0 ${slice.bottomPct}% 0)`,
                  transform: `translateX(${slice.offsetX}px)`,
                  opacity: slice.opacity,
                  filter:
                    slice.tint === "cyan"
                      ? "drop-shadow(-4px 0 0 rgba(0, 240, 255, 0.55))"
                      : "drop-shadow(4px 0 0 rgba(255, 0, 96, 0.55))",
                }}
              >
                <WeChatSceneView
                  scene={activeScene}
                  participants={participants}
                  palette={palette}
                  assetBaseUrl={assetBaseUrl}
                />
              </div>
            ))}
        </div>
      </div>

      {/* 1. Brief subtle impact flash */}
      {fx.impactFlashOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            backgroundColor: `rgba(255, 255, 255, ${fx.impactFlashOpacity.toFixed(3)})`,
          }}
        />
      )}

      {/* 2. Zoom-punch / twist subtle focus vignette */}
      {fx.focusVignetteOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: `radial-gradient(ellipse at ${fx.vignetteX.toFixed(1)}% ${fx.vignetteY.toFixed(1)}%, transparent 48%, rgba(0, 0, 0, ${(fx.focusVignetteOpacity * 0.5).toFixed(3)}) 80%, rgba(0, 0, 0, ${fx.focusVignetteOpacity.toFixed(3)}) 100%)`,
          }}
        />
      )}

      {/* 3. Brief glitch scanlines */}
      {fx.glitchStrength > 0.05 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            backgroundImage: `repeating-linear-gradient(0deg, rgba(255,255,255,${(0.045 * fx.glitchStrength).toFixed(3)}) 0px, rgba(255,255,255,${(0.045 * fx.glitchStrength).toFixed(3)}) 2px, transparent 2px, transparent 8px)`,
          }}
        />
      )}

      {/* 4. Floating kinetic lyric overlay (hidden by default in Strip Stage — Bubble-as-Lyric) */}
      {showLyricOverlay && (
        <LyricOverlay
          lyric={activeLyric}
          style={activeLyricStyle}
          timeSec={timeSec}
          fps={fps}
          bpm={bpm}
          theme={script.theme}
          position={script.lyricPosition}
        />
      )}
    </AbsoluteFill>
  );
};
