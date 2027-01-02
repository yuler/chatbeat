import { jsonLanguage } from "@codemirror/lang-json";

type SyntaxNode = ReturnType<typeof jsonLanguage.parser.parse>["topNode"];

export type JsonTargetKind = "scene" | "message" | "lyric" | "effect";

export interface JsonTextRange {
  from: number;
  to: number;
  kind: JsonTargetKind;
  label: string;
}

export type JsonLocateTarget =
  | { kind: "scene"; sceneId: string; title?: string }
  | {
      kind: "message";
      sceneId?: string;
      messageId: string;
      pairedLyricId?: string;
    }
  | { kind: "lyric"; lyricId: string }
  | { kind: "effect"; effectId: string };

export interface JsonLocateResult {
  primary: JsonTextRange | null;
  paired: JsonTextRange | null;
}

export interface JsonSyntaxErrorInfo {
  message: string;
  line?: number;
  column?: number;
  pos?: number;
}

function unquoteJsonString(raw: string): string | null {
  if (!raw.startsWith('"')) return null;
  try {
    const parsed = JSON.parse(raw);
    return typeof parsed === "string" ? parsed : null;
  } catch {
    // Fallback for malformed trailing escapes: strip outer quotes best-effort
    if (raw.length >= 2 && raw.endsWith('"')) {
      return raw.slice(1, -1);
    }
    return null;
  }
}

function getPropertyValue(
  objectNode: SyntaxNode,
  text: string,
  key: string,
): SyntaxNode | null {
  for (let child = objectNode.firstChild; child; child = child.nextSibling) {
    if (child.name !== "Property") continue;
    const nameNode = child.getChild("PropertyName");
    if (!nameNode) continue;
    const propName = unquoteJsonString(text.slice(nameNode.from, nameNode.to));
    if (propName !== key) continue;
    // The value node is the sibling after ":" (or after PropertyName skipping punctuation)
    for (let v = nameNode.nextSibling; v; v = v.nextSibling) {
      if (v.name !== ":") return v;
    }
  }
  return null;
}

function getObjectStringProp(
  objectNode: SyntaxNode,
  text: string,
  key: string,
): string | null {
  const valueNode = getPropertyValue(objectNode, text, key);
  if (!valueNode || valueNode.name !== "String") return null;
  return unquoteJsonString(text.slice(valueNode.from, valueNode.to));
}

function getArrayObjectItems(arrayNode: SyntaxNode | null): SyntaxNode[] {
  if (!arrayNode || arrayNode.name !== "Array") return [];
  const items: SyntaxNode[] = [];
  for (let child = arrayNode.firstChild; child; child = child.nextSibling) {
    if (child.name === "Object") {
      items.push(child);
    }
  }
  return items;
}

function findObjectById(
  arrayNode: SyntaxNode | null,
  text: string,
  targetId: string,
): SyntaxNode | null {
  for (const item of getArrayObjectItems(arrayNode)) {
    if (getObjectStringProp(item, text, "id") === targetId) {
      return item;
    }
  }
  return null;
}

function findRootObject(text: string): SyntaxNode | null {
  const tree = jsonLanguage.parser.parse(text);
  const root = tree.topNode;
  if (root.name === "Object") return root;
  return root.getChild("Object");
}

function findMessageNode(
  scenesArray: SyntaxNode | null,
  text: string,
  sceneId: string | undefined,
  messageId: string,
): SyntaxNode | null {
  const scenes = getArrayObjectItems(scenesArray);
  if (sceneId) {
    const matchedScene = scenes.find(
      (scene) => getObjectStringProp(scene, text, "id") === sceneId,
    );
    if (matchedScene) {
      const messagesArray = getPropertyValue(matchedScene, text, "messages");
      const found = findObjectById(messagesArray, text, messageId);
      if (found) return found;
    }
  }
  for (const scene of scenes) {
    const messagesArray = getPropertyValue(scene, text, "messages");
    const found = findObjectById(messagesArray, text, messageId);
    if (found) return found;
  }
  return null;
}

