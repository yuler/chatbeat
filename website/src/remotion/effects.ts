import { Easing, interpolate } from "remotion";
import {
  normalizeCameraEffectType,
  type CameraEffect,
  type FeaturedCameraEffectType,
} from "@chatbeat/shared";

export interface ActiveEffectItem {
  effect: CameraEffect;
  elapsed: number;
  duration: number;
  progress: number;
}

export interface GlitchSlice {
  topPct: number;
  bottomPct: number;
  offsetX: number;
  tint: "cyan" | "magenta";
  opacity: number;
}

export interface CameraEffectFrameState {
  tx: number;
  ty: number;
  scale: number;
  rotateDeg: number;
  skewXDeg: number;
  contrast: number;
  saturate: number;
  brightness: number;
  /** Brief subtle impact flash (shake / legacy flash) */
  impactFlashOpacity: number;
  /** Zoom-punch focus vignette */
  focusVignetteOpacity: number;
  /** Heartbeat crimson vignette & inner pulse */
  heartbeatVignetteOpacity: number;
  heartbeatPulse: number;
  /** Glitch strength & real-time horizontal tear slices */
  glitchStrength: number;
  glitchSlices: GlitchSlice[];
  /** Beat-pulse ambient rim glow & kick intensity */
  beatGlowOpacity: number;
  beatKick: number;
}

function pseudoRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Evaluates all active camera effects for the current frame with restrained,
 * eye-friendly motion:
 * - Impulse effects (`shake`, `glitch`) are strictly capped to brief 0.35s hits
 *   even when legacy scripts specify longer durations.
 * - Sustained effects (`beat-pulse`, `zoom-punch`, `heartbeat`) avoid continuous
 *   shaking or tilting, providing only subtle breathing/vignette accents.
 */
