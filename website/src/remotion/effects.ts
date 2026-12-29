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
  /** Impact flash (shake / legacy flash) */
  impactFlashOpacity: number;
  impactRingProgress: number;
  impactChromaticPx: number;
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
 * Evaluates all active camera effects for the current frame and combines them
 * into deterministic transform + optical overlay parameters.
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
  let impactRingProgress = 0;
  let impactChromaticPx = 0;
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
    const strength = Math.max(0.2, Math.min(2, effect.intensity ?? 1));

    const fadeIn = interpolate(progress, [0, 0.08], [0, 1], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });
    const tailFade = interpolate(progress, [0.78, 1], [1, 0], {
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

    if (kind === "shake") {
      // 1. 冲击闪震: high-energy exposure hit + damped multi-axis camera shock + RGB chromatic ghost
      const hitDecay = Math.exp(-elapsed / Math.min(0.26, duration * 0.25));
      const shakeDecay = Math.exp(-elapsed / Math.max(0.25, duration * 0.36)) * tailFade;
      const rampIn = Math.min(1, elapsed / 0.035);

      // Flash peak at ~0.03s then crisp exponential rolloff
      const flashCurve =
        elapsed < 0.035
          ? elapsed / 0.035
          : Math.exp(-(elapsed - 0.035) / Math.min(0.22, duration * 0.2));
      impactFlashOpacity = Math.max(
        impactFlashOpacity,
        Math.min(0.76, flashCurve * 0.62 * strength),
      );

      // Expanding radial shock ring during first 0.42s
      if (elapsed < 0.45) {
        impactRingProgress = Math.max(impactRingProgress, elapsed / 0.45);
      }

      // Multi-frequency deterministic tremor (feels physical, not robotic sine)
      const amp = 20 * strength * rampIn * shakeDecay;
      tx += amp * (0.72 * Math.sin(frame * 2.65) + 0.38 * Math.cos(frame * 5.3));
      ty += amp * 0.78 * (0.68 * Math.cos(frame * 3.1) + 0.36 * Math.sin(frame * 6.1));
      rotateDeg +=
        1.65 * strength * rampIn * shakeDecay * (0.75 * Math.sin(frame * 2.15) + 0.25 * Math.cos(frame * 4.7));

      // Impact punch scale + edge-safe overscan
      const punchZoom = 0.085 * strength * hitDecay;
      const overscan = 0.042 * strength * shakeDecay;
      scale *= 1 + Math.max(punchZoom, overscan);

      // Chromatic dispersion ghost on impact
      impactChromaticPx = Math.max(impactChromaticPx, 16 * strength * hitDecay);
      brightness = Math.max(brightness, 1 + 0.14 * strength * hitDecay);
    } else if (kind === "zoom-punch") {
      // 2. 推镜聚焦: snappy elastic overshoot push-in + subtle Dutch tilt + focus vignette
      let z = 0;
      if (progress < 0.14) {
        // Fast push-in to slight overshoot
        z = interpolate(progress, [0, 0.14], [0, 1.14], {
          easing: Easing.out(Easing.cubic),
        });
      } else if (progress < 0.24) {
        // Elastic settle from overshoot
        z = interpolate(progress, [0.14, 0.24], [1.14, 1.0], {
          easing: Easing.inOut(Easing.quad),
        });
      } else if (progress < 0.76) {
        // Slow dramatic creep toward subject
        z = interpolate(progress, [0.24, 0.76], [1.0, 1.18]);
      } else {
        // Smooth cinematic pull-back
        z = interpolate(progress, [0.76, 1], [1.18, 0], {
          easing: Easing.inOut(Easing.cubic),
        });
      }

      scale *= 1 + 0.115 * strength * z;
      rotateDeg += 1.45 * strength * Math.min(1.1, z);
      ty -= 12 * strength * Math.min(1.1, z);
      focusVignetteOpacity = Math.max(
        focusVignetteOpacity,
        Math.min(0.55, 0.34 * strength * Math.min(1, z)),
      );
      contrast = Math.max(contrast, 1 + 0.06 * strength * Math.min(1, z));
    } else if (kind === "heartbeat") {
      // 3. 心跳暗角: realistic lub-dub cardiac double-pulse + deep crimson radial vignette
      const cycle = elapsed % 0.92;
      const lub = Math.exp(-Math.pow((cycle - 0.12) / 0.052, 2));
      const dub = 0.72 * Math.exp(-Math.pow((cycle - 0.29) / 0.058, 2));
      const pulse = Math.min(1, lub + dub) * fadeIn * tailFade;
      const envelope = fadeIn * tailFade;

      scale *= 1 + 0.044 * strength * pulse;
      ty += 4 * strength * pulse;
      heartbeatPulse = Math.max(heartbeatPulse, pulse * strength);
      heartbeatVignetteOpacity = Math.max(
        heartbeatVignetteOpacity,
        Math.min(0.68, (0.18 + 0.34 * pulse) * Math.min(1.35, strength) * envelope),
      );
      saturate = Math.max(saturate, 1 + 0.08 * pulse * strength);
    } else if (kind === "glitch") {
      // 4. 故障错位: rhythmic bursts of real horizontal clip-path slices + RGB split + scanlines
      const burstWave =
        Math.sin(elapsed * 8.4) * 0.6 +
        Math.cos(elapsed * 13.7) * 0.4;
      const isSpike = Math.sin(elapsed * 21.3) > 0.72;
      const rawBurst = burstWave > 0.12 ? (burstWave - 0.12) / 0.88 : isSpike ? 0.55 : 0;
      const g = Math.min(1, rawBurst * strength * tailFade);

      if (g > 0.04) {
        // Quantize to ~15fps glitch cadence so tears look authentically digital
        const step = Math.floor(frame / 2);
        const r1 = pseudoRand(step * 1.37);
        const r2 = pseudoRand(step * 2.91 + 7);
        const r3 = pseudoRand(step * 4.13 + 19);

        tx += (r1 - 0.5) * 26 * g;
        ty += (r2 - 0.5) * 8 * g;
        skewXDeg += (r3 - 0.5) * 4.4 * g;
        scale = Math.max(scale, 1 + 0.038 * g);
        contrast = Math.max(contrast, 1 + 0.12 * g);
        saturate = Math.max(saturate, 1 + 0.18 * g);
        glitchStrength = Math.max(glitchStrength, g);

        // Generate 3 deterministic horizontal tear slices for real DOM split rendering
        const sliceCount = g > 0.45 ? 3 : 2;
        for (let s = 0; s < sliceCount; s++) {
          const top = Math.round(10 + pseudoRand(step * 5.7 + s * 13.1) * 72);
          const height = Math.round(4 + pseudoRand(step * 8.3 + s * 7.7) * 14);
          const bottom = Math.max(0, 100 - (top + height));
          const dir = s % 2 === 0 ? 1 : -1;
          glitchSlices.push({
            topPct: top,
            bottomPct: bottom,
            offsetX: dir * Math.round((16 + pseudoRand(step * 3.1 + s) * 28) * g),
            tint: s % 2 === 0 ? "cyan" : "magenta",
            opacity: Math.min(0.88, 0.55 + 0.35 * g),
          });
        }
      }
    } else if (kind === "beat-pulse") {
      // 5. 卡点律动: BPM-locked 4-beat groove (heavy downbeat + snappy offbeats + ambient rim glow)
      const beatIndex = Math.floor(elapsed / beatSec);
      const beatInBar = beatIndex % 4;
      const beatPos = elapsed % beatSec;

      const kick = Math.exp(-(beatPos / 0.088)) * fadeIn * tailFade;
      const rebound = Math.exp(-Math.pow((beatPos - 0.12) / 0.06, 2)) * 0.22 * fadeIn * tailFade;

      const beatWeight =
        beatInBar === 0 ? 1.32 : beatInBar === 2 ? 1.1 : 0.82;
      const amp = kick * strength * beatWeight;

      scale *= 1 + 0.036 * amp - 0.008 * rebound * strength;
      ty -= 6.5 * amp - 3 * rebound * strength;
      const tiltDir = beatIndex % 2 === 0 ? 1 : -1;
      rotateDeg += tiltDir * 0.42 * amp;

      beatKick = Math.max(beatKick, Math.min(1.4, amp));
      beatGlowOpacity = Math.max(
        beatGlowOpacity,
        Math.min(0.46, 0.24 * amp),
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
    impactRingProgress,
    impactChromaticPx,
    focusVignetteOpacity,
    heartbeatVignetteOpacity,
    heartbeatPulse,
    glitchStrength,
    glitchSlices,
    beatGlowOpacity,
    beatKick,
  };
}
