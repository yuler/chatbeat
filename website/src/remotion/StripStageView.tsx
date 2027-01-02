import React, { useMemo } from "react";
import { Easing, interpolate, spring, useCurrentFrame, useVideoConfig } from "remotion";
import {
  BUILTIN_MEME_PACK,
  directSceneMessages,
  type ChatScene,
  type DirectedMessageCue,
  type EpisodeScript,
  type MemeAsset,
  type Participant,
  type StripBeatGroup,
  type StripWallpaperPreset,
} from "@chatbeat/shared";
import { MemeCompanionLayer } from "./MemeCompanionLayer";
import { MessageBubble } from "./MessageBubble";
import { NavBar } from "./NavBar";
import { StripVfxLayer } from "./StripVfxLayer";
import type { WeChatPalette } from "./theme";

interface StripStageViewProps {
  script: EpisodeScript;
  scene: ChatScene;
  sceneIndex: number;
  nextSceneStartTime: number;
  participants: Record<string, Participant>;
  palette: WeChatPalette;
  assetBaseUrl: string;
  memes?: MemeAsset[];
}

function getStripWallpaperStyle(
  preset: StripWallpaperPreset,
  customSrc: string | undefined,
  assetBaseUrl: string,
  palette: WeChatPalette,
  theme: "light" | "dark",
): React.CSSProperties {
  if (preset === "custom" && customSrc) {
    const resolved =
      customSrc.startsWith("http") || customSrc.startsWith("/")
        ? customSrc
        : `${assetBaseUrl.replace(/\/+$/, "")}/${customSrc.replace(/^\/+/, "")}`;
    return {
      backgroundColor: palette.bg,
      backgroundImage: `linear-gradient(rgba(0,0,0,0.18), rgba(0,0,0,0.18)), url("${resolved}")`,
      backgroundSize: "cover",
      backgroundPosition: "center",
    };
  }
  if (preset === "midnight-wave") {
    // Moody ocean-wave dark chat wallpaper inspired by ref2
    return {
      backgroundColor: "#14222B",
      backgroundImage:
        "radial-gradient(ellipse at 20% 20%, rgba(56, 118, 148, 0.34), transparent 55%), radial-gradient(ellipse at 82% 78%, rgba(28, 72, 98, 0.42), transparent 60%), repeating-linear-gradient(-14deg, rgba(255,255,255,0.03) 0px, rgba(255,255,255,0.03) 4px, transparent 4px, transparent 18px)",
    };
  }
  if (preset === "obsidian") {
    return {
      backgroundColor: "#141418",
      backgroundImage:
        "linear-gradient(135deg, rgba(255,255,255,0.04) 0%, rgba(255,255,255,0) 55%, rgba(255,255,255,0.03) 100%)",
    };
  }
  if (preset === "warm-paper") {
    return {
      backgroundColor: "#F2EFEA",
      backgroundImage:
        "radial-gradient(circle at 50% 0%, rgba(255,255,255,0.6), transparent 70%)",
    };
  }
  return {
    backgroundColor: theme === "dark" ? "#19191B" : "#EDEDED",
  };
}

interface StripCardContentProps {
  cues: DirectedMessageCue[];
  scene: ChatScene;
  showNavBar: boolean;
  participants: Record<string, Participant>;
  palette: WeChatPalette;
  assetBaseUrl: string;
  wallpaperStyle: React.CSSProperties;
  frame: number;
  fps: number;
  timeSec: number;
  disableBubbleEntrance?: boolean;
}

