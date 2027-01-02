import { defaultKeymap, history, historyKeymap } from "@codemirror/commands";
import { json } from "@codemirror/lang-json";
import {
  bracketMatching,
  foldGutter,
  foldKeymap,
  HighlightStyle,
  syntaxHighlighting,
} from "@codemirror/language";
import {
  highlightSelectionMatches,
  openSearchPanel,
  search,
  searchKeymap,
} from "@codemirror/search";
import {
  Compartment,
  EditorState,
  Prec,
  StateEffect,
  StateField,
  type Extension,
} from "@codemirror/state";
import {
  Decoration,
  drawSelection,
  EditorView,
  highlightActiveLine,
  highlightActiveLineGutter,
  keymap,
  lineNumbers,
  type DecorationSet,
} from "@codemirror/view";
import { tags } from "@lezer/highlight";
import {
  AlertCircle,
  ArrowLeftRight,
  PanelRightClose,
  RotateCcw,
  Search,
} from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import { ShortcutKbd } from "@/components/ui/kbd";
import type { StudioTheme } from "@/hooks/useStudioTheme";
import {
  locateScriptJsonTarget,
  type JsonLocateResult,
  type JsonLocateTarget,
  type JsonSyntaxErrorInfo,
  type JsonTextRange,
} from "@/lib/scriptJsonLocator";
import { withShortcutTitle } from "@/lib/shortcuts";
import { cn } from "@/lib/utils";

export interface ScriptJsonLocateRequest {
  target: JsonLocateTarget;
  seq: number;
}

interface HighlightPayload {
  primary: JsonTextRange | null;
  paired: JsonTextRange | null;
  focusedSlot: "primary" | "paired";
}

const setLocateHighlightEffect = StateEffect.define<HighlightPayload | null>();

function addRangeLineDecorations(
  doc: EditorState["doc"],
  range: JsonTextRange,
  className: string,
  out: Array<{ pos: number; deco: Decoration }>,
) {
  const safeFrom = Math.max(0, Math.min(doc.length, range.from));
  const safeTo = Math.max(safeFrom, Math.min(doc.length, range.to));
  const startLine = doc.lineAt(safeFrom).number;
  const endLine = doc.lineAt(Math.max(safeFrom, safeTo - 1)).number;
  const lineDeco = Decoration.line({ attributes: { class: className } });
  for (let lineNo = startLine; lineNo <= endLine; lineNo += 1) {
    out.push({ pos: doc.line(lineNo).from, deco: lineDeco });
  }
}

const locateHighlightField = StateField.define<DecorationSet>({
  create() {
    return Decoration.none;
  },
  update(decorations, tr) {
    let next = decorations.map(tr.changes);
    for (const effect of tr.effects) {
      if (effect.is(setLocateHighlightEffect)) {
        const payload = effect.value;
        if (!payload || (!payload.primary && !payload.paired)) {
          next = Decoration.none;
          continue;
        }
        const entries: Array<{ pos: number; deco: Decoration }> = [];
        if (payload.primary) {
          addRangeLineDecorations(
            tr.state.doc,
            payload.primary,
            payload.focusedSlot === "primary"
              ? "cm-cb-locate-primary cm-cb-locate-active"
              : "cm-cb-locate-primary",
            entries,
          );
        }
        if (payload.paired) {
          addRangeLineDecorations(
            tr.state.doc,
            payload.paired,
            payload.focusedSlot === "paired"
              ? "cm-cb-locate-paired cm-cb-locate-active"
              : "cm-cb-locate-paired",
            entries,
          );
        }
        entries.sort((a, b) => a.pos - b.pos);
        next = Decoration.set(entries.map((entry) => entry.deco.range(entry.pos)));
      }
    }
    return next;
  },
  provide: (field) => EditorView.decorations.from(field),
});

const lightHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "#0f766e" },
  { tag: tags.string, color: "#b45309" },
  { tag: tags.number, color: "#4338ca" },
  { tag: tags.bool, color: "#be123c" },
  { tag: tags.null, color: "#71717a", fontStyle: "italic" },
  { tag: tags.punctuation, color: "#71717a" },
]);

