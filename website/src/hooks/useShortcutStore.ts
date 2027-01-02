import { useCallback, useSyncExternalStore } from "react";

const SHOW_KBD_STORAGE_KEY = "chatbeat:showKbdHints";

function readPersistedShowKbd(): boolean {
  try {
    const raw = localStorage.getItem(SHOW_KBD_STORAGE_KEY);
    if (raw === null) return true;
    return raw === "1" || raw === "true";
  } catch {
    return true;
  }
}

let showKbdHints = readPersistedShowKbd();
const showKbdListeners = new Set<() => void>();

export function setShowKbdHints(next: boolean): void {
  if (showKbdHints === next) return;
  showKbdHints = next;
  try {
    localStorage.setItem(SHOW_KBD_STORAGE_KEY, next ? "1" : "0");
  } catch {
    // Ignore storage errors (private mode / quota).
  }
  for (const listener of showKbdListeners) listener();
}

export function toggleShowKbdHints(): void {
  setShowKbdHints(!showKbdHints);
}

export function useShowKbdHints(): [boolean, (next: boolean) => void] {
  const value = useSyncExternalStore(
    (cb) => {
      showKbdListeners.add(cb);
      return () => {
        showKbdListeners.delete(cb);
      };
    },
    () => showKbdHints,
  );
  const setValue = useCallback((next: boolean) => {
    setShowKbdHints(next);
  }, []);
  return [value, setValue];
}

// Shortcut help dialog open state (keeps WorkspaceLayout from re-rendering).
let shortcutHelpOpen = false;
const helpListeners = new Set<() => void>();

export function setShortcutHelpOpen(open: boolean): void {
  if (shortcutHelpOpen === open) return;
  shortcutHelpOpen = open;
  for (const listener of helpListeners) listener();
}

export function toggleShortcutHelpOpen(): void {
  setShortcutHelpOpen(!shortcutHelpOpen);
}

export function useShortcutHelpOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    (cb) => {
      helpListeners.add(cb);
      return () => {
        helpListeners.delete(cb);
      };
    },
    () => shortcutHelpOpen,
  );
  const setOpen = useCallback((next: boolean) => {
    setShortcutHelpOpen(next);
  }, []);
  return [open, setOpen];
}

// Command palette open state (keeps WorkspaceLayout from re-rendering).
let commandPaletteOpen = false;
const commandPaletteListeners = new Set<() => void>();

export function getCommandPaletteOpen(): boolean {
  return commandPaletteOpen;
}

export function setCommandPaletteOpen(open: boolean): void {
  if (commandPaletteOpen === open) return;
  commandPaletteOpen = open;
  for (const listener of commandPaletteListeners) listener();
}

export function openCommandPalette(): void {
  setCommandPaletteOpen(true);
}

export function toggleCommandPaletteOpen(): void {
  setCommandPaletteOpen(!commandPaletteOpen);
}

export function useCommandPaletteOpen(): [boolean, (open: boolean) => void] {
  const open = useSyncExternalStore(
    (cb) => {
      commandPaletteListeners.add(cb);
      return () => {
        commandPaletteListeners.delete(cb);
      };
    },
    () => commandPaletteOpen,
  );
  const setOpen = useCallback((next: boolean) => {
    setCommandPaletteOpen(next);
  }, []);
  return [open, setOpen];
}

// Pending G-chord state for the bottom-right mini navigation HUD.
let pendingChord: "g" | null = null;
let chordTimer: ReturnType<typeof setTimeout> | null = null;
const chordListeners = new Set<() => void>();

export function clearPendingChord(): void {
  if (chordTimer) {
    clearTimeout(chordTimer);
    chordTimer = null;
  }
  if (pendingChord === null) return;
  pendingChord = null;
  for (const listener of chordListeners) listener();
}

export function startPendingChord(chord: "g", timeoutMs = 1200): void {
  if (chordTimer) clearTimeout(chordTimer);
  pendingChord = chord;
  for (const listener of chordListeners) listener();
  chordTimer = setTimeout(() => {
    chordTimer = null;
    pendingChord = null;
    for (const listener of chordListeners) listener();
  }, timeoutMs);
}

export function getPendingChord(): "g" | null {
  return pendingChord;
}

export function usePendingChord(): "g" | null {
  return useSyncExternalStore(
    (cb) => {
      chordListeners.add(cb);
      return () => {
        chordListeners.delete(cb);
      };
    },
    () => pendingChord,
  );
}

// Imperative action triggers for decoupled components (ProjectSwitcher, EpisodeWorkspacePage).
const projectSwitcherOpenListeners = new Set<() => void>();
export function subscribeProjectSwitcherOpen(cb: () => void): () => void {
  projectSwitcherOpenListeners.add(cb);
  return () => {
    projectSwitcherOpenListeners.delete(cb);
  };
}
export function requestOpenProjectSwitcher(): void {
  for (const cb of projectSwitcherOpenListeners) cb();
}

const toggleJsonPaneListeners = new Set<() => void>();
export function subscribeToggleJsonPane(cb: () => void): () => void {
  toggleJsonPaneListeners.add(cb);
  return () => {
    toggleJsonPaneListeners.delete(cb);
  };
}
export function requestToggleJsonPane(): boolean {
  if (toggleJsonPaneListeners.size === 0) return false;
  for (const cb of toggleJsonPaneListeners) cb();
  return true;
}

/** Test-only reset for isolated unit tests. */
export function resetShortcutStore(): void {
  clearPendingChord();
  shortcutHelpOpen = false;
  commandPaletteOpen = false;
  showKbdHints = true;
}