const StripCardContent: React.FC<StripCardContentProps> = ({
  cues,
  scene,
  showNavBar,
  participants,
  palette,
  assetBaseUrl,
  wallpaperStyle,
  frame,
  fps,
  timeSec,
  disableBubbleEntrance = false,
}) => {
  const voiceWavePhase = Math.floor(timeSec * 4) % 3;
  const isGroup = Boolean(scene.isGroup);

  return (
    <div
      style={{
        width: 1080,
        boxSizing: "border-box",
        ...wallpaperStyle,
        boxShadow: "0 24px 80px rgba(0, 0, 0, 0.55)",
      }}
    >
      {showNavBar && (
        <NavBar
          title={scene.title}
          isGroup={scene.isGroup}
          memberCount={scene.memberCount}
          unreadCount={scene.unreadCount}
          palette={palette}
        />
      )}
      <div
        style={{
          padding: showNavBar ? "26px 34px 2px" : "34px 34px 4px",
          boxSizing: "border-box",
        }}
      >
        {cues.map((cue) => {
          const rawLocal = Math.max(0, frame - Math.round(cue.startTime * fps));
          const enterFrame = disableBubbleEntrance ? fps : Math.min(fps, rawLocal);
          const showVoiceTranscript =
            cue.message.type === "voice" &&
            Boolean(cue.message.transcript) &&
            timeSec >= cue.startTime + (cue.message.transcriptDelaySec ?? 0.5);
          return (
            <MessageBubble
              key={cue.message.id}
              message={cue.message}
              participants={participants}
              isGroup={isGroup}
              palette={palette}
              assetBaseUrl={assetBaseUrl}
              enterFrame={enterFrame}
              fps={fps}
              voiceWavePhase={cue.message.type === "voice" ? voiceWavePhase : 0}
              showVoiceTranscript={showVoiceTranscript}
            />
          );
        })}
      </div>
    </div>
  );
};

/**
 * Viral Strip Stage (爆款切片舞台):
 * Renders cropped 1–3 bubble horizontal strips centered on pure black / full-screen
 * emotional VFX backdrops, driven by the 12 signature viral motions + MemeCompanionLayer.
 */