export function locateScriptJsonTarget(
  jsonText: string,
  target: JsonLocateTarget,
): JsonLocateResult {
  const root = findRootObject(jsonText);
  if (!root) return { primary: null, paired: null };

  if (target.kind === "scene") {
    const scenesArray = getPropertyValue(root, jsonText, "scenes");
    const sceneNode = findObjectById(scenesArray, jsonText, target.sceneId);
    if (!sceneNode) return { primary: null, paired: null };
    return {
      primary: {
        from: sceneNode.from,
        to: sceneNode.to,
        kind: "scene",
        label: target.title ? `场景 · ${target.title}` : `场景 ${target.sceneId}`,
      },
      paired: null,
    };
  }

  if (target.kind === "effect") {
    const effectsArray = getPropertyValue(root, jsonText, "effects");
    const effectNode = findObjectById(effectsArray, jsonText, target.effectId);
    if (!effectNode) return { primary: null, paired: null };
    return {
      primary: {
        from: effectNode.from,
        to: effectNode.to,
        kind: "effect",
        label: `特效 ${target.effectId}`,
      },
      paired: null,
    };
  }

  if (target.kind === "lyric") {
    const lyricsArray = getPropertyValue(root, jsonText, "lyrics");
    const lyricNode = findObjectById(lyricsArray, jsonText, target.lyricId);
    if (!lyricNode) return { primary: null, paired: null };
    return {
      primary: {
        from: lyricNode.from,
        to: lyricNode.to,
        kind: "lyric",
        label: `歌词 ${target.lyricId}`,
      },
      paired: null,
    };
  }

  // message (with optional paired lyric)
  const scenesArray = getPropertyValue(root, jsonText, "scenes");
  const msgNode = findMessageNode(
    scenesArray,
    jsonText,
    target.sceneId,
    target.messageId,
  );
  const primary: JsonTextRange | null = msgNode
    ? {
        from: msgNode.from,
        to: msgNode.to,
        kind: "message",
        label: `气泡 ${target.messageId}`,
      }
    : null;

  let paired: JsonTextRange | null = null;
  if (target.pairedLyricId) {
    const lyricsArray = getPropertyValue(root, jsonText, "lyrics");
    const lyricNode = findObjectById(
      lyricsArray,
      jsonText,
      target.pairedLyricId,
    );
    if (lyricNode) {
      paired = {
        from: lyricNode.from,
        to: lyricNode.to,
        kind: "lyric",
        label: `配对歌词 ${target.pairedLyricId}`,
      };
    }
  }

  return { primary, paired };
}

function offsetToLineColumn(
  text: string,
  offset: number,
): { line: number; column: number } {
  const clamped = Math.max(0, Math.min(text.length, offset));
  let line = 1;
  let lastNewline = -1;
  for (let i = 0; i < clamped; i += 1) {
    if (text.charCodeAt(i) === 10) {
      line += 1;
      lastNewline = i;
    }
  }
  return { line, column: clamped - lastNewline };
}

export function parseJsonSyntaxError(
  jsonText: string,
): JsonSyntaxErrorInfo | null {
  try {
    JSON.parse(jsonText);
    return null;
  } catch (err) {
    const rawMsg = err instanceof Error ? err.message : String(err);

    // 1. Try extracting line/column directly if provided (e.g. V8 / Firefox)
    const lineColMatch = rawMsg.match(/line\s+(\d+)\s+column\s+(\d+)/i);
    if (lineColMatch) {
      const line = Number(lineColMatch[1]);
      const column = Number(lineColMatch[2]);
      return { message: rawMsg, line, column };
    }

    // 2. Try extracting char position (e.g. older V8 "at position 123")
    const posMatch = rawMsg.match(/position\s+(\d+)/i);
    if (posMatch) {
      const pos = Number(posMatch[1]);
      const { line, column } = offsetToLineColumn(jsonText, pos);
      return { message: rawMsg, line, column, pos };
    }

    // 3. Fallback: inspect Lezer syntax tree for the first error node (works in Safari/JSC)
    let firstErrorPos: number | null = null;
    const tree = jsonLanguage.parser.parse(jsonText);
    tree.iterate({
      enter(node) {
        if (firstErrorPos !== null) return false;
        if (node.type.isError) {
          firstErrorPos = node.from;
          return false;
        }
      },
    });
    if (firstErrorPos !== null) {
      const { line, column } = offsetToLineColumn(jsonText, firstErrorPos);
      return { message: rawMsg, line, column, pos: firstErrorPos };
    }

    return { message: rawMsg };
  }
}
