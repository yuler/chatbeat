import type * as React from "react";
import { cn } from "@/lib/utils";

export type IPhoneFrameVariant =
  | "natural"
  | "black"
  | "desert"
  | "white"
  | "ultramarine"
  | "frameless";

export interface IPhoneFrameOption {
  id: IPhoneFrameVariant;
  label: string;
  model: string;
  swatch?: string;
}

export const IPHONE_FRAME_OPTIONS: readonly IPhoneFrameOption[] = [
  {
    id: "natural",
    label: "原色钛金属",
    model: "iPhone 16 Pro",
    swatch: "#c4bfb7",
  },
  {
    id: "black",
    label: "深空黑钛金属",
    model: "iPhone 16 Pro",
    swatch: "#2c2d31",
  },
  {
    id: "desert",
    label: "沙漠金钛金属",
    model: "iPhone 16 Pro",
    swatch: "#d6bda0",
  },
  {
    id: "white",
    label: "白色钛金属",
    model: "iPhone 16 Pro",
    swatch: "#eae9e4",
  },
  {
    id: "ultramarine",
    label: "群青蓝",
    model: "iPhone 16",
    swatch: "#5e74cf",
  },
  {
    id: "frameless",
    label: "无边框",
    model: "纯净画面",
  },
];

interface HardwareStyle {
  frameGradient: string;
  buttonSurface: string;
  antennaColor: string;
  chassisShadow: string;
  bezelPadding: string;
  hasCameraControl: boolean;
}

const HARDWARE_STYLES: Record<Exclude<IPhoneFrameVariant, "frameless">, HardwareStyle> = {
  natural: {
    frameGradient: "bg-gradient-to-b from-[#d8d5cf] via-[#bab5ad] to-[#9b968e]",
    buttonSurface:
      "bg-gradient-to-b from-[#d2cfc9] via-[#b4afa7] to-[#99948c] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.45)]",
    antennaColor: "bg-[#8d8880]/55",
    chassisShadow:
      "shadow-[0_22px_50px_-14px_rgba(0,0,0,0.28),0_4px_14px_-2px_rgba(0,0,0,0.12),inset_0_0_0_1px_rgba(255,255,255,0.55)]",
    bezelPadding: "p-[6px]",
    hasCameraControl: true,
  },
  black: {
    frameGradient: "bg-gradient-to-b from-[#3f4045] via-[#26272b] to-[#1a1b1e]",
    buttonSurface:
      "bg-gradient-to-b from-[#3a3b40] via-[#25262a] to-[#18191c] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.12)]",
    antennaColor: "bg-[#52535a]/45",
    chassisShadow:
      "shadow-[0_24px_54px_-14px_rgba(0,0,0,0.65),0_4px_16px_-2px_rgba(0,0,0,0.45),inset_0_0_0_1px_rgba(255,255,255,0.14)]",
    bezelPadding: "p-[6px]",
    hasCameraControl: true,
  },
  desert: {
    frameGradient: "bg-gradient-to-b from-[#e4cfb6] via-[#c9ae8f] to-[#a98d6e]",
    buttonSurface:
      "bg-gradient-to-b from-[#dfc8ad] via-[#c2a585] to-[#a18566] shadow-[inset_0_0_0_0.5px_rgba(255,248,236,0.5)]",
    antennaColor: "bg-[#95795b]/50",
    chassisShadow:
      "shadow-[0_22px_50px_-14px_rgba(92,66,38,0.34),0_4px_14px_-2px_rgba(0,0,0,0.14),inset_0_0_0_1px_rgba(255,247,235,0.58)]",
    bezelPadding: "p-[6px]",
    hasCameraControl: true,
  },
  white: {
    frameGradient: "bg-gradient-to-b from-[#f4f3ef] via-[#dcdbd6] to-[#c1c0ba]",
    buttonSurface:
      "bg-gradient-to-b from-[#efeee9] via-[#d5d4ce] to-[#b8b7b1] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.75)]",
    antennaColor: "bg-[#a7a6a0]/55",
    chassisShadow:
      "shadow-[0_22px_50px_-14px_rgba(0,0,0,0.24),0_4px_14px_-2px_rgba(0,0,0,0.1),inset_0_0_0_1px_rgba(255,255,255,0.85)]",
    bezelPadding: "p-[6px]",
    hasCameraControl: true,
  },
  ultramarine: {
    frameGradient: "bg-gradient-to-b from-[#7f93e6] via-[#5c72cd] to-[#4155ad]",
    buttonSurface:
      "bg-gradient-to-b from-[#768be0] via-[#556bc7] to-[#3c4fa6] shadow-[inset_0_0_0_0.5px_rgba(255,255,255,0.35)]",
    antennaColor: "bg-[#374896]/55",
    chassisShadow:
      "shadow-[0_22px_50px_-14px_rgba(38,52,120,0.38),0_4px_14px_-2px_rgba(0,0,0,0.16),inset_0_0_0_1px_rgba(255,255,255,0.32)]",
    bezelPadding: "p-[7px]",
    hasCameraControl: true,
  },
};