const darkHighlightStyle = HighlightStyle.define([
  { tag: tags.propertyName, color: "#5eead4" },
  { tag: tags.string, color: "#fcd34d" },
  { tag: tags.number, color: "#a5b4fc" },
  { tag: tags.bool, color: "#fda4af" },
  { tag: tags.null, color: "#a1a1aa", fontStyle: "italic" },
  { tag: tags.punctuation, color: "#a1a1aa" },
]);

function buildStudioThemeExtension(theme: StudioTheme): Extension {
  const isDark = theme === "dark";
  return [
    EditorView.theme(
      {
        "&": {
          height: "100%",
          fontSize: "12px",
          backgroundColor: "transparent",
          color: isDark ? "#e4e4e7" : "#18181b",
        },
        ".cm-scroller": {
          fontFamily:
            'ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, "Liberation Mono", monospace',
          lineHeight: "1.6",
          overflow: "auto",
        },
        ".cm-content": {
          padding: "10px 0",
          caretColor: isDark ? "#fafafa" : "#18181b",
        },
        ".cm-line": {
          padding: "0 12px 0 8px",
        },
        ".cm-gutters": {
          backgroundColor: isDark
            ? "rgba(24, 24, 27, 0.55)"
            : "rgba(244, 244, 245, 0.65)",
          color: isDark ? "#71717a" : "#a1a1aa",
          borderRight: isDark
            ? "1px solid rgba(63, 63, 70, 0.55)"
            : "1px solid rgba(228, 228, 231, 0.9)",
          userSelect: "none",
        },
        ".cm-gutterElement": {
          padding: "0 6px 0 8px",
        },
        ".cm-activeLine": {
          backgroundColor: isDark
            ? "rgba(255, 255, 255, 0.04)"
            : "rgba(24, 24, 27, 0.035)",
        },
        ".cm-activeLineGutter": {
          backgroundColor: isDark
            ? "rgba(255, 255, 255, 0.06)"
            : "rgba(24, 24, 27, 0.05)",
          color: isDark ? "#d4d4d8" : "#52525b",
        },
        ".cm-selectionBackground, ::selection": {
          backgroundColor: isDark
            ? "rgba(59, 130, 246, 0.35)"
            : "rgba(59, 130, 246, 0.2)",
        },
        "&.cm-focused .cm-selectionBackground": {
          backgroundColor: isDark
            ? "rgba(59, 130, 246, 0.42)"
            : "rgba(59, 130, 246, 0.24)",
        },
        "&.cm-focused": {
          outline: "none",
        },
        ".cm-cb-locate-primary": {
          backgroundColor: isDark
            ? "rgba(245, 158, 11, 0.16)"
            : "rgba(245, 158, 11, 0.15)",
          boxShadow: isDark
            ? "inset 3px 0 0 rgba(251, 191, 36, 0.9)"
            : "inset 3px 0 0 rgba(217, 119, 6, 0.85)",
        },
        ".cm-cb-locate-paired": {
          backgroundColor: isDark
            ? "rgba(139, 92, 246, 0.18)"
            : "rgba(139, 92, 246, 0.13)",
          boxShadow: isDark
            ? "inset 3px 0 0 rgba(167, 139, 250, 0.9)"
            : "inset 3px 0 0 rgba(124, 58, 237, 0.85)",
        },
        ".cm-cb-locate-active": {
          backgroundColor: isDark
            ? "rgba(245, 158, 11, 0.24)"
            : "rgba(245, 158, 11, 0.22)",
        },
        ".cm-cb-locate-paired.cm-cb-locate-active": {
          backgroundColor: isDark
            ? "rgba(139, 92, 246, 0.26)"
            : "rgba(139, 92, 246, 0.2)",
        },
        ".cm-panels": {
          backgroundColor: isDark ? "#18181b" : "#fafafa",
          color: isDark ? "#e4e4e7" : "#18181b",
          borderBottom: isDark
            ? "1px solid rgba(63, 63, 70, 0.8)"
            : "1px solid rgba(228, 228, 231, 1)",
        },
        ".cm-search": {
          fontSize: "12px",
          padding: "6px 10px",
          display: "flex",
          flexWrap: "wrap",
          gap: "4px 6px",
          alignItems: "center",
        },
        ".cm-search input, .cm-search button": {
          fontSize: "11px",
          borderRadius: "4px",
        },
        ".cm-search input": {
          backgroundColor: isDark ? "#09090b" : "#ffffff",
          color: isDark ? "#fafafa" : "#18181b",
          border: isDark
            ? "1px solid rgba(63, 63, 70, 0.9)"
            : "1px solid rgba(212, 212, 216, 1)",
          padding: "2px 6px",
        },
        ".cm-search button": {
          backgroundColor: isDark ? "#27272a" : "#f4f4f5",
          color: isDark ? "#e4e4e7" : "#18181b",
          border: isDark
            ? "1px solid rgba(63, 63, 70, 0.9)"
            : "1px solid rgba(212, 212, 216, 1)",
          padding: "2px 8px",
          cursor: "pointer",
        },
      },
      { dark: isDark },
    ),
    syntaxHighlighting(isDark ? darkHighlightStyle : lightHighlightStyle),
  ];
}