export const StripStageView: React.FC<StripStageViewProps> = ({
  script,
  scene,
  sceneIndex,
  nextSceneStartTime,
  participants,
  palette,
  assetBaseUrl,
  memes,
}) => {
  const frame = useCurrentFrame();
  const { fps } = useVideoConfig();
  const timeSec = frame / fps;
  const bpm = script.musicPrompt?.bpm ?? 120;

  const memeLibrary = useMemo<readonly MemeAsset[]>(
    () => (memes && memes.length > 0 ? memes : BUILTIN_MEME_PACK),
    [memes],
  );

  const directed = useMemo(
    () =>
      directSceneMessages(
        scene,
        nextSceneStartTime,
        script.lyrics ?? [],
        script.slug,
        memeLibrary,
      ),
    [scene, nextSceneStartTime, script.lyrics, script.slug, memeLibrary],
  );

  const activeGroup: StripBeatGroup | null = useMemo(() => {
    if (directed.groups.length === 0) return null;
    let found: StripBeatGroup | null = null;
    for (const g of directed.groups) {
      if (timeSec >= g.startTime) {
        found = g;
      } else {
        break;
      }
    }
    return found ?? directed.groups[0];
  }, [directed.groups, timeSec]);

  const wallpaperPreset: StripWallpaperPreset =
    scene.stripWallpaper ?? script.stripWallpaper ?? "default";
  const wallpaperSrc = scene.stripWallpaperSrc ?? script.stripWallpaperSrc;
  const effectivePalette =
    wallpaperPreset === "midnight-wave" || wallpaperPreset === "obsidian"
      ? {
          ...palette,
          bg: "#14181E",
          otherBubble: "#2B2D33",
          otherText: "#F5F5F5",
          selfBubble: "#28B561",
          selfText: "#09180E",
          textPrimary: "#F5F5F5",
          textSecondary: "#B0B6C0",
        }
      : palette;

  const wallpaperStyle = getStripWallpaperStyle(
    wallpaperPreset,
    wallpaperSrc,
    assetBaseUrl,
    effectivePalette,
    script.theme,
  );

  if (!activeGroup) {
    return (
      <div
        style={{
          width: "100%",
          height: "100%",
          backgroundColor: "#000000",
        }}
      />
    );
  }

  // Messages already visible inside the active beat group
  const visibleCues = activeGroup.cues.filter((c) => timeSec >= c.startTime);
  const shownCues = visibleCues.length > 0 ? visibleCues : [activeGroup.cues[0]];
  const leadCue = shownCues[shownCues.length - 1];

  const isFirstGroup = activeGroup.groupId === directed.groups[0]?.groupId;
  const showNavBar =
    Boolean(scene.showIntroHeader ?? (sceneIndex === 0 && isFirstGroup)) &&
    isFirstGroup &&
    shownCues.length === 1 &&
    leadCue.motion !== "clone-stack" &&
    leadCue.motion !== "stamp-pile" &&
    leadCue.motion !== "mirror-tile" &&
    leadCue.motion !== "pan-scan";

  const localSec = Math.max(0, timeSec - leadCue.startTime);
  const localFrame = Math.max(0, frame - Math.round(leadCue.startTime * fps));
  const cueDur = Math.max(0.35, leadCue.durationSec);
  const cueProgress = Math.max(0, Math.min(1, localSec / cueDur));
  const safeBpm = bpm > 40 ? bpm : 120;
  const beatPhase = ((timeSec * safeBpm) / 60) % 1;
  const beatKick = Math.pow(Math.max(0, 1 - beatPhase * 4.0), 2);

  const isSelfLead =
    "senderId" in leadCue.message &&
    Boolean(participants[leadCue.message.senderId]?.isSelf);
  const seedNum = leadCue.index * 37 + sceneIndex * 101 + 7;

  const baseCard = (disableEnter = false) => (
    <StripCardContent
      cues={shownCues}
      scene={scene}
      showNavBar={showNavBar}
      participants={participants}
      palette={effectivePalette}
      assetBaseUrl={assetBaseUrl}
      wallpaperStyle={wallpaperStyle}
      frame={frame}
      fps={fps}
      timeSec={timeSec}
      disableBubbleEntrance={disableEnter}
    />
  );

  // Render the active strip according to leadCue.motion
  const renderMotionStage = (): React.ReactNode => {
    const motion = leadCue.motion;

    // 1. CLONE-STACK: 6 stacked full-width strips slamming down screen (ref1 "啊？"/"？？？")
    if (motion === "clone-stack") {
      const rowCount = 6;
      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            flexDirection: "column",
            justifyContent: "center",
            gap: 22,
            zIndex: 10,
          }}
        >
          {Array.from({ length: rowCount }, (_, row) => {
            const rowFrame = localFrame - row * 2;
            const visible = rowFrame >= 0;
            const sp = visible
              ? spring({
                  frame: rowFrame,
                  fps,
                  config: { damping: 14, stiffness: 320, mass: 0.6 },
                })
              : 0;
            const dir = row % 2 === 0 ? 1 : -1;
            const slideX = visible ? interpolate(sp, [0, 1], [dir * 160, 0]) : dir * 160;
            const beatShift = dir * beatKick * 12;
            const sc = visible ? interpolate(sp, [0, 1], [0.92, 1.02]) : 0.92;
            return (
              <div
                key={row}
                style={{
                  opacity: visible ? Math.min(1, rowFrame / 2) : 0,
                  transform: `translateX(${(slideX + beatShift).toFixed(1)}px) scale(${sc.toFixed(3)})`,
                  transformOrigin: "center center",
                }}
              >
                <StripCardContent
                  cues={[leadCue]}
                  scene={scene}
                  showNavBar={false}
                  participants={participants}
                  palette={effectivePalette}
                  assetBaseUrl={assetBaseUrl}
                  wallpaperStyle={wallpaperStyle}
                  frame={frame}
                  fps={fps}
                  timeSec={timeSec}
                  disableBubbleEntrance
                />
              </div>
            );
          })}
        </div>
      );
    }

    // 2. STAMP-PILE: 5 overlapping zoomed bubble cards slamming across screen (ref1 "我错了")
    if (motion === "stamp-pile") {
      const stamps = [
        { x: -120, y: -330, rot: -4.5, delay: 0, sc: 1.18 },
        { x: 140, y: -155, rot: 3.8, delay: 3, sc: 1.24 },
        { x: -65, y: 20, rot: -2.2, delay: 6, sc: 1.3 },
        { x: 115, y: 195, rot: 4.2, delay: 9, sc: 1.26 },
        { x: -30, y: 345, rot: -3.0, delay: 12, sc: 1.34 },
      ];
      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          {stamps.map((st, idx) => {
            const f = localFrame - st.delay;
            if (f < 0) return null;
            const sp = spring({
              frame: f,
              fps,
              config: { damping: 11, stiffness: 360, mass: 0.55 },
            });
            const sc = interpolate(sp, [0, 1], [st.sc * 1.55, st.sc]) + beatKick * 0.04;
            const op = Math.min(1, f / 2);
            return (
              <div
                key={idx}
                style={{
                  position: "absolute",
                  opacity: op,
                  transform: `translate(${st.x}px, ${st.y}px) rotate(${st.rot}deg) scale(${sc.toFixed(3)})`,
                  boxShadow: "0 20px 52px rgba(0,0,0,0.62)",
                  border: "4px solid rgba(0,0,0,0.18)",
                }}
              >
                <StripCardContent
                  cues={[leadCue]}
                  scene={scene}
                  showNavBar={false}
                  participants={participants}
                  palette={effectivePalette}
                  assetBaseUrl={assetBaseUrl}
                  wallpaperStyle={wallpaperStyle}
                  frame={frame}
                  fps={fps}
                  timeSec={timeSec}
                  disableBubbleEntrance
                />
              </div>
            );
          })}
        </div>
      );
    }

    // 3. ECHO-TRAIL: Main centered strip + 2 expanding ghost echoes above & below (ref2 1:19)
    if (motion === "echo-trail") {
      const enter = spring({
        frame: localFrame,
        fps,
        config: { damping: 14, stiffness: 280, mass: 0.65 },
      });
      const spread = interpolate(enter, [0, 1], [20, 185]) + beatKick * 28;
      const mainScale = interpolate(enter, [0, 1], [0.82, 1.04]) + beatKick * 0.03;
      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          {/* Top ghost */}
          <div
            style={{
              position: "absolute",
              opacity: 0.42,
              transform: `translateY(${(-spread).toFixed(1)}px) scale(${(mainScale * 0.94).toFixed(3)})`,
              filter: "blur(1.2px)",
            }}
          >
            {baseCard(true)}
          </div>
          {/* Bottom ghost */}
          <div
            style={{
              position: "absolute",
              opacity: 0.42,
              transform: `translateY(${spread.toFixed(1)}px) scale(${(mainScale * 0.94).toFixed(3)})`,
              filter: "blur(1.2px)",
            }}
          >
            {baseCard(true)}
          </div>
          {/* Crisp main strip */}
          <div
            style={{
              position: "relative",
              transform: `scale(${mainScale.toFixed(3)})`,
            }}
          >
            {baseCard(false)}
          </div>
        </div>
      );
    }

    // 4. PAN-SCAN: Extreme 2.25x close-up sweeping smoothly left-to-right across the sung line! (ref1 1:14, ref2 1:29)
    if (motion === "pan-scan") {
      const zoomIn = interpolate(localSec, [0, 0.16], [1.25, 2.28], {
        easing: Easing.out(Easing.cubic),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const zoomCreep = interpolate(cueProgress, [0, 1], [0, 0.18]);
      const finalScale = zoomIn + zoomCreep + beatKick * 0.05;

      // Sweep pan from left side of bubble to right side of bubble synced to cue duration
      const panT = interpolate(cueProgress, [0.06, 0.92], [0, 1], {
        easing: Easing.inOut(Easing.sin),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      // For self (right-aligned) vs other (left-aligned), adjust pan start/end so text stays dead-center
      const startX = isSelfLead ? 120 : 390;
      const endX = isSelfLead ? -390 : -260;
      const panX = interpolate(panT, [0, 1], [startX, endX]);

      // Subtle intense vocal tremor on climax
      const tremorAmp = leadCue.energy === "climax" ? 9 : 3;
      const tremX = Math.sin(frame * 2.8) * tremorAmp;
      const tremY = Math.cos(frame * 3.3) * (tremorAmp * 0.65);

      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              transform: `translate(${(panX + tremX).toFixed(1)}px, ${tremY.toFixed(1)}px) scale(${finalScale.toFixed(3)})`,
              transformOrigin: "center center",
            }}
          >
            {baseCard(true)}
          </div>
        </div>
      );
    }

    // 5. WIPE-REVEAL: Crisp left-to-right mask reveal synced to vocal pacing (ref1 0:16)
    if (motion === "wipe-reveal") {
      const revealP = interpolate(cueProgress, [0, 0.68], [0, 1], {
        easing: Easing.out(Easing.quad),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const rightClipPct = (1 - revealP) * 84;
      const sc = interpolate(cueProgress, [0, 1], [1.0, 1.07]);
      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              transform: `scale(${sc.toFixed(3)})`,
              clipPath: `inset(0 ${rightClipPct.toFixed(1)}% 0 0)`,
            }}
          >
            {baseCard(true)}
          </div>
        </div>
      );
    }

    // 6. WAVE-RIBBON: Pixel-sharp 24-column sine-wave flag distortion! (ref1 0:08, 1:01)
    if (motion === "wave-ribbon") {
      const slices = 24;
      const enter = spring({
        frame: localFrame,
        fps,
        config: { damping: 16, stiffness: 220, mass: 0.7 },
      });
      const waveAmp = 34 * Math.min(1, enter) + beatKick * 10;
      const tilt = Math.sin(timeSec * 2.8) * 2.4;

      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              position: "relative",
              width: 1080,
              height: 440,
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              transform: `scale(${interpolate(enter, [0, 1], [0.88, 1.02]).toFixed(3)}) rotate(${tilt.toFixed(2)}deg)`,
            }}
          >
            {Array.from({ length: slices }, (_, i) => {
              const leftPct = (i / slices) * 100;
              // Slight 0.35% overlap prevents subpixel hairlines between columns
              const rightPct = Math.max(0, 100 - ((i + 1) / slices) * 100 - 0.35);
              const dy = Math.sin((i / slices) * Math.PI * 2.2 - timeSec * 6.4) * waveAmp;
              return (
                <div
                  key={i}
                  style={{
                    position: "absolute",
                    left: 0,
                    right: 0,
                    display: "flex",
                    alignItems: "center",
                    justifyContent: "center",
                    clipPath: `inset(-40px ${rightPct.toFixed(2)}% -40px ${leftPct.toFixed(2)}%)`,
                    transform: `translateY(${dy.toFixed(1)}px)`,
                  }}
                >
                  {baseCard(true)}
                </div>
              );
            })}
          </div>
        </div>
      );
    }

    // 7. PAGE-CURL: 3D curved corner peel / page-curl unfurl (ref1 0:02, 1:23, 1:54)
    if (motion === "page-curl") {
      const p = interpolate(localSec, [0, 0.34], [0, 1], {
        easing: Easing.bezier(0.18, 0.96, 0.3, 1),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const rotY = interpolate(p, [0, 1], [-72, 0]);
      const rotX = interpolate(p, [0, 1], [28, 0]);
      const skewY = interpolate(p, [0, 1], [-18, 0]);
      const tx = interpolate(p, [0, 1], [240, 0]);
      const sc = interpolate(p, [0, 1], [0.76, 1.02]) + beatKick * 0.025;
      const sheenX = interpolate(p, [0, 1], [-30, 125]);
      const sheenOp = p < 0.92 ? Math.sin(p * Math.PI) * 0.65 : 0;

      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              position: "relative",
              transform: `perspective(1200px) translateX(${tx.toFixed(1)}px) rotateY(${rotY.toFixed(1)}deg) rotateX(${rotX.toFixed(1)}deg) skewY(${skewY.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
              transformOrigin: "left center",
              opacity: Math.min(1, localFrame / 2),
              overflow: "hidden",
            }}
          >
            {baseCard(true)}
            {sheenOp > 0.01 && (
              <div
                style={{
                  position: "absolute",
                  inset: 0,
                  pointerEvents: "none",
                  opacity: sheenOp,
                  background: `linear-gradient(108deg, transparent ${sheenX - 20}%, rgba(255,255,255,0.85) ${sheenX}%, rgba(0,0,0,0.22) ${sheenX + 8}%, transparent ${sheenX + 24}%)`,
                }}
              />
            )}
          </div>
        </div>
      );
    }

    // 8. WHIP-SLIDE: High-speed horizontal whip-in with motion-blur smear trails (ref1 0:26, ref2 0:47)
    if (motion === "whip-slide") {
      const dir = isSelfLead ? 1 : -1;
      const sp = spring({
        frame: localFrame,
        fps,
        config: { damping: 14, stiffness: 310, mass: 0.58 },
      });
      const tx = interpolate(sp, [0, 1], [dir * 1050, 0]);
      const skewX = interpolate(sp, [0, 1], [-dir * 26, 0]);
      const smearStrength = interpolate(localFrame, [0, 7], [1, 0], {
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const sc = 1.02 + beatKick * 0.03;

      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          {smearStrength > 0.05 && (
            <>
              <div
                style={{
                  position: "absolute",
                  opacity: smearStrength * 0.35,
                  transform: `translateX(${(tx + dir * 130 * smearStrength).toFixed(1)}px) skewX(${skewX.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
                  filter: "blur(6px)",
                }}
              >
                {baseCard(true)}
              </div>
              <div
                style={{
                  position: "absolute",
                  opacity: smearStrength * 0.22,
                  transform: `translateX(${(tx + dir * 250 * smearStrength).toFixed(1)}px) skewX(${skewX.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
                  filter: "blur(12px)",
                }}
              >
                {baseCard(true)}
              </div>
            </>
          )}
          <div
            style={{
              transform: `translateX(${tx.toFixed(1)}px) skewX(${skewX.toFixed(1)}deg) scale(${sc.toFixed(3)})`,
            }}
          >
            {baseCard(true)}
          </div>
        </div>
      );
    }

    // 9. DIAG-TILT: Dramatic 22°–35° diagonal slide with mirrored edge strip (ref1 0:46)
    if (motion === "diag-tilt") {
      const sign = isSelfLead ? -1 : 1;
      const enter = spring({
        frame: localFrame,
        fps,
        config: { damping: 16, stiffness: 250, mass: 0.7 },
      });
      const rot = interpolate(cueProgress, [0, 1], [sign * 13, sign * 24]);
      const sc = interpolate(enter, [0, 1], [0.85, 1.12]) + beatKick * 0.03;
      const tx = interpolate(enter, [0, 1], [sign * -240, 0]);
      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          <div
            style={{
              position: "relative",
              transform: `translateX(${tx.toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${sc.toFixed(3)})`,
            }}
          >
            {baseCard(true)}
            {/* Mirrored edge continuation like ref1 0:47 */}
            <div
              style={{
                position: "absolute",
                top: 0,
                left: sign > 0 ? "100%" : "-100%",
                opacity: 0.55,
                transform: "scaleX(-1)",
              }}
            >
              {baseCard(true)}
            </div>
          </div>
        </div>
      );
    }

    // 10. MIRROR-TILE: Tilted 3x3 scrolling tiled wall (ref1 1:40)
    if (motion === "mirror-tile") {
      const driftX = interpolate(cueProgress, [0, 1], [-80, 80]);
      const driftY = interpolate(cueProgress, [0, 1], [60, -60]);
      const sc = interpolate(cueProgress, [0, 0.25, 1], [0.95, 0.56, 0.62]);
      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            overflow: "hidden",
            zIndex: 10,
          }}
        >
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(3, 1080px)",
              gap: 36,
              transform: `translate(${driftX.toFixed(1)}px, ${driftY.toFixed(1)}px) rotate(-11deg) scale(${sc.toFixed(3)})`,
              transformOrigin: "center center",
            }}
          >
            {Array.from({ length: 9 }, (_, idx) => (
              <div key={idx} style={{ opacity: idx === 4 ? 1 : 0.78 }}>
                {baseCard(true)}
              </div>
            ))}
          </div>
        </div>
      );
    }

    // 11. RGB-SCREAM: High-intensity vocal RGB chromatic split + continuous vocal tremor (ref1 0:11, 0:56, 1:29; ref2 1:00)
    if (motion === "rgb-scream") {
      const zoom = interpolate(cueProgress, [0, 0.15, 1], [1.0, 1.18, 1.28], {
        easing: Easing.out(Easing.quad),
        extrapolateLeft: "clamp",
        extrapolateRight: "clamp",
      });
      const intensity = leadCue.energy === "climax" ? 1.0 : 0.72;
      const shakeX =
        (Math.sin(frame * 3.7) * 14 + Math.cos(frame * 6.1) * 7) * intensity;
      const shakeY =
        (Math.cos(frame * 4.3) * 11 + Math.sin(frame * 5.2) * 5) * intensity;
      const splitX = (14 + beatKick * 16) * intensity * (frame % 2 === 0 ? 1 : -1);
      const splitY = (4 + beatKick * 6) * intensity;
      const rot = Math.sin(frame * 2.9) * 1.8 * intensity;

      return (
        <div
          style={{
            position: "absolute",
            inset: 0,
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 10,
          }}
        >
          {/* Cyan/Green chromatic ghost */}
          <div
            style={{
              position: "absolute",
              opacity: 0.72,
              mixBlendMode: "screen",
              transform: `translate(${(shakeX - splitX).toFixed(1)}px, ${(shakeY - splitY).toFixed(1)}px) rotate(${rot.toFixed(2)}deg) scale(${zoom.toFixed(3)})`,
              filter: "drop-shadow(-8px 0 0 #00F5D4) hue-rotate(120deg) saturate(2.4)",
            }}
          >
            {baseCard(true)}
          </div>
          {/* Magenta/Red chromatic ghost */}
          <div
            style={{
              position: "absolute",
              opacity: 0.72,
              mixBlendMode: "screen",
              transform: `translate(${(shakeX + splitX).toFixed(1)}px, ${(shakeY + splitY).toFixed(1)}px) rotate(${(-rot).toFixed(2)}deg) scale(${zoom.toFixed(3)})`,
              filter: "drop-shadow(8px 0 0 #FF0055) hue-rotate(-50deg) saturate(2.6)",
            }}
          >
            {baseCard(true)}
          </div>
          {/* Main vibrating crisp strip */}
          <div
            style={{
              position: "relative",
              transform: `translate(${shakeX.toFixed(1)}px, ${shakeY.toFixed(1)}px) rotate(${(rot * 0.5).toFixed(2)}deg) scale(${zoom.toFixed(3)})`,
            }}
          >
            {baseCard(true)}
          </div>
        </div>
      );
    }

    // 12. POP (default): Snappy centered spring pop-in with gentle zoom creep & beat breath
    const enter = spring({
      frame: localFrame,
      fps,
      config: { damping: 14, stiffness: 280, mass: 0.68 },
    });
    const sc =
      interpolate(enter, [0, 1], [0.86, 1.0]) +
      interpolate(cueProgress, [0, 1], [0, 0.04]) +
      beatKick * 0.025;
    const ty = interpolate(enter, [0, 1], [32, 0]);
    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          zIndex: 10,
        }}
      >
        <div
          style={{
            transform: `translateY(${ty.toFixed(1)}px) scale(${sc.toFixed(3)})`,
            opacity: Math.min(1, localFrame / 2),
          }}
        >
          {baseCard(false)}
        </div>
      </div>
    );
  };

  return (
    <div
      style={{
        width: "100%",
        height: "100%",
        position: "relative",
        overflow: "hidden",
        backgroundColor: "#000000",
      }}
    >
      {/* Layer 1: Full-screen emotional VFX backdrop (fire, hearts, speedlines, sparks, impact) */}
      <StripVfxLayer
        vfx={leadCue.vfx}
        elapsedSec={localSec}
        durationSec={cueDur}
        timeSec={timeSec}
        bpm={bpm}
        seed={seedNum}
      />

      {/* Layer 2: Active viral motion chat strip */}
      {renderMotionStage()}

      {/* Layer 3: Independent reaction meme / sticker companion */}
      <MemeCompanionLayer
        meme={leadCue.meme}
        assetBaseUrl={assetBaseUrl}
        localFrame={localFrame}
        fps={fps}
        timeSec={timeSec}
        bpm={bpm}
      />
    </div>
  );
};