export function evaluateCameraEffects(
  activeEffects: ActiveEffectItem[],
  frame: number,
  bpm = 120,
): CameraEffectFrameState {
  let tx = 0;
  let ty = 0;
  let scale = 1;
  let rotateDeg = 0;
  let skewXDeg = 0;
  let contrast = 1;
  let saturate = 1;
  let brightness = 1;

  let impactFlashOpacity = 0;
  let focusVignetteOpacity = 0;
  let heartbeatVignetteOpacity = 0;
  let heartbeatPulse = 0;
  let glitchStrength = 0;
  const glitchSlices: GlitchSlice[] = [];
  let beatGlowOpacity = 0;
  let beatKick = 0;

  const clampedBpm = Math.max(60, Math.min(200, bpm));
  const beatSec = 60 / clampedBpm;

  for (const { effect, elapsed, duration, progress } of activeEffects) {
    const kind: FeaturedCameraEffectType = normalizeCameraEffectType(effect.type);
    const strength = Math.max(0.2, Math.min(1.5, effect.intensity ?? 1));

    const fadeIn = interpolate(progress, [0, 0.1], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const tailFade = interpolate(progress, [0.76, 1], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

    if (kind === "shake") {
      // 1. 短促微震: crisp 0.34s impulse hit that immediately settles (never continuous shaking)
      const hitWindow = Math.min(duration, 0.34);
      if (elapsed <= hitWindow) {
        const localP = elapsed / Math.max(0.05, hitWindow);
        const decay = Math.exp(-localP * 4.2) * (1 - localP);
        const rampIn = Math.min(1, elapsed / 0.025);

        // Very brief subtle flash (~0.11s)
        if (elapsed < 0.11) {
          const flashEnv =
            elapsed < 0.025
              ? elapsed / 0.025
              : Math.exp(-(elapsed - 0.025) / 0.045);
          impactFlashOpacity = Math.max(
            impactFlashOpacity,
            Math.min(0.16, flashEnv * 0.14 * strength),
          );
        }

        const amp = 7.5 * strength * rampIn * decay;
        tx += amp * (0.75 * Math.sin(frame * 2.8) + 0.25 * Math.cos(frame * 5.1));
        ty += amp * 0.65 * Math.cos(frame * 3.2);
        rotateDeg += 0.32 * strength * rampIn * decay * Math.sin(frame * 2.4);
        scale *= 1 + 0.024 * strength * rampIn * decay;
        brightness = Math.max(brightness, 1 + 0.045 * strength * decay);
      }
    } else if (kind === "zoom-punch") {
      // 2. 克制推镜: smooth, upright focus push-in (no dizzy Dutch tilt) + soft vignette
      let z = 0;
      if (progress < 0.18) {
        z = interpolate(progress, [0, 0.18], [0, 1.0], {
          easing: Easing.out(Easing.cubic),
        });
      } else if (progress < 0.78) {
        z = interpolate(progress, [0.18, 0.78], [1.0, 1.12]);
      } else {
        z = interpolate(progress, [0.78, 1], [1.12, 0], {
          easing: Easing.inOut(Easing.cubic),
        });
      }

      scale *= 1 + 0.052 * strength * z;
      focusVignetteOpacity = Math.max(
        focusVignetteOpacity,
        Math.min(0.28, 0.22 * strength * Math.min(1, z)),
      );
      contrast = Math.max(contrast, 1 + 0.03 * strength * Math.min(1, z));
    } else if (kind === "heartbeat") {
      // 3. 心跳暗角: gentle crimson radial vignette + subtle cardiac breath (zero shift)
      const cycle = elapsed % 0.92;
      const lub = Math.exp(-Math.pow((cycle - 0.12) / 0.055, 2));
      const dub = 0.68 * Math.exp(-Math.pow((cycle - 0.3) / 0.06, 2));
      const pulse = Math.min(1, lub + dub) * fadeIn * tailFade;
      const envelope = fadeIn * tailFade;

      scale *= 1 + 0.015 * strength * pulse;
      heartbeatPulse = Math.max(heartbeatPulse, pulse * strength);
      heartbeatVignetteOpacity = Math.max(
        heartbeatVignetteOpacity,
        Math.min(0.38, (0.12 + 0.2 * pulse) * Math.min(1.2, strength) * envelope),
      );
    } else if (kind === "glitch") {
      // 4. 瞬时故障: 1-2 brief crisp digital flickers right at trigger (~0.36s max)
      const glitchWindow = Math.min(duration, 0.36);
      if (elapsed <= glitchWindow) {
        const localP = elapsed / Math.max(0.05, glitchWindow);
        const burstEnv =
          (localP < 0.42 ? 1 : localP > 0.62 && localP < 0.88 ? 0.72 : 0) *
          (1 - localP * 0.35);
        const g = Math.min(0.85, burstEnv * strength);

        if (g > 0.05) {
          const step = Math.floor(frame / 2);
          const r1 = pseudoRand(step * 1.37);
          const r3 = pseudoRand(step * 4.13 + 19);

          tx += (r1 - 0.5) * 8 * g;
          skewXDeg += (r3 - 0.5) * 1.4 * g;
          scale = Math.max(scale, 1 + 0.014 * g);
          contrast = Math.max(contrast, 1 + 0.06 * g);
          glitchStrength = Math.max(glitchStrength, g);

          for (let s = 0; s < 2; s++) {
            const top = Math.round(14 + pseudoRand(step * 5.7 + s * 13.1) * 66);
            const height = Math.round(4 + pseudoRand(step * 8.3 + s * 7.7) * 10);
            const bottom = Math.max(0, 100 - (top + height));
            const dir = s % 2 === 0 ? 1 : -1;
            glitchSlices.push({
              topPct: top,
              bottomPct: bottom,
              offsetX: dir * Math.round((10 + pseudoRand(step * 3.1 + s) * 16) * g),
              tint: s % 2 === 0 ? "cyan" : "magenta",
              opacity: Math.min(0.76, 0.45 + 0.28 * g),
            });
          }
        }
      }
    } else if (kind === "beat-pulse") {
      // 5. 轻节拍呼吸: subtle BPM-locked micro-breath + soft ambient rim glow (zero sway/bounce)
      const beatIndex = Math.floor(elapsed / beatSec);
      const beatInBar = beatIndex % 4;
      const beatPos = elapsed % beatSec;

      const kick = Math.exp(-(beatPos / 0.1)) * fadeIn * tailFade;
      const beatWeight = beatInBar === 0 ? 1.15 : beatInBar === 2 ? 0.95 : 0.7;
      const amp = kick * strength * beatWeight;

      scale *= 1 + 0.012 * amp;
      beatKick = Math.max(beatKick, Math.min(1.0, amp));
      beatGlowOpacity = Math.max(
        beatGlowOpacity,
        Math.min(0.22, 0.16 * amp),
      );
    }
  }

  return {
    tx,
    ty,
    scale,
    rotateDeg,
    skewXDeg,
    contrast,
    saturate,
    brightness,
    impactFlashOpacity,
    focusVignetteOpacity,
    heartbeatVignetteOpacity,
    heartbeatPulse,
    glitchStrength,
    glitchSlices,
    beatGlowOpacity,
    beatKick,
  };
}
