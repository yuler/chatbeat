import React from "react";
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
  getSceneIndexAtTime,
  getSortedScenes,
  resolveParticipants,
  resolveSceneTransitions,
  type Character,
  type EpisodeScript,
  type ResolvedSceneTransition,
} from "@chatbeat/shared";
import { evaluateCameraEffects } from "./effects";
import { LyricOverlay } from "./LyricOverlay";
import { StatusBar } from "./StatusBar";
import { WECHAT_THEMES } from "./theme";
import { WeChatSceneView } from "./WeChatSceneView";

export interface ChatBeatCompositionProps {
  script: EpisodeScript;
  /** Project slug for default Remotion staticFile path */
  projectSlug?: string;
  /** Global characters used to resolve participants linked via characterId */
  characters?: Character[];
  /** Base URL for global character assets; defaults to Remotion staticFile("characters") */
  charactersBaseUrl?: string;
  /** Base URL for episode assets; defaults to Remotion staticFile("projects/<project>/episodes/<slug>") */
  episodeBaseUrl?: string;
}

function getTransitionDurationSec(mode: ResolvedSceneTransition): number {
  switch (mode) {
    case "flip":
      return 0.5;
    case "slide-up":
      return 0.46;
    case "zoom-in":
      return 0.38;
    case "slide-left":
    case "slide-right":
      return 0.42;
    case "fade":
      return 0.36;
    case "none":
      return 0;
  }
}

