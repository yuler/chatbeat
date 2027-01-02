import React from "react";
import { Easing, interpolate } from "remotion";
import type { FeaturedStripVfxBackdrop } from "@chatbeat/shared";

interface StripVfxLayerProps {
  vfx: FeaturedStripVfxBackdrop;
  elapsedSec: number;
  durationSec: number;
  timeSec: number;
  bpm: number;
  seed: number;
}

function seededRand(seed: number): number {
  const x = Math.sin(seed * 12.9898 + 78.233) * 43758.5453;
  return x - Math.floor(x);
}

/**
 * Full-screen deterministic emotional VFX backdrop for Strip Stage.
 * Purely frame/time driven SVG + CSS layers (zero flicker in headless Chromium).
 */
export const StripVfxLayer: React.FC<StripVfxLayerProps> = ({
  vfx,
  elapsedSec,
  durationSec,
  timeSec,
  bpm,
  seed,
}) => {
  if (vfx === "none") return null;

  const safeBpm = bpm > 40 ? bpm : 120;
  const beatPhase = ((timeSec * safeBpm) / 60) % 1;
  const beatPulse = Math.pow(Math.max(0, 1 - beatPhase * 3.5), 2);
  const fadeIn = interpolate(elapsedSec, [0, 0.12], [0, 1], {
    extrapolateLeft: "clamp",
    extrapolateRight: "clamp",
  });
  const fadeOut =
    durationSec > 0.35
      ? interpolate(elapsedSec, [durationSec - 0.16, durationSec], [1, 0.85], {
          extrapolateLeft: "clamp",
          extrapolateRight: "clamp",
        })
      : 1;
  const alpha = fadeIn * fadeOut;

  if (vfx === "fire") {
    // Raging red flame aura + rising embers (ref2 "你神经病是吧 遛狗呢")
    const embers = Array.from({ length: 28 }, (_, i) => {
      const rx = seededRand(seed + i * 7.1);
      const speed = 0.35 + seededRand(seed + i * 13.7) * 0.55;
      const offset = seededRand(seed + i * 19.3);
      const progress = (offset + timeSec * speed) % 1;
      const x = rx * 100 + Math.sin(timeSec * 4 + i) * 3.5;
      const y = 108 - progress * 116;
      const size = 8 + seededRand(seed + i * 29.1) * 18;
      const op = Math.sin(progress * Math.PI) * 0.9;
      return { x, y, size, op, warm: i % 3 === 0 };
    });

    const tongues = Array.from({ length: 12 }, (_, i) => {
      const baseX = (i / 11) * 108 - 4;
      const sway = Math.sin(timeSec * 6.5 + i * 1.4) * 36;
      const tall = 480 + Math.sin(timeSec * 8.2 + i * 2.1) * 140 + beatPulse * 120;
      const isTop = i % 2 === 1;
      return { baseX, sway, tall, isTop };
    });

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: alpha,
          pointerEvents: "none",
          overflow: "hidden",
          background:
            "radial-gradient(ellipse at 50% 50%, #3A0202 0%, #7A0505 42%, #1C0000 100%)",
        }}
      >
        <svg
          width="1080"
          height="1920"
          viewBox="0 0 1080 1920"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        >
          <defs>
            <radialGradient id={`fire-core-${seed}`} cx="50%" cy="50%" r="55%">
              <stop offset="0%" stopColor="#FF9A2E" stopOpacity="0.65" />
              <stop offset="45%" stopColor="#E11D1D" stopOpacity="0.52" />
              <stop offset="100%" stopColor="#260000" stopOpacity="0" />
            </radialGradient>
            <linearGradient id={`flame-up-${seed}`} x1="0" y1="1" x2="0" y2="0">
              <stop offset="0%" stopColor="#FFE066" stopOpacity="0.95" />
              <stop offset="32%" stopColor="#FF4D00" stopOpacity="0.88" />
              <stop offset="72%" stopColor="#B80000" stopOpacity="0.55" />
              <stop offset="100%" stopColor="#3B0000" stopOpacity="0" />
            </linearGradient>
            <linearGradient id={`flame-down-${seed}`} x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="#FF9436" stopOpacity="0.85" />
              <stop offset="45%" stopColor="#CC0000" stopOpacity="0.68" />
              <stop offset="100%" stopColor="#3B0000" stopOpacity="0" />
            </linearGradient>
            <filter id={`fire-blur-${seed}`} x="-20%" y="-20%" width="140%" height="140%">
              <feGaussianBlur stdDeviation="24" />
            </filter>
          </defs>

          {/* Pulsing heat core */}
          <ellipse
            cx="540"
            cy="960"
            rx={620 + beatPulse * 90}
            ry={880 + beatPulse * 110}
            fill={`url(#fire-core-${seed})`}
          />

          {/* Roaring flame columns top & bottom */}
          <g filter={`url(#fire-blur-${seed})`}>
            {tongues.map((t, idx) => {
              const cx = (t.baseX / 100) * 1080;
              if (!t.isTop) {
                return (
                  <path
                    key={idx}
                    d={`M ${cx - 170} 1960 Q ${cx + t.sway} ${1920 - t.tall * 0.55} ${cx + t.sway * 0.6} ${1920 - t.tall} Q ${cx + 140} ${1920 - t.tall * 0.45} ${cx + 170} 1960 Z`}
                    fill={`url(#flame-up-${seed})`}
                  />
                );
              }
              return (
                <path
                  key={idx}
                  d={`M ${cx - 170} -40 Q ${cx - t.sway} ${t.tall * 0.5} ${cx + t.sway * 0.5} ${t.tall * 0.85} Q ${cx + 150} ${t.tall * 0.4} ${cx + 170} -40 Z`}
                  fill={`url(#flame-down-${seed})`}
                />
              );
            })}
          </g>

          {/* Rising glowing embers */}
          {embers.map((e, idx) => (
            <circle
              key={`emb-${idx}`}
              cx={(e.x / 100) * 1080}
              cy={(e.y / 100) * 1920}
              r={e.size * (0.7 + beatPulse * 0.45)}
              fill={e.warm ? "#FFE57F" : "#FF5722"}
              opacity={e.op}
            />
          ))}
        </svg>
      </div>
    );
  }

  if (vfx === "hearts") {
    // Floating glowing pink hearts & soft bokeh (ref2 "我俩又和好了🫶")
    const hearts = Array.from({ length: 24 }, (_, i) => {
      const rx = 6 + seededRand(seed + i * 11.3) * 88;
      const speed = 0.16 + seededRand(seed + i * 5.7) * 0.24;
      const offset = seededRand(seed + i * 17.9);
      const prog = (offset + timeSec * speed) % 1;
      const x = rx + Math.sin(timeSec * 2.6 + i * 1.3) * 4;
      const y = 108 - prog * 116;
      const size = 28 + seededRand(seed + i * 23.1) * 58;
      const rot = Math.sin(timeSec * 3.1 + i) * 18;
      const op = Math.sin(prog * Math.PI) * 0.88;
      const pink = i % 3 === 0 ? "#FF7AB8" : i % 3 === 1 ? "#FFB3D9" : "#FF4D8D";
      return { x, y, size, rot, op, pink };
    });

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: alpha,
          pointerEvents: "none",
          overflow: "hidden",
          background:
            "radial-gradient(ellipse at 50% 48%, rgba(255, 77, 141, 0.34) 0%, rgba(122, 18, 64, 0.32) 48%, #090308 100%)",
        }}
      >
        <svg
          width="1080"
          height="1920"
          viewBox="0 0 1080 1920"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        >
          <defs>
            <filter id={`heart-glow-${seed}`} x="-40%" y="-40%" width="180%" height="180%">
              <feGaussianBlur stdDeviation="8" result="b" />
              <feMerge>
                <feMergeNode in="b" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>
          {hearts.map((h, idx) => {
            const cx = (h.x / 100) * 1080;
            const cy = (h.y / 100) * 1920;
            const s = (h.size / 24) * (1 + beatPulse * 0.14);
            return (
              <g
                key={idx}
                transform={`translate(${cx.toFixed(1)}, ${cy.toFixed(1)}) rotate(${h.rot.toFixed(1)}) scale(${s.toFixed(2)})`}
                opacity={h.op}
                filter={`url(#heart-glow-${seed})`}
              >
                <path
                  d="M0 7 C-10 -2 -14 -10 -7 -14 C-3 -16 0 -12 0 -9 C0 -12 3 -16 7 -14 C14 -10 10 -2 0 7 Z"
                  fill={h.pink}
                />
              </g>
            );
          })}
        </svg>
      </div>
    );
  }

  if (vfx === "speedlines") {
    // Anime hyperspace speedlines + expanding neon shockwave rings (ref2 "我现在血压很高！")
    const rayCount = 68;
    const rays = Array.from({ length: rayCount }, (_, i) => {
      const angle = (i / rayCount) * Math.PI * 2 + Math.sin(timeSec * 14 + i) * 0.012;
      const pulse = (seededRand(seed + i * 9.7) + timeSec * 4.5) % 1;
      const innerR = 170 + pulse * 190;
      const outerR = 1350;
      const spread = 0.014 + seededRand(seed + i * 3.3) * 0.022;
      const x1 = 540 + Math.cos(angle) * innerR;
      const y1 = 960 + Math.sin(angle) * innerR;
      const x2 = 540 + Math.cos(angle - spread) * outerR;
      const y2 = 960 + Math.sin(angle - spread) * outerR;
      const x3 = 540 + Math.cos(angle + spread) * outerR;
      const y3 = 960 + Math.sin(angle + spread) * outerR;
      const palette = ["#FF2A6D", "#05D9E8", "#FFFFFF", "#7B2CBF", "#FF3864"];
      const color = palette[i % palette.length];
      const op = 0.45 + seededRand(seed + i * 5.1) * 0.5;
      return { points: `${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${x3.toFixed(1)},${y3.toFixed(1)}`, color, op };
    });

    const rings = [0, 0.33, 0.66].map((offset, idx) => {
      const p = (timeSec * 1.4 + offset) % 1;
      const r = 120 + Easing.out(Easing.quad)(p) * 860;
      const op = (1 - p) * 0.85;
      return { r, op, color: idx % 2 === 0 ? "#FF2A6D" : "#05D9E8" };
    });

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: alpha,
          pointerEvents: "none",
          overflow: "hidden",
          background:
            "radial-gradient(circle at 50% 50%, #090617 0%, #1B0633 55%, #070312 100%)",
        }}
      >
        <svg
          width="1080"
          height="1920"
          viewBox="0 0 1080 1920"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        >
          <defs>
            <filter id={`ring-glow-${seed}`} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="12" result="g" />
              <feMerge>
                <feMergeNode in="g" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {rays.map((ray, idx) => (
            <polygon key={idx} points={ray.points} fill={ray.color} opacity={ray.op} />
          ))}

          {/* Expanding shockwave rings */}
          {rings.map((ring, idx) => (
            <circle
              key={`ring-${idx}`}
              cx="540"
              cy="960"
              r={ring.r}
              fill="none"
              stroke={ring.color}
              strokeWidth={18 + beatPulse * 14}
              opacity={ring.op}
              filter={`url(#ring-glow-${seed})`}
            />
          ))}

          {/* Center contrast vignette so zoomed text remains razor sharp */}
          <radialGradient id={`center-vign-${seed}`} cx="50%" cy="50%" r="40%">
            <stop offset="0%" stopColor="#05050A" stopOpacity="0.86" />
            <stop offset="65%" stopColor="#05050A" stopOpacity="0.4" />
            <stop offset="100%" stopColor="#05050A" stopOpacity="0" />
          </radialGradient>
          <circle cx="540" cy="960" r="460" fill={`url(#center-vign-${seed})`} />
        </svg>
      </div>
    );
  }

  if (vfx === "sparks") {
    // Blue/green electric surge & radial burst (ref2 1:24-1:25)
    const burst = interpolate(elapsedSec, [0, 0.28], [1, 0], {
      easing: Easing.out(Easing.cubic),
      extrapolateLeft: "clamp",
      extrapolateRight: "clamp",
    });

    const sparks = Array.from({ length: 34 }, (_, i) => {
      const ang = seededRand(seed + i * 4.7) * Math.PI * 2;
      const spd = 220 + seededRand(seed + i * 11.1) * 760;
      const t = (elapsedSec + seededRand(seed + i * 13.3) * 0.4) % 0.9;
      const dist = 80 + t * spd;
      const x1 = 540 + Math.cos(ang) * dist;
      const y1 = 960 + Math.sin(ang) * dist;
      const x2 = 540 + Math.cos(ang) * (dist + 48);
      const y2 = 960 + Math.sin(ang) * (dist + 48);
      const color = i % 2 === 0 ? "#38BDF8" : "#4ADE80";
      const op = (1 - t / 0.9) * 0.95;
      return { x1, y1, x2, y2, color, op };
    });

    return (
      <div
        style={{
          position: "absolute",
          inset: 0,
          opacity: alpha,
          pointerEvents: "none",
          overflow: "hidden",
          background: `radial-gradient(circle at 50% 50%, rgba(34, 197, 94, ${(0.22 + burst * 0.55).toFixed(3)}) 0%, rgba(14, 165, 233, 0.24) 40%, #030712 90%)`,
        }}
      >
        <svg
          width="1080"
          height="1920"
          viewBox="0 0 1080 1920"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
        >
          {sparks.map((sp, idx) => (
            <line
              key={idx}
              x1={sp.x1}
              y1={sp.y1}
              x2={sp.x2}
              y2={sp.y2}
              stroke={sp.color}
              strokeWidth={5 + beatPulse * 4}
              strokeLinecap="round"
              opacity={sp.op}
            />
          ))}
          {burst > 0.02 && (
            <circle
              cx="540"
              cy="960"
              r={160 + (1 - burst) * 780}
              fill="none"
              stroke="#86EFAC"
              strokeWidth={26 * burst}
              opacity={burst * 0.85}
            />
          )}
        </svg>
      </div>
    );
  }

  // "impact": Comic white action impact lines (ref2 0:46)
  const impactRays = Array.from({ length: 44 }, (_, i) => {
    const step = Math.floor(timeSec * 12);
    const angle = (i / 44) * Math.PI * 2 + seededRand(seed + step + i) * 0.06;
    const innerR = 230 + seededRand(seed + step * 3 + i * 7) * 190;
    const outerR = 1320;
    const spread = 0.01 + seededRand(seed + i * 5.3) * 0.018;
    const x1 = 540 + Math.cos(angle) * innerR;
    const y1 = 960 + Math.sin(angle) * innerR;
    const x2 = 540 + Math.cos(angle - spread) * outerR;
    const y2 = 960 + Math.sin(angle - spread) * outerR;
    const x3 = 540 + Math.cos(angle + spread) * outerR;
    const y3 = 960 + Math.sin(angle + spread) * outerR;
    return `${x1.toFixed(1)},${y1.toFixed(1)} ${x2.toFixed(1)},${y2.toFixed(1)} ${x3.toFixed(1)},${y3.toFixed(1)}`;
  });

  return (
    <div
      style={{
        position: "absolute",
        inset: 0,
        opacity: alpha,
        pointerEvents: "none",
        overflow: "hidden",
        background:
          "radial-gradient(circle at 50% 50%, #141418 0%, #050507 100%)",
      }}
    >
      <svg
        width="1080"
        height="1920"
        viewBox="0 0 1080 1920"
        style={{ position: "absolute", inset: 0, width: "100%", height: "100%" }}
      >
        {impactRays.map((pts, idx) => (
          <polygon
            key={idx}
            points={pts}
            fill="#FFFFFF"
            opacity={0.35 + beatPulse * 0.4}
          />
        ))}
      </svg>
    </div>
  );
};
