import type { Character } from "@chatbeat/shared";
import { cn } from "@/lib/utils";

interface CharacterAvatarProps {
  character?: Pick<
    Character,
    "nickname" | "avatar" | "avatarColor" | "avatarText" | "updatedAt"
  > | null;
  previewSrc?: string | null;
  fallbackName?: string;
  fallbackColor?: string;
  fallbackText?: string;
  size?: "sm" | "md" | "lg" | "xl";
  className?: string;
}

const SIZE_CLASSES: Record<NonNullable<CharacterAvatarProps["size"]>, string> = {
  sm: "size-8 rounded-md text-xs",
  md: "size-10 rounded-lg text-sm",
  lg: "size-12 rounded-xl text-base",
  xl: "size-20 rounded-2xl text-2xl",
};

export function resolveCharacterAvatarUrl(
  character?: Pick<Character, "avatar" | "updatedAt"> | null,
): string | null {
  if (!character?.avatar) return null;
  const raw = character.avatar;
  if (
    raw.startsWith("http") ||
    raw.startsWith("/") ||
    raw.startsWith("data:") ||
    raw.startsWith("blob:")
  ) {
    return raw;
  }
  const cacheBust = character.updatedAt
    ? `?v=${encodeURIComponent(character.updatedAt)}`
    : "";
  return `/characters/${raw}${cacheBust}`;
}

export function CharacterAvatar({
  character,
  previewSrc,
  fallbackName,
  fallbackColor,
  fallbackText,
  size = "md",
  className,
}: CharacterAvatarProps) {
  const src =
    previewSrc !== undefined
      ? previewSrc
      : resolveCharacterAvatarUrl(character);

  const bg = fallbackColor ?? character?.avatarColor ?? "#4A90E2";
  const name = fallbackName ?? character?.nickname ?? "";
  const label =
    (fallbackText ?? character?.avatarText)?.trim() ||
    (name.trim() ? name.trim().slice(0, 1) : "?");

  if (src) {
    return (
      <div
        className={cn(
          "shrink-0 overflow-hidden bg-muted select-none",
          SIZE_CLASSES[size],
          className,
        )}
        style={{ backgroundColor: bg }}
      >
        <img
          src={src}
          alt={name || "avatar"}
          className="size-full object-cover"
        />
      </div>
    );
  }

  return (
    <div
      className={cn(
        "flex shrink-0 items-center justify-center font-bold text-white shadow-inner select-none",
        SIZE_CLASSES[size],
        className,
      )}
      style={{
        background: `linear-gradient(145deg, ${bg}, ${bg}CC)`,
      }}
    >
      {label}
    </div>
  );
}