export const ChatBeatComposition: React.FC<ChatBeatCompositionProps> = ({
  script,
  projectSlug = "demo",
  characters,
  charactersBaseUrl,
  episodeBaseUrl,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeSec = frame / fps;

  const palette = WECHAT_THEMES[script.theme] ?? WECHAT_THEMES.light;
  const defaultStorageBase = staticFile("").replace(/\/+$/, "");
  const assetBaseUrl = episodeBaseUrl ?? defaultStorageBase;
  const resolvedCharactersBaseUrl = charactersBaseUrl ?? defaultStorageBase;
  const participants = resolveParticipants(
    script.participants,
    characters,
    resolvedCharactersBaseUrl,
  );
  const scenes = getSortedScenes(script);
  const resolvedTransitions = resolveSceneTransitions(scenes, script.slug);
  const activeIdx = getSceneIndexAtTime(scenes, timeSec);
  const activeScene = scenes[activeIdx];
  const prevScene = activeIdx > 0 ? scenes[activeIdx - 1] : null;

  const activeTransition: ResolvedSceneTransition = activeScene
    ? (resolvedTransitions[activeScene.id] ?? "slide-left")
    : "none";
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

  // Evaluate 5 polished cinematic camera effects
  const activeEffects = getActiveEffects(script.effects, timeSec);
  const activeLyric = getActiveLyric(script.lyrics, timeSec);
  const bpm = script.musicPrompt?.bpm ?? 120;
  const fx = evaluateCameraEffects(activeEffects, frame, bpm);

  const audioSrc = script.audio
    ? script.audio.startsWith("http")
      ? script.audio
      : `${assetBaseUrl}/${script.audio}`
    : null;

  // Collect SFX trigger frames for send/receive message bubbles (transitions stay silent)
  const sfxEvents: Array<{
    frame: number;
    isSelf: boolean;
    key: string;
    ducked: boolean;
  }> = [];
  if (script.soundEffects) {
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
          sfxEvents.push({
            frame: triggerFrame,
            isSelf,
            key: `${scene.id}-${msg.id}`,
            ducked,
          });
        }
      }
    }
  }

  const getSceneTransforms = (): {
    prevStyle: React.CSSProperties;
    currStyle: React.CSSProperties;
    prevOnTop?: boolean;
    prevScrimOpacity: number;
    currShadeOpacity: number;
    currSheenOpacity: number;
    transitionFlashOpacity: number;
  } => {
    if (!inTransition) {
      return {
        prevStyle: { display: "none" },
        currStyle: {},
        prevScrimOpacity: 0,
        currShadeOpacity: 0,
        currSheenOpacity: 0,
        transitionFlashOpacity: 0,
      };
    }

    if (activeTransition === "fade") {
      const t = Easing.inOut(Easing.cubic)(rawT);
      return {
        prevStyle: { opacity: 1 - t },
        currStyle: { opacity: t },
        prevScrimOpacity: 0,
        currShadeOpacity: 0,
        currSheenOpacity: 0,
        transitionFlashOpacity: 0,
      };
    }

    if (activeTransition === "slide-right") {
      // Legacy iOS pop-back transition
      const t = Easing.bezier(0.22, 1, 0.36, 1)(rawT);
      return {
        prevOnTop: true,
        prevStyle: {
          transform: `translateX(${t * 100}%)`,
          boxShadow: "-28px 0 70px rgba(0,0,0,0.26)",
        },
        currStyle: {
          transform: `translateX(${(t - 1) * 28}%) scale(${0.97 + t * 0.03})`,
        },
        prevScrimOpacity: 0,
        currShadeOpacity: (1 - t) * 0.22,
        currSheenOpacity: 0,
        transitionFlashOpacity: 0,
      };
    }

    if (activeTransition === "slide-up") {
      // 4. iOS 抽屉上滑: modal sheet push-up with rounded sinking background card
      const t = Easing.bezier(0.2, 0.96, 0.3, 1)(rawT);
      const radius = (1 - t) * 48;
      return {
        prevStyle: {
          transform: `translateY(${t * 22}px) scale(${1 - t * 0.075})`,
          borderRadius: `${t * 44}px`,
          overflow: "hidden",
        },
        currStyle: {
          transform: `translateY(${(1 - t) * 100}%)`,
          boxShadow: "0 -28px 80px rgba(0,0,0,0.34)",
          borderTopLeftRadius: `${radius}px`,
          borderTopRightRadius: `${radius}px`,
          overflow: "hidden",
        },
        prevScrimOpacity: t * 0.34,
        currShadeOpacity: 0,
        currSheenOpacity: 0,
        transitionFlashOpacity: 0,
      };
    }

    if (activeTransition === "zoom-in") {
      // 3. 镜头闪切推拉: cinematic push-cut with soft light-bloom bridge + elastic settle
      const t = Easing.bezier(0.16, 1, 0.3, 1)(rawT);
      const prevOpacity = interpolate(rawT, [0, 0.52], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const currOpacity = interpolate(rawT, [0.16, 0.56], [0, 1], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const currScale =
        rawT < 0.72
          ? interpolate(rawT, [0, 0.72], [0.85, 1.015], {
              easing: Easing.out(Easing.cubic),
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            })
          : interpolate(rawT, [0.72, 1], [1.015, 1], {
              easing: Easing.inOut(Easing.quad),
              extrapolateLeft: "clamp",
              extrapolateRight: "clamp",
            });
      const flashBridge =
        rawT < 0.32
          ? interpolate(rawT, [0, 0.32], [0, 0.42])
          : interpolate(rawT, [0.32, 0.84], [0.42, 0], {
              easing: Easing.out(Easing.quad),
              extrapolateRight: "clamp",
            });

      return {
        prevStyle: {
          transform: `scale(${1 + t * 0.18})`,
          opacity: prevOpacity,
          filter: `brightness(${(1 + t * 0.25).toFixed(3)})`,
        },
        currStyle: {
          transform: `scale(${currScale})`,
          opacity: currOpacity,
        },
        prevScrimOpacity: 0,
        currShadeOpacity: 0,
        currSheenOpacity: 0,
        transitionFlashOpacity: Math.max(0, flashBridge),
      };
    }

    if (activeTransition === "flip") {
      // 2. 3D 光影翻页: perspective Y-axis card flip with dynamic lighting & specular sheen
      const t = Easing.inOut(Easing.cubic)(rawT);
      const showingCurr = t >= 0.5;
      const prevAngle = interpolate(t, [0, 0.5], [0, -90], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const currAngle = interpolate(t, [0.5, 1], [90, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const flipScale = 1 - Math.sin(t * Math.PI) * 0.095;
      const prevShadow = interpolate(t, [0, 0.5], [0, 0.36], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const currShadow = interpolate(t, [0.5, 1], [0.32, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const sheen =
        t >= 0.5
          ? Math.sin(interpolate(t, [0.5, 1], [0, Math.PI])) * 0.18
          : 0;

      return {
        prevStyle: showingCurr
          ? { display: "none" }
          : {
              transform: `scale(${flipScale}) rotateY(${prevAngle}deg)`,
              backfaceVisibility: "hidden",
              borderRadius: `${Math.sin(t * Math.PI) * 28}px`,
              overflow: "hidden",
              boxShadow: "0 28px 90px rgba(0,0,0,0.28)",
            },
        currStyle: showingCurr
          ? {
              transform: `scale(${flipScale}) rotateY(${currAngle}deg)`,
              backfaceVisibility: "hidden",
              borderRadius: `${Math.sin(t * Math.PI) * 28}px`,
              overflow: "hidden",
              boxShadow: "0 28px 90px rgba(0,0,0,0.28)",
            }
          : { display: "none" },
        prevScrimOpacity: prevShadow,
        currShadeOpacity: currShadow,
        currSheenOpacity: sheen,
        transitionFlashOpacity: 0,
      };
    }

    // 1. 微信原生推拉 (slide-left): iOS push with parallax retreat + shadow + scrim
    const t = Easing.bezier(0.22, 1, 0.36, 1)(rawT);
    return {
      prevStyle: {
        transform: `translateX(${-t * 28}%) scale(${1 - t * 0.03})`,
      },
      currStyle: {
        transform: `translateX(${(1 - t) * 100}%)`,
        boxShadow: "-28px 0 70px rgba(0,0,0,0.28)",
      },
      prevScrimOpacity: t * 0.24,
      currShadeOpacity: 0,
      currSheenOpacity: 0,
      transitionFlashOpacity: 0,
    };
  };

  const {
    prevStyle,
    currStyle,
    prevOnTop,
    prevScrimOpacity,
    currShadeOpacity,
    currSheenOpacity,
    transitionFlashOpacity,
  } = getSceneTransforms();

  const hasCameraTransform =
    Math.abs(fx.tx) > 0.01 ||
    Math.abs(fx.ty) > 0.01 ||
    Math.abs(fx.scale - 1) > 0.0005 ||
    Math.abs(fx.rotateDeg) > 0.01 ||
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

  const prevLayer = inTransition && prevScene && (
    <div
      style={{
        position: "absolute",
        inset: 0,
        zIndex: prevOnTop ? 2 : 1,
        ...prevStyle,
      }}
    >
      <WeChatSceneView
        scene={prevScene}
        participants={participants}
        palette={palette}
        assetBaseUrl={assetBaseUrl}
      />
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
      <WeChatSceneView
        scene={activeScene}
        participants={participants}
        palette={palette}
        assetBaseUrl={assetBaseUrl}
      />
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
      {currSheenOpacity > 0.005 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            background: `linear-gradient(115deg, transparent 20%, rgba(255,255,255,${currSheenOpacity.toFixed(3)}) 50%, transparent 80%)`,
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
      {sfxEvents.map((ev) => (
        <Sequence key={ev.key} from={ev.frame} durationInFrames={Math.round(fps * 0.45)}>
          <Audio
            src={staticFile(ev.isSelf ? "sfx/send.wav" : "sfx/receive.wav")}
            volume={ev.ducked ? 0.1 : 0.32}
          />
        </Sequence>
      ))}

      {/* Main animated phone container (driven by script.effects) */}
      <div
        style={{
          width: "100%",
          height: "100%",
          display: "flex",
          flexDirection: "column",
          backgroundColor: palette.bg,
          transformOrigin: "center center",
          transform: hasCameraTransform
            ? `translate(${fx.tx.toFixed(2)}px, ${fx.ty.toFixed(2)}px) scale(${fx.scale.toFixed(4)}) rotate(${fx.rotateDeg.toFixed(2)}deg) skewX(${fx.skewXDeg.toFixed(2)}deg)`
            : undefined,
          filter: cameraFilter,
        }}
      >
        {/* Fixed iOS Status Bar (stays anchored while chat page transitions underneath) */}
        <StatusBar
          timeText={activeScene?.statusTime}
          battery={activeScene?.battery}
          palette={palette}
        />

        {/* Full WeChat page stage (NavBar + Chat feed + Bottom Input Bar move together) */}
        <div
          style={{
            flex: 1,
            position: "relative",
            overflow: "hidden",
            backgroundColor: script.theme === "dark" ? "#050505" : "#141414",
            perspective: activeTransition === "flip" ? 2200 : undefined,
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

          {/* Real-time horizontal glitch tear slices (clones active scene in narrow clipped bands) */}
          {fx.glitchStrength > 0.04 &&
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
                      ? "drop-shadow(-6px 0 0 rgba(0, 240, 255, 0.72)) saturate(1.35)"
                      : "drop-shadow(6px 0 0 rgba(255, 0, 96, 0.72)) saturate(1.35)",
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

          {/* Zoom-in transition light-flash bridge */}
          {transitionFlashOpacity > 0.005 && (
            <div
              style={{
                position: "absolute",
                inset: 0,
                zIndex: 10,
                pointerEvents: "none",
                background: `radial-gradient(circle at 50% 48%, rgba(255,255,255,${transitionFlashOpacity.toFixed(3)}) 0%, rgba(255,255,255,${(transitionFlashOpacity * 0.55).toFixed(3)}) 65%, rgba(255,255,255,${(transitionFlashOpacity * 0.35).toFixed(3)}) 100%)`,
              }}
            />
          )}
        </div>
      </div>

      {/* 1. Impact Shake chromatic edge dispersion + shock ring + flash */}
      {fx.impactChromaticPx > 0.5 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            boxShadow: `inset ${Math.round(fx.impactChromaticPx)}px 0 28px rgba(255, 36, 92, ${(Math.min(0.32, fx.impactChromaticPx * 0.018)).toFixed(3)}), inset ${Math.round(-fx.impactChromaticPx)}px 0 28px rgba(0, 224, 255, ${(Math.min(0.32, fx.impactChromaticPx * 0.018)).toFixed(3)})`,
          }}
        />
      )}

      {fx.impactRingProgress > 0.01 && fx.impactRingProgress < 0.99 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
          }}
        >
          <div
            style={{
              width: `${Math.round(28 + fx.impactRingProgress * 155)}%`,
              aspectRatio: "1 / 1",
              borderRadius: "50%",
              border: `${Math.max(4, Math.round(26 * (1 - fx.impactRingProgress)))}px solid rgba(255, 255, 255, ${(0.38 * (1 - fx.impactRingProgress)).toFixed(3)})`,
              boxShadow: `0 0 60px rgba(255, 255, 255, ${(0.28 * (1 - fx.impactRingProgress)).toFixed(3)})`,
            }}
          />
        </div>
      )}

      {fx.impactFlashOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: `radial-gradient(circle at 50% 46%, rgba(255,255,255,${fx.impactFlashOpacity.toFixed(3)}) 0%, rgba(255,255,255,${(fx.impactFlashOpacity * 0.72).toFixed(3)}) 68%, rgba(255,255,255,${(fx.impactFlashOpacity * 0.45).toFixed(3)}) 100%)`,
          }}
        />
      )}

      {/* 2. Zoom-punch cinematic focus vignette */}
      {fx.focusVignetteOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: `radial-gradient(ellipse at 50% 48%, transparent 48%, rgba(0, 0, 0, ${(fx.focusVignetteOpacity * 0.55).toFixed(3)}) 82%, rgba(0, 0, 0, ${fx.focusVignetteOpacity.toFixed(3)}) 100%)`,
          }}
        />
      )}

      {/* 3. Heartbeat deep crimson radial vignette + pulse */}
      {fx.heartbeatVignetteOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: `radial-gradient(ellipse at 50% 48%, transparent 44%, rgba(185, 16, 44, ${(fx.heartbeatVignetteOpacity * 0.48).toFixed(3)}) 78%, rgba(110, 6, 24, ${fx.heartbeatVignetteOpacity.toFixed(3)}) 100%)`,
            boxShadow: `inset 0 0 ${Math.round(90 + fx.heartbeatPulse * 70)}px rgba(255, 42, 78, ${(fx.heartbeatVignetteOpacity * 0.52).toFixed(3)})`,
          }}
        />
      )}

      {/* 4. Glitch scanlines + RGB chromatic frame edges */}
      {fx.glitchStrength > 0.04 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            boxShadow: `inset ${Math.round(14 * fx.glitchStrength)}px 0 0 rgba(255, 0, 96, ${(0.28 * fx.glitchStrength).toFixed(3)}), inset ${Math.round(-14 * fx.glitchStrength)}px 0 0 rgba(0, 240, 255, ${(0.28 * fx.glitchStrength).toFixed(3)})`,
            backgroundImage: `repeating-linear-gradient(0deg, rgba(255,255,255,${(0.065 * fx.glitchStrength).toFixed(3)}) 0px, rgba(255,255,255,${(0.065 * fx.glitchStrength).toFixed(3)}) 2px, transparent 2px, transparent 8px)`,
          }}
        />
      )}

      {/* 5. Beat-pulse rhythmic ambient rim glow */}
      {fx.beatGlowOpacity > 0.01 && (
        <div
          style={{
            position: "absolute",
            inset: 0,
            pointerEvents: "none",
            background: `radial-gradient(ellipse at 50% 50%, transparent 56%, rgba(7, 193, 96, ${(fx.beatGlowOpacity * 0.45).toFixed(3)}) 88%, rgba(16, 224, 152, ${fx.beatGlowOpacity.toFixed(3)}) 100%)`,
            boxShadow: `inset 0 0 ${Math.round(80 + fx.beatKick * 55)}px rgba(7, 193, 96, ${(fx.beatGlowOpacity * 0.72).toFixed(3)})`,
          }}
        />
      )}

      {/* 6. Rhythmic on-screen lyric overlay (anchored above bottom WeChat input bar) */}
      <LyricOverlay
        lyric={activeLyric}
        timeSec={timeSec}
        fps={fps}
        bpm={bpm}
        theme={script.theme}
      />
    </AbsoluteFill>
  );
};