interface IPhoneProFrameProps {
  variant: IPhoneFrameVariant;
  children: React.ReactNode;
  className?: string;
}

export function IPhoneProFrame({
  variant,
  children,
  className,
}: IPhoneProFrameProps) {
  if (variant === "frameless") {
    return (
      <div
        className={cn(
          "relative inline-flex shrink-0 select-none items-center justify-center",
          className,
        )}
      >
        <div className="relative h-[624px] w-[288px] overflow-hidden rounded-[39px] border border-border/80 bg-black shadow-[0_20px_48px_-16px_rgba(0,0,0,0.28),0_4px_14px_-2px_rgba(0,0,0,0.1)]">
          {children}
        </div>
      </div>
    );
  }

  const style = HARDWARE_STYLES[variant] ?? HARDWARE_STYLES.natural;

  return (
    <div
      className={cn(
        "relative inline-flex shrink-0 select-none items-center justify-center",
        className,
      )}
    >
      {/* Left hardware buttons: Action Button + Volume Up + Volume Down */}
      <div
        aria-hidden="true"
        className={cn(
          "absolute -left-[2.5px] top-[112px] h-[24px] w-[3px] rounded-l-[2px]",
          style.buttonSurface,
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          "absolute -left-[2.5px] top-[156px] h-[48px] w-[3px] rounded-l-[2px]",
          style.buttonSurface,
        )}
      />
      <div
        aria-hidden="true"
        className={cn(
          "absolute -left-[2.5px] top-[214px] h-[48px] w-[3px] rounded-l-[2px]",
          style.buttonSurface,
        )}
      />

      {/* Right hardware buttons: Power Button + Camera Control */}
      <div
        aria-hidden="true"
        className={cn(
          "absolute -right-[2.5px] top-[170px] h-[72px] w-[3px] rounded-r-[2px]",
          style.buttonSurface,
        )}
      />
      {style.hasCameraControl && (
        <div
          aria-hidden="true"
          className={cn(
            "absolute -right-[2px] top-[420px] h-[46px] w-[2.5px] rounded-r-[2px] opacity-85",
            style.buttonSurface,
          )}
        />
      )}

      {/* Outer Chassis */}
      <div
        className={cn(
          "relative rounded-[48px] p-[3px] transition-all duration-200",
          style.frameGradient,
          style.chassisShadow,
        )}
      >
        {/* Subtle antenna bands */}
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute left-0 top-[64px] h-[3px] w-[3px]",
            style.antennaColor,
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute right-0 top-[64px] h-[3px] w-[3px]",
            style.antennaColor,
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute bottom-[64px] left-0 h-[3px] w-[3px]",
            style.antennaColor,
          )}
        />
        <span
          aria-hidden="true"
          className={cn(
            "pointer-events-none absolute bottom-[64px] right-0 h-[3px] w-[3px]",
            style.antennaColor,
          )}
        />

        {/* Uniform black bezel */}
        <div
          className={cn(
            "relative rounded-[45px] bg-[#050506] shadow-[inset_0_0_0_1px_rgba(255,255,255,0.06)]",
            style.bezelPadding,
          )}
        >
          {/* Top speaker micro-slit embedded in bezel */}
          <div
            aria-hidden="true"
            className="pointer-events-none absolute left-1/2 top-[2px] z-20 h-[2.5px] w-11 -translate-x-1/2 rounded-full bg-[#1c1c1f]"
          />

          {/* 19.5:9 iPhone Display Viewport */}
          <div className="relative h-[624px] w-[288px] overflow-hidden rounded-[39px] bg-black">
            {children}
          </div>
        </div>
      </div>
    </div>
  );
}