interface ScriptJsonEditorProps {
  value: string;
  onChange: (nextValue: string) => void;
  studioTheme: StudioTheme;
  readOnly?: boolean;
  dirty: boolean;
  syntaxError: JsonSyntaxErrorInfo | null;
  locateRequest: ScriptJsonLocateRequest | null;
  onApply: () => void;
  onDiscard: () => void;
  onCollapse?: () => void;
  className?: string;
}

export function ScriptJsonEditor({
  value,
  onChange,
  studioTheme,
  readOnly = false,
  dirty,
  syntaxError,
  locateRequest,
  onApply,
  onDiscard,
  onCollapse,
  className,
}: ScriptJsonEditorProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompartmentRef = useRef(new Compartment());
  const readOnlyCompartmentRef = useRef(new Compartment());
  const onChangeRef = useRef(onChange);
  const onApplyRef = useRef(onApply);
  const syncingExternalRef = useRef(false);

  onChangeRef.current = onChange;
  onApplyRef.current = onApply;

  const [located, setLocated] = useState<{
    result: JsonLocateResult;
    focusedSlot: "primary" | "paired";
  } | null>(null);

  // Mount CodeMirror editor once
  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        lineNumbers(),
        highlightActiveLineGutter(),
        highlightActiveLine(),
        history(),
        drawSelection(),
        EditorView.lineWrapping,
        bracketMatching(),
        foldGutter(),
        highlightSelectionMatches(),
        search({ top: true }),
        json(),
        locateHighlightField,
        themeCompartmentRef.current.of(buildStudioThemeExtension(studioTheme)),
        readOnlyCompartmentRef.current.of([
          EditorState.readOnly.of(readOnly),
          EditorView.editable.of(!readOnly),
        ]),
        Prec.highest(
          keymap.of([
            {
              key: "Mod-s",
              preventDefault: true,
              run: () => {
                onApplyRef.current();
                return true;
              },
            },
            {
              key: "Mod-Enter",
              preventDefault: true,
              run: () => {
                onApplyRef.current();
                return true;
              },
            },
          ]),
        ),
        keymap.of([
          ...searchKeymap,
          ...foldKeymap,
          ...historyKeymap,
          ...defaultKeymap,
          {
            key: "Escape",
            run: (view) => {
              view.contentDOM.blur();
              return true;
            },
          },
        ]),
        EditorView.updateListener.of((update) => {
          if (!update.docChanged || syncingExternalRef.current) return;
          onChangeRef.current(update.state.doc.toString());
        }),
      ],
    });

    const view = new EditorView({
      state,
      parent: host,
    });
    viewRef.current = view;

    return () => {
      view.destroy();
      viewRef.current = null;
    };
    // Intentionally mount once; value/theme/readOnly sync via compartments & transactions below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Sync studio theme into CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: themeCompartmentRef.current.reconfigure(
        buildStudioThemeExtension(studioTheme),
      ),
    });
  }, [studioTheme]);

  // Sync readOnly flag into CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    view.dispatch({
      effects: readOnlyCompartmentRef.current.reconfigure([
        EditorState.readOnly.of(readOnly),
        EditorView.editable.of(!readOnly),
      ]),
    });
  }, [readOnly]);

  // Sync external value changes (episode switch, timeline edit, discard) into CodeMirror
  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const currentDoc = view.state.doc.toString();
    if (currentDoc === value) return;
    syncingExternalRef.current = true;
    try {
      view.dispatch({
        changes: { from: 0, to: currentDoc.length, insert: value },
      });
    } finally {
      syncingExternalRef.current = false;
    }
  }, [value]);

  const scrollToLocatedSlot = useCallback(
    (result: JsonLocateResult, slot: "primary" | "paired") => {
      const view = viewRef.current;
      if (!view) return;
      const targetRange =
        slot === "paired"
          ? (result.paired ?? result.primary)
          : (result.primary ?? result.paired);
      const resolvedSlot: "primary" | "paired" =
        slot === "paired" && result.paired ? "paired" : "primary";

      setLocated(
        result.primary || result.paired
          ? { result, focusedSlot: resolvedSlot }
          : null,
      );

      if (!targetRange) {
        view.dispatch({
          effects: setLocateHighlightEffect.of(null),
        });
        return;
      }

      const clampedPos = Math.max(
        0,
        Math.min(view.state.doc.length, targetRange.from),
      );
      view.dispatch({
        effects: [
          setLocateHighlightEffect.of({
            primary: result.primary,
            paired: result.paired,
            focusedSlot: resolvedSlot,
          }),
          EditorView.scrollIntoView(clampedPos, { y: "center" }),
        ],
      });
    },
    [],
  );

  // React to explicit locate requests from Timeline clicks or J/K cue navigation
  useEffect(() => {
    const view = viewRef.current;
    if (!view || !locateRequest) return;
    const docText = view.state.doc.toString();
    const result = locateScriptJsonTarget(docText, locateRequest.target);
    scrollToLocatedSlot(result, "primary");
  }, [locateRequest, scrollToLocatedSlot]);

  const handleTogglePairedJump = useCallback(() => {
    const view = viewRef.current;
    if (!view || !locateRequest || !located?.result.paired) return;
    // Re-locate against latest live doc text in case user already edited lines above
    const fresh = locateScriptJsonTarget(
      view.state.doc.toString(),
      locateRequest.target,
    );
    const nextSlot = located.focusedSlot === "primary" ? "paired" : "primary";
    scrollToLocatedSlot(fresh, nextSlot);
  }, [locateRequest, located, scrollToLocatedSlot]);

  const handleJumpToError = useCallback(() => {
    const view = viewRef.current;
    if (!view || !syntaxError?.line) return;
    const safeLine = Math.max(
      1,
      Math.min(view.state.doc.lines, syntaxError.line),
    );
    const lineInfo = view.state.doc.line(safeLine);
    const colOffset = Math.max(0, (syntaxError.column ?? 1) - 1);
    const pos = Math.min(lineInfo.to, lineInfo.from + colOffset);
    view.dispatch({
      selection: { anchor: pos },
      effects: EditorView.scrollIntoView(pos, { y: "center" }),
    });
    view.focus();
  }, [syntaxError]);

  const handleOpenSearch = useCallback(() => {
    const view = viewRef.current;
    if (!view) return;
    openSearchPanel(view);
    view.focus();
  }, []);

  const hasPairedJump = Boolean(located?.result.primary && located?.result.paired);

  return (
    <div
      className={cn(
        "flex min-h-0 min-w-0 flex-1 flex-col overflow-hidden rounded-lg border border-border bg-card",
        className,
      )}
    >
      {/* JSON Pane Toolbar */}
      <div className="flex shrink-0 flex-wrap items-center justify-between gap-2 border-b border-border bg-muted/30 px-3 py-2">
        <div className="flex min-w-0 items-center gap-2">
          <span className="text-xs font-semibold text-foreground">剧本 JSON</span>

          {readOnly ? (
            <span className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-muted-foreground">
              只读
            </span>
          ) : syntaxError ? (
            <button
              type="button"
              onClick={handleJumpToError}
              title={syntaxError.message}
              className="inline-flex cursor-pointer items-center gap-1 rounded bg-destructive/15 px-1.5 py-0.5 text-[10px] font-medium text-destructive transition-colors hover:bg-destructive/25"
            >
              <AlertCircle className="size-3 shrink-0" />
              <span>
                {syntaxError.line
                  ? `语法错误 · 第 ${syntaxError.line} 行`
                  : "JSON 语法错误"}
              </span>
            </button>
          ) : dirty ? (
            <span className="rounded bg-amber-500/15 px-1.5 py-0.5 text-[10px] font-medium text-amber-700 dark:text-amber-300">
              未应用修改
            </span>
          ) : (
            <span className="text-[11px] text-muted-foreground">已同步</span>
          )}

          {hasPairedJump && (
            <Button
              type="button"
              variant="outline"
              size="xs"
              onClick={handleTogglePairedJump}
              title="词曲同句：在气泡消息与配对歌词之间切换定位，方便两处同步改错别字"
              className="h-6 border-violet-500/40 bg-violet-500/10 text-[11px] text-violet-700 hover:bg-violet-500/20 dark:text-violet-300"
            >
              <ArrowLeftRight className="size-3" />
              {located?.focusedSlot === "paired" ? "回到气泡" : "跳到配对歌词"}
            </Button>
          )}
        </div>

        <div className="flex shrink-0 items-center gap-1.5">
          {!readOnly && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={handleOpenSearch}
              title={withShortcutTitle("在 JSON 内查找 / 替换", "mod+F")}
            >
              <Search className="size-3" />
              <span className="hidden xl:inline">查找</span>
            </Button>
          )}

          {!readOnly && dirty && (
            <Button
              type="button"
              variant="ghost"
              size="xs"
              onClick={onDiscard}
              title="放弃未应用的 JSON 草稿修改"
            >
              <RotateCcw className="size-3" />
              放弃
            </Button>
          )}

          {!readOnly && (
            <Button
              type="button"
              size="xs"
              variant={dirty ? "default" : "outline"}
              disabled={!dirty}
              title={withShortcutTitle("应用 JSON 修改到预览", "mod+S")}
              onClick={onApply}
            >
              应用预览
              <ShortcutKbd
                keys="mod+S"
                kbdClassName={
                  dirty
                    ? "border-primary-foreground/25 bg-primary-foreground/15 text-primary-foreground"
                    : undefined
                }
              />
            </Button>
          )}

          {onCollapse && (
            <Button
              type="button"
              variant="ghost"
              size="icon-xs"
              onClick={onCollapse}
              title={withShortcutTitle("折叠 JSON 面板", "alt+4")}
              aria-label="折叠 JSON 面板"
            >
              <PanelRightClose className="size-3.5" />
            </Button>
          )}
        </div>
      </div>

      {/* Syntax error banner if present */}
      {!readOnly && syntaxError && (
        <div className="flex shrink-0 items-center justify-between gap-2 border-b border-destructive/20 bg-destructive/10 px-3 py-1.5 text-[11px] text-destructive">
          <span className="truncate">{syntaxError.message}</span>
          {syntaxError.line ? (
            <button
              type="button"
              onClick={handleJumpToError}
              className="shrink-0 cursor-pointer underline underline-offset-2"
            >
              定位到第 {syntaxError.line} 行
            </button>
          ) : null}
        </div>
      )}

      {/* CodeMirror mount host */}
      <div
        ref={hostRef}
        className="min-h-0 flex-1 overflow-hidden"
        aria-label="剧本 JSON 编辑器"
      />
    </div>
  );
}
