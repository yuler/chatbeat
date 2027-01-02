import { useEffect, useState } from "react";

export function useMediaQuery(query: string): boolean {
  const [matches, setMatches] = useState(() =>
    typeof window !== "undefined" ? window.matchMedia(query).matches : false,
  );

  useEffect(() => {
    const media = window.matchMedia(query);
    const sync = () => setMatches(media.matches);
    sync();
    media.addEventListener("change", sync);
    return () => media.removeEventListener("change", sync);
  }, [query]);

  return matches;
}

/** Phone layout: preview stacks above the editor. */
export function usePhoneLayout(): boolean {
  return useMediaQuery("(max-width: 767px)");
}

/** Below the desktop sidebar breakpoint, navigation uses a drawer. */
export function useCompactLayout(): boolean {
  return useMediaQuery("(max-width: 1023px)");
}
