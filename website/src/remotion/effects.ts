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
  rotateYDeg: number;
  skewXDeg: number;
  /** Transform origin in percentage (0-100) for focal-point zoom/twist */
  originX: number;
  originY: number;
  contrast: number;
  saturate: number;
  brightness: number;
  /** Brief subtle impact flash (shake / twist) */
  impactFlashOpacity: number;
  /** Focus vignette (zoom-punch / twist) */
  focusVignetteOpacity: number;
  /** Glitch strength & real-time horizontal tear slices */
  glitchStrength: number;
  glitchSlices: GlitchSlice[];
}

function pseudoRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

/**
 * Evaluates active camera effects for the current frame.
 *
 * Curated 4 crisp, short-duration camera shots (no continuous shaking):
 * 1. `zoom-punch` (~2.0s, max 2.4s): fast focus push-in onto a focal area + vignette + crisp pull-back
 * 2. `shake`      (~0.5s, max 0.65s): short, punchy damped impact shake + subtle micro-flash
 * 3. `twist`      (~1.2s, max 1.8s): dramatic plot-twist whip-tilt + subtle 3D perspective turn + zoom
 * 4. `glitch`     (~0.5s, max 0.6s): 2 brief crisp RGB slice tear bursts + scanlines
 */
export function evaluateCameraEffects(
  activeEffects: ActiveEffectItem[],
  frame: number,
): CameraEffectFrameState {
  let tx = 0;
  let ty = 0;
  let scale = 1;
  let rotateDeg = 0;
  let rotateYDeg = 0;
  let skewXDeg = 0;
  let originX = 50;
  let originY = 48;
  let hasExplicitOrigin = false;
  let contrast = 1;
  let saturate = 1;
  let brightness = 1;

  let impactFlashOpacity = 0;
  let focusVignetteOpacity = 0;
  let glitchStrength = 0;
  const glitchSlices: GlitchSlice[] = [];

  for (const { effect, elapsed, duration } of activeEffects) {
    const kind: FeaturedCameraEffectType = normalizeCameraEffectType(effect.type);
    const strength = clamp(effect.intensity ?? 1, 0.2, 1.5);

    if (kind === "zoom-punch") {
      // 1. 聚焦推镜 (~2.0s): fast punch-in to focal area, brief steady hold, crisp pull-back
      const activeWindow = Math.min(duration, 2.4);
      if (elapsed <= activeWindow) {
        const p = elapsed / Math.max(0.1, activeWindow);

        let z = 0;
        if (p < 0.14) {
          // Fast, decisive punch-in (~0.28s for 2.0s shot)
          z = interpolate(p, [0, 0.14], [0, 1.0], {
            easing: Easing.out(Easing.cubic),
          });
        } else if (p < 0.8) {
          // Focused hold with subtle cinematic push creep
          z = interpolate(p, [0.14, 0.8], [1.0, 1.12]);
        } else {
          // Crisp pull-back (~0.40s for 2.0s shot)
          z = interpolate(p, [0.8, 1], [1.12, 0], {
            easing: Easing.inOut(Easing.cubic),
          });
        }

        if (!hasExplicitOrigin) {
          originX = clamp(effect.focusX ?? 50, 15, 85);
          originY = clamp(effect.focusY ?? 46, 15, 85);
          hasExplicitOrigin = true;
        }

        scale *= 1 + 0.19 * strength * z;
        focusVignetteOpacity = Math.max(
          focusVignetteOpacity,
          Math.min(0.32, 0.26 * strength * Math.min(1, z)),
        );
        contrast = Math.max(contrast, 1 + 0.045 * strength * Math.min(1, z));
      }
    } else if (kind === "shake") {
      // 2. 短促晃动 (~0.5s): crisp, punchy damped shock hit that settles completely
      const hitWindow = Math.min(duration, 0.65);
      if (elapsed <= hitWindow) {
        const localP = elapsed / Math.max(0.05, hitWindow);
        const decay = Math.exp(-localP * 3.8) * (1 - localP);
        const rampIn = Math.min(1, elapsed / 0.02);

        // Brief subtle impact flash (~0.12s)
        if (elapsed < 0.12) {
          const flashEnv =
            elapsed < 0.025
              ? elapsed / 0.025
              : Math.exp(-(elapsed - 0.025) / 0.045);
          impactFlashOpacity = Math.max(
            impactFlashOpacity,
            Math.min(0.2, flashEnv * 0.17 * strength),
          );
        }

        const amp = 18 * strength * rampIn * decay;
        tx += amp * (0.78 * Math.sin(frame * 2.9) + 0.22 * Math.cos(frame * 5.3));
        ty += amp * 0.65 * Math.cos(frame * 3.4);
        rotateDeg += 0.85 * strength * rampIn * decay * Math.sin(frame * 2.6);
        scale *= 1 + 0.038 * strength * rampIn * decay;
        brightness = Math.max(brightness, 1 + 0.06 * strength * decay);
      }
    } else if (kind === "twist") {
      // 3. 戏剧反转 (~1.2s): snappy whip-tilt + subtle 3D perspective turn + zoom pop
      const twistWindow = Math.min(duration, 1.8);
      if (elapsed <= twistWindow) {
        const p = elapsed / Math.max(0.1, twistWindow);

        let w = 0;
        if (p < 0.17) {
          // Fast whip into dramatic Dutch angle + perspective swing
          w = interpolate(p, [0, 0.17], [0, 1.0], {
            easing: Easing.out(Easing.cubic),
          });
        } else if (p < 0.78) {
          // Hold with slight easing tension
          w = interpolate(p, [0.17, 0.78], [1.0, 0.86]);
        } else {
          // Crisp snap back to upright
          w = interpolate(p, [0.78, 1], [0.86, 0], {
            easing: Easing.inOut(Easing.cubic),
          });
        }

        // Brief snap flash right on the reversal beat
        if (elapsed < 0.1) {
          const flashEnv =
            elapsed < 0.02 ? elapsed / 0.02 : Math.exp(-(elapsed - 0.02) / 0.04);
          impactFlashOpacity = Math.max(
            impactFlashOpacity,
            Math.min(0.15, flashEnv * 0.13 * strength),
          );
        }

        if (!hasExplicitOrigin) {
          originX = clamp(effect.focusX ?? 50, 15, 85);
          originY = clamp(effect.focusY ?? 50, 15, 85);
          hasExplicitOrigin = true;
        }

        scale *= 1 + 0.14 * strength * w;
        rotateDeg += -4.2 * strength * w;
        rotateYDeg += 7.5 * strength * w;
        focusVignetteOpacity = Math.max(
          focusVignetteOpacity,
          Math.min(0.3, 0.25 * strength * w),
        );
        contrast = Math.max(contrast, 1 + 0.06 * strength * w);
        saturate = Math.max(saturate, 1 + 0.08 * strength * w);
      }
    } else if (kind === "glitch") {
      // 4. 瞬时故障 (~0.5s): 2 brief crisp digital RGB tear bursts
      const glitchWindow = Math.min(duration, 0.6);
      if (elapsed <= glitchWindow) {
        const localP = elapsed / Math.max(0.05, glitchWindow);
        const burstEnv =
          (localP < 0.42 ? 1 : localP > 0.58 && localP < 0.9 ? 0.78 : 0) *
          (1 - localP * 0.3);
        const g = Math.min(0.95, burstEnv * strength);

        if (g > 0.05) {
          const step = Math.floor(frame / 2);
          const r1 = pseudoRand(step * 1.37);
          const r3 = pseudoRand(step * 4.13 + 19);

          tx += (r1 - 0.5) * 14 * g;
          skewXDeg += (r3 - 0.5) * 2.4 * g;
          scale = Math.max(scale, 1 + 0.025 * g);
          contrast = Math.max(contrast, 1 + 0.09 * g);
          saturate = Math.max(saturate, 1 + 0.12 * g);
          glitchStrength = Math.max(glitchStrength, g);

          for (let s = 0; s < 3; s++) {
            const top = Math.round(12 + pseudoRand(step * 5.7 + s * 13.1) * 68);
            const height = Math.round(4 + pseudoRand(step * 8.3 + s * 7.7) * 12);
            const bottom = Math.max(0, 100 - (top + height));
            const dir = s % 2 === 0 ? 1 : -1;
            glitchSlices.push({
              topPct: top,
              bottomPct: bottom,
              offsetX: dir * Math.round((16 + pseudoRand(step * 3.1 + s) * 22) * g),
              tint: s % 2 === 0 ? "cyan" : "magenta",
              opacity: Math.min(0.84, 0.5 + 0.32 * g),
            });
          }
        }
      }
    }
  }

  return {
    tx,
    ty,
    scale,
    rotateDeg,
    rotateYDeg,
    skewXDeg,
    originX,
    originY,
    contrast,
    saturate,
    brightness,
    impactFlashOpacity,
    focusVignetteOpacity,
    glitchStrength,
    glitchSlices,
  };
}
