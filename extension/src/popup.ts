import {
  buildPromptFromStylePreset,
  composeMusicGenerationPrompt,
  FLOW_MUSIC_NEW_SESSION_URL,
  formatVersionCopyText,
  getMusicStyleShortName,
  MUSIC_STYLE_PRESETS,
} from "@chatbeat/shared";
import { ChatBeatClient } from "./lib/api.ts";
import { formatAudioVersionNote, runMusicBatchLoop } from "./lib/batchRunner.ts";
import { formatFlowMusicSessionTitle } from "./lib/flowMusicAudio.ts";
import {
  buildSidePanelPortName,
  parseBoundTabIdFromSearch,
} from "./lib/sidePanelState.ts";
import { loadPrefs, savePrefs } from "./lib/storage.ts";
import { EXTENSION_VERSION, EXTENSION_VERSION_INFO } from "./lib/version.ts";
import type {
  AudioVersion,
  BatchPauseDecision,
  BatchStepProgress,
  ContentMessage,
  DetectedAudioTrack,
  EpisodeScript,
  ExtensionPrefs,
  FetchedAudioPayload,
  FlowMusicSelectorHealth,
  ProjectListItem,
  ResponseTurnSnapshot,
  WaitForAudioResult,
} from "./lib/types.ts";

// ─── DOM Elements ────────────────────────────────────────────────────────────

const elExtVersion = document.getElementById("ext-version") as HTMLButtonElement;
const elApiStatus = document.getElementById("api-status") as HTMLElement;
const btnRefresh = document.getElementById("btn-refresh") as HTMLButtonElement;
const btnSettings = document.getElementById("btn-settings") as HTMLButtonElement;
const settingsDrawer = document.getElementById("settings-drawer") as HTMLElement;
const inputApiUrl = document.getElementById("input-api-url") as HTMLInputElement;
const inputWebUrl = document.getElementById("input-web-url") as HTMLInputElement;
const btnSaveSettings = document.getElementById("btn-save-settings") as HTMLButtonElement;
const pageBanner = document.getElementById("page-banner") as HTMLElement;

const selectProject = document.getElementById("select-project") as HTMLSelectElement;
const selectEpisode = document.getElementById("select-episode") as HTMLSelectElement;
const btnOpenWebsite = document.getElementById("btn-open-website") as HTMLButtonElement;

const badgeBpm = document.getElementById("badge-bpm") as HTMLElement;
const btnCopyPrompt = document.getElementById("btn-copy-prompt") as HTMLButtonElement;
const btnSavePrompt = document.getElementById("btn-save-prompt") as HTMLButtonElement;
const selectPreset = document.getElementById("select-preset") as HTMLSelectElement;
const textareaPrompt = document.getElementById("textarea-prompt") as HTMLTextAreaElement;
const textareaLyrics = document.getElementById("textarea-lyrics") as HTMLTextAreaElement;

const batchCountPills = document.getElementById("batch-count-pills") as HTMLElement;
const chkNewChat = document.getElementById("chk-new-chat") as HTMLInputElement;
const btnStartBatch = document.getElementById("btn-start-batch") as HTMLButtonElement;
const btnAbortBatch = document.getElementById("btn-abort-batch") as HTMLButtonElement;

const batchStatusBox = document.getElementById("batch-status") as HTMLElement;
const batchStatusText = document.getElementById("batch-status-text") as HTMLElement;
const batchErrorText = document.getElementById("batch-error-text") as HTMLElement;
const batchPauseActions = document.getElementById("batch-pause-actions") as HTMLElement;
const btnPauseRetry = document.getElementById("btn-pause-retry") as HTMLButtonElement;
const btnPauseSkip = document.getElementById("btn-pause-skip") as HTMLButtonElement;
const btnPauseAbort = document.getElementById("btn-pause-abort") as HTMLButtonElement;

const btnStepNewChat = document.getElementById("btn-step-new-chat") as HTMLButtonElement;
const btnStepInject = document.getElementById("btn-step-inject") as HTMLButtonElement;
const btnStepSubmit = document.getElementById("btn-step-submit") as HTMLButtonElement;
const btnStepCapture = document.getElementById("btn-step-capture") as HTMLButtonElement;
const inputLocalAudio = document.getElementById("input-local-audio") as HTMLInputElement;
const btnLocalUpload = document.getElementById("btn-local-upload") as HTMLButtonElement;

const versionsCount = document.getElementById("versions-count") as HTMLElement;
const versionsList = document.getElementById("versions-list") as HTMLElement;
const toastEl = document.getElementById("toast") as HTMLElement;

// ─── State ───────────────────────────────────────────────────────────────────

const boundTabId = parseBoundTabIdFromSearch(window.location.search);
let prefs: ExtensionPrefs;
let client: ChatBeatClient;
let projects: ProjectListItem[] = [];
let currentScript: EpisodeScript | null = null;
let currentStyleName = "";
let currentBpm: number | undefined;
let isBatchRunning = false;
let batchAbortController: AbortController | null = null;
let pauseDecisionResolver: ((decision: BatchPauseDecision) => void) | null = null;
let auditionAudio: HTMLAudioElement | null = null;
let auditioningVersionId: string | null = null;
let toastTimer: ReturnType<typeof setTimeout> | null = null;
let apiVersion: string | null = null;

// ─── Helpers ─────────────────────────────────────────────────────────────────

function updateVersionBadge(): void {
  elExtVersion.textContent = EXTENSION_VERSION;
  const details = formatVersionCopyText("Extension", EXTENSION_VERSION_INFO, apiVersion);
  elExtVersion.title = `${details}\n点击复制版本信息`;
}

function showToast(msg: string, durationMs = 2800): void {
  toastEl.textContent = msg;
  toastEl.classList.remove("hidden");
  if (toastTimer) clearTimeout(toastTimer);
  toastTimer = setTimeout(() => {
    toastEl.classList.add("hidden");
  }, durationMs);
}

function connectSidePanelLifecyclePort(): void {
  if (boundTabId === null) return;
  const portName = buildSidePanelPortName(boundTabId);
  const connect = () => {
    try {
      const port = chrome.runtime.connect({ name: portName });
      port.onDisconnect.addListener(() => {
        setTimeout(connect, 1000);
      });
    } catch {
      // Ignore if extension context invalidated
    }
  };
  connect();
}

async function getTargetTab(): Promise<chrome.tabs.Tab | null> {
  if (boundTabId !== null) {
    try {
      return await chrome.tabs.get(boundTabId);
    } catch {
      // Fall through to active tab lookup
    }
  }
  const tabs = await chrome.tabs.query({ active: true, currentWindow: true });
  return tabs[0] ?? null;
}

async function sendTabMessage<T>(msg: ContentMessage): Promise<T> {
  const tab = await getTargetTab();
  if (!tab?.id) {
    throw new Error("未找到当前浏览器标签页。");
  }
  const tabId = tab.id;
  try {
    return (await chrome.tabs.sendMessage(tabId, msg)) as T;
  } catch {
    // Hot-inject content script if tab predates extension reload
    await chrome.scripting.executeScript({
      target: { tabId },
      files: ["content.js"],
    });
    return (await chrome.tabs.sendMessage(tabId, msg)) as T;
  }
}

async function waitForTabComplete(tabId: number, timeoutMs = 15_000): Promise<void> {
  return new Promise((resolve) => {
    const timer = setTimeout(() => {
      chrome.tabs.onUpdated.removeListener(listener);
      resolve();
    }, timeoutMs);

    const listener = (updatedTabId: number, info: { status?: string }) => {
      if (updatedTabId === tabId && info.status === "complete") {
        clearTimeout(timer);
        chrome.tabs.onUpdated.removeListener(listener);
        resolve();
      }
    };
    chrome.tabs.onUpdated.addListener(listener);
  });
}

async function startNewFlowMusicChat(): Promise<void> {
  const tab = await getTargetTab();
  if (!tab?.id) throw new Error("未找到目标标签页。");

  const res = await sendTabMessage<{ ok: boolean; method: string }>({
    type: "START_NEW_CHAT",
  });
  if (res?.ok) {
    await new Promise((r) => setTimeout(r, 800));
    return;
  }

  // Fallback: navigate directly to Flow Music new session page
  await chrome.tabs.update(tab.id, { url: FLOW_MUSIC_NEW_SESSION_URL });
  await waitForTabComplete(tab.id);
  await new Promise((r) => setTimeout(r, 1200));
}

function base64ToUint8Array(base64: string): Uint8Array {
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

async function probeAudioDurationFromBytes(
  bytes: Uint8Array,
  mimeType: string,
): Promise<number | undefined> {
  return new Promise((resolve) => {
    const blob = new Blob([bytes.slice()], { type: mimeType || "audio/mpeg" });
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    let done = false;
    const finish = (val?: number) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      audio.src = "";
      URL.revokeObjectURL(url);
      resolve(val);
    };
    const timer = setTimeout(() => finish(undefined), 4000);
    audio.preload = "metadata";
    audio.onloadedmetadata = () => {
      const d = Number.isFinite(audio.duration) && audio.duration > 0
        ? Math.round(audio.duration * 10) / 10
        : undefined;
      finish(d);
    };
    audio.onerror = () => finish(undefined);
    audio.src = url;
  });
}

async function fetchTrackBytes(track: DetectedAudioTrack): Promise<{
  bytes: Uint8Array;
  mimeType: string;
  filename: string;
}> {
  if (track.requiresDownloadClick && typeof track.downloadButtonIndex === "number") {
    throw new Error(
      "检测到音乐卡片无直接音频流地址，请先在页面上点击下载 MP3，再使用下方「从本机选择刚下载的音频回填」。",
    );
  }

  // Try direct fetch from extension context first for https:// URLs
  if (track.src.startsWith("https://") || track.src.startsWith("http://")) {
    try {
      const res = await fetch(track.src);
      if (res.ok) {
        const blob = await res.blob();
        const bytes = new Uint8Array(await blob.arrayBuffer());
        if (bytes.length > 0) {
          return {
            bytes,
            mimeType: blob.type || track.mimeType || "audio/mpeg",
            filename: track.filename || "gemini-music.mp3",
          };
        }
      }
    } catch {
      // Fallback to content script fetch (carries Google session cookies / blob: scope)
    }
  }

  let res = await sendTabMessage<
    ({ ok: true } & FetchedAudioPayload) | { ok: false; error: string }
  >({
    type: "FETCH_AUDIO_AS_BASE64",
    src: track.src,
    filename: track.filename,
  });

  if ((!res || !res.ok) && track.clipId) {
    const resolved = await sendTabMessage<{ ok: boolean; src?: string }>({
      type: "RESOLVE_SONG_TRACK_SRC",
      clipId: track.clipId,
    });
    if (resolved?.ok && resolved.src && resolved.src !== track.src) {
      res = await sendTabMessage<
        ({ ok: true } & FetchedAudioPayload) | { ok: false; error: string }
      >({
        type: "FETCH_AUDIO_AS_BASE64",
        src: resolved.src,
        filename: track.filename,
      });
    }
  }

  if (!res || !res.ok) {
    throw new Error(res && "error" in res ? res.error : "无法读取音频文件数据。");
  }

  return {
    bytes: base64ToUint8Array(res.base64),
    mimeType: res.mimeType || track.mimeType || "audio/mpeg",
    filename: res.filename || track.filename || "flowmusic.m4a",
  };
}

// ─── Rendering ───────────────────────────────────────────────────────────────

function populateStylePresets(): void {
  selectPreset.innerHTML = `<option value="">保持当前剧集 Prompt</option>`;
  for (const preset of MUSIC_STYLE_PRESETS) {
    const opt = document.createElement("option");
    opt.value = preset.id;
    opt.textContent = `${preset.name} (${preset.bpm} BPM)`;
    selectPreset.appendChild(opt);
  }
}

function updateBpmBadge(): void {
  if (currentBpm && currentBpm > 0) {
    badgeBpm.textContent = `${currentBpm} BPM`;
    badgeBpm.classList.remove("hidden");
  } else {
    badgeBpm.classList.add("hidden");
  }
}

function renderProjectsAndEpisodes(): void {
  selectProject.innerHTML = "";
  if (projects.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "暂无项目";
    selectProject.appendChild(opt);
    selectEpisode.innerHTML = `<option value="">暂无剧集</option>`;
    return;
  }

  for (const p of projects) {
    const opt = document.createElement("option");
    opt.value = p.slug;
    opt.textContent = `${p.name} (${p.episodes.length})`;
    selectProject.appendChild(opt);
  }

  const matchedProj =
    projects.find((p) => p.slug === prefs.selectedProjectSlug) ?? projects[0];
  selectProject.value = matchedProj.slug;
  renderEpisodesForProject(matchedProj);
}

function renderEpisodesForProject(project: ProjectListItem): void {
  selectEpisode.innerHTML = "";
  if (!project.episodes || project.episodes.length === 0) {
    const opt = document.createElement("option");
    opt.value = "";
    opt.textContent = "该项目暂无剧集";
    selectEpisode.appendChild(opt);
    currentScript = null;
    updateEpisodeDependentControls();
    return;
  }

  for (const ep of project.episodes) {
    const opt = document.createElement("option");
    opt.value = ep.slug;
    opt.textContent = ep.title || ep.slug;
    selectEpisode.appendChild(opt);
  }

  const matchedEp =
    project.episodes.find((e) => e.slug === prefs.selectedEpisodeSlug) ??
    project.episodes[0];
  selectEpisode.value = matchedEp.slug;
}

function updateEpisodeDependentControls(): void {
  const hasEpisode = Boolean(selectProject.value && selectEpisode.value && currentScript);
  btnOpenWebsite.disabled = !hasEpisode;
  btnSavePrompt.disabled = !hasEpisode;
  btnStartBatch.disabled = !hasEpisode || isBatchRunning;
}

function renderAudioVersions(
  versions: AudioVersion[] = [],
  activeId?: string,
  activeSrc?: string,
): void {
  versionsCount.textContent = `${versions.length} 首`;
  if (versions.length === 0) {
    versionsList.innerHTML = `<div class="empty-hint">暂无配乐版本，点击上方一键生成或手动回填</div>`;
    return;
  }

  const sorted = [...versions].sort((a, b) => b.version - a.version);
  versionsList.innerHTML = "";

  for (const v of sorted) {
    const isActive =
      (Boolean(activeId) && v.id === activeId) ||
      (!activeId && Boolean(activeSrc) && v.src === activeSrc);

    const row = document.createElement("div");
    row.className = `version-item${isActive ? " is-active" : ""}`;

    const meta = document.createElement("div");
    meta.className = "version-meta";

    const titleRow = document.createElement("div");
    titleRow.className = "version-title-row";

    const label = document.createElement("span");
    label.className = "version-label";
    label.textContent = v.label || `V${v.version}`;
    titleRow.appendChild(label);

    if (isActive) {
      const activeBadge = document.createElement("span");
      activeBadge.className = "badge badge-active";
      activeBadge.textContent = "生效中";
      titleRow.appendChild(activeBadge);
    }

    if (v.durationSec) {
      const dur = document.createElement("span");
      dur.className = "badge";
      dur.textContent = `${Math.round(v.durationSec)}s`;
      titleRow.appendChild(dur);
    }

    meta.appendChild(titleRow);

    if (v.note || v.filename) {
      const note = document.createElement("div");
      note.className = "version-note";
      note.textContent = v.note || v.filename || "";
      note.title = v.note || v.filename || "";
      meta.appendChild(note);
    }

    const playBtn = document.createElement("button");
    playBtn.className = "btn btn-outline btn-xs";
    const isPlayingThis = auditioningVersionId === v.id;
    playBtn.textContent = isPlayingThis ? "暂停" : "试听";
    playBtn.addEventListener("click", () => toggleAudition(v));

    row.appendChild(meta);
    row.appendChild(playBtn);
    versionsList.appendChild(row);
  }
}

function stopAudition(): void {
  if (auditionAudio) {
    auditionAudio.pause();
    auditionAudio.src = "";
    auditionAudio = null;
  }
  auditioningVersionId = null;
}

function toggleAudition(version: AudioVersion): void {
  if (auditioningVersionId === version.id) {
    stopAudition();
    renderAudioVersions(
      currentScript?.audioVersions,
      currentScript?.activeAudioVersionId,
      currentScript?.audio,
    );
    return;
  }

  stopAudition();
  const audioUrl = version.src.startsWith("http")
    ? version.src
    : `${client.apiUrl}/${version.src.replace(/^\/+/, "")}`;

  const audio = new Audio(audioUrl);
  auditionAudio = audio;
  auditioningVersionId = version.id;

  audio.onended = () => {
    stopAudition();
    renderAudioVersions(
      currentScript?.audioVersions,
      currentScript?.activeAudioVersionId,
      currentScript?.audio,
    );
  };
  audio.onerror = () => {
    stopAudition();
    showToast("音频试听加载失败");
    renderAudioVersions(
      currentScript?.audioVersions,
      currentScript?.activeAudioVersionId,
      currentScript?.audio,
    );
  };
  void audio.play().catch(() => {
    stopAudition();
    showToast("无法播放音频");
  });

  renderAudioVersions(
    currentScript?.audioVersions,
    currentScript?.activeAudioVersionId,
    currentScript?.audio,
  );
}

function renderBatchProgress(progress: BatchStepProgress): void {
  batchStatusBox.classList.remove("hidden");
  batchStatusText.textContent = progress.message;

  if (progress.error) {
    batchErrorText.textContent = progress.error;
    batchErrorText.classList.remove("hidden");
  } else {
    batchErrorText.classList.add("hidden");
  }

  if (progress.phase === "paused") {
    batchPauseActions.classList.remove("hidden");
  } else {
    batchPauseActions.classList.add("hidden");
  }
}

// ─── Data Loading ────────────────────────────────────────────────────────────

async function checkFlowMusicHealth(): Promise<void> {
  const tab = await getTargetTab();
  const url = tab?.url ?? "";
  if (!/^https:\/\/(?:www\.)?flowmusic\.app(?:\/|$)/i.test(url)) {
    pageBanner.innerHTML =
      `当前标签页不是 <strong>www.flowmusic.app</strong>。请打开 Google Flow Music 网页后再推送或批量生成。`;
    pageBanner.classList.remove("hidden");
    return;
  }

  try {
    const health = await sendTabMessage<FlowMusicSelectorHealth>({ type: "HEALTH_CHECK" });
    if (health && !health.ok && health.warnings.length > 0) {
      pageBanner.textContent = health.warnings.join(" ");
      pageBanner.classList.remove("hidden");
    } else {
      pageBanner.classList.add("hidden");
    }
  } catch {
    pageBanner.textContent = "未能连接到当前 Flow Music 页面脚本，请刷新页面后重试。";
    pageBanner.classList.remove("hidden");
  }
}

async function loadSelectedEpisode(): Promise<void> {
  const pSlug = selectProject.value;
  const eSlug = selectEpisode.value;
  if (!pSlug || !eSlug) {
    currentScript = null;
    updateEpisodeDependentControls();
    return;
  }

  try {
    const script = await client.getScript(pSlug, eSlug);
    currentScript = script;
    currentStyleName = script.musicPrompt?.style ?? "";
    currentBpm = script.musicPrompt?.bpm;
    selectPreset.value = "";
    textareaPrompt.value = script.musicPrompt?.prompt ?? "";
    textareaLyrics.value = script.musicPrompt?.lyrics ?? "";
    updateBpmBadge();
    renderAudioVersions(
      script.audioVersions ?? [],
      script.activeAudioVersionId,
      script.audio,
    );
    await savePrefs({ selectedProjectSlug: pSlug, selectedEpisodeSlug: eSlug });
  } catch (err) {
    showToast(`加载剧集失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    updateEpisodeDependentControls();
  }
}

async function refreshAll(): Promise<void> {
  elApiStatus.textContent = "连接中...";
  elApiStatus.className = "status-pill status-checking";

  const health = await client.healthInfo();
  apiVersion = health.ok ? (health.version?.trim() || null) : null;
  updateVersionBadge();

  if (!health.ok) {
    elApiStatus.textContent = "未连接 API";
    elApiStatus.className = "status-pill status-offline";
    elApiStatus.title = "未连接到 ChatBeat API";
    projects = [];
    renderProjectsAndEpisodes();
    updateEpisodeDependentControls();
    return;
  }

  elApiStatus.textContent = "已连接";
  elApiStatus.className = "status-pill status-online";
  elApiStatus.title = apiVersion ? `ChatBeat API (${apiVersion})` : "已连接 ChatBeat API";

  try {
    projects = await client.listProjects();
    renderProjectsAndEpisodes();
    await loadSelectedEpisode();
  } catch (err) {
    showToast(`拉取项目失败：${err instanceof Error ? err.message : String(err)}`);
  }
}

// ─── Core Actions ────────────────────────────────────────────────────────────

function getComposedPrompt(): string {
  return composeMusicGenerationPrompt(textareaPrompt.value, textareaLyrics.value);
}

async function uploadDetectedTracks(
  tracks: DetectedAudioTrack[],
  note: string,
): Promise<number> {
  const pSlug = selectProject.value;
  const eSlug = selectEpisode.value;
  if (!pSlug || !eSlug) throw new Error("请先选择项目和剧集。");

  let uploaded = 0;
  for (const track of tracks) {
    const payload = await fetchTrackBytes(track);
    const dur =
      track.durationSec ??
      (await probeAudioDurationFromBytes(payload.bytes, payload.mimeType));

    const res = await client.uploadAudioVersion({
      projectSlug: pSlug,
      episodeSlug: eSlug,
      bytes: payload.bytes,
      filename: payload.filename,
      mimeType: payload.mimeType,
      style: currentStyleName || undefined,
      bpm: currentBpm,
      note,
      durationSec: dur,
      activate: "auto",
    });

    if (currentScript && res.audioVersions) {
      currentScript.audioVersions = res.audioVersions;
      if (res.audio !== undefined) currentScript.audio = res.audio;
      if (res.activeAudioVersionId !== undefined) {
        currentScript.activeAudioVersionId = res.activeAudioVersionId;
      }
      renderAudioVersions(
        currentScript.audioVersions,
        currentScript.activeAudioVersionId,
        currentScript.audio,
      );
    }
    uploaded += 1;
  }
  return uploaded;
}

async function startBatchGeneration(): Promise<void> {
  if (isBatchRunning) return;
  const promptText = getComposedPrompt();
  if (!promptText) {
    showToast("Prompt 和歌词均为空，请先填写内容。");
    return;
  }

  isBatchRunning = true;
  batchAbortController = new AbortController();
  btnStartBatch.disabled = true;
  btnAbortBatch.classList.remove("hidden");

  try {
    await runMusicBatchLoop({
      totalRounds: prefs.batchCount,
      autoNewChat: chkNewChat.checked,
      styleName: currentStyleName,
      signal: batchAbortController.signal,
      startNewChat: startNewFlowMusicChat,
      injectPrompt: async () => {
        const res = await sendTabMessage<{ ok: boolean; error?: string }>({
          type: "INJECT_COMPOSER",
          text: getComposedPrompt(),
        });
        if (!res?.ok) throw new Error(res?.error || "填入输入框失败");
      },
      submitComposer: async () => {
        const res = await sendTabMessage<{
          ok: boolean;
          baselineTurn: ResponseTurnSnapshot;
          baselineKeys: string[];
          error?: string;
        }>({ type: "SUBMIT_COMPOSER" });
        if (!res?.ok) throw new Error(res?.error || "提交发送失败");
        return {
          baselineTurn: res.baselineTurn,
          baselineKeys: res.baselineKeys,
        };
      },
      waitForAudio: async (baselineKeys, baselineTurn) => {
        return sendTabMessage<WaitForAudioResult>({
          type: "WAIT_FOR_NEW_AUDIO",
          baselineKeys,
          baselineTurn,
          timeoutMs: 180_000,
          settleMs: 5_000,
        });
      },
      uploadTracks: async (tracks, meta) => {
        return uploadDetectedTracks(tracks, meta.note);
      },
      renameSession: async () => {
        const title = formatFlowMusicSessionTitle(
          currentScript?.title || selectEpisode.value,
          getMusicStyleShortName(currentStyleName),
        );
        if (!title) return;
        const res = await sendTabMessage<{ ok: boolean; error?: string }>({
          type: "RENAME_SESSION",
          title,
        });
        if (!res?.ok) {
          console.warn("[ChatBeat] 侧边栏批量生成自动重命名跳过：", res?.error);
        }
      },
      onProgress: renderBatchProgress,
      onPauseForDecision: () =>
        new Promise<BatchPauseDecision>((resolve) => {
          pauseDecisionResolver = resolve;
        }),
    });
  } finally {
    isBatchRunning = false;
    batchAbortController = null;
    pauseDecisionResolver = null;
    btnAbortBatch.classList.add("hidden");
    batchPauseActions.classList.add("hidden");
    updateEpisodeDependentControls();
  }
}

// ─── Event Wiring ────────────────────────────────────────────────────────────

btnRefresh.addEventListener("click", () => {
  void refreshAll();
  void checkFlowMusicHealth();
});

btnSettings.addEventListener("click", () => {
  settingsDrawer.classList.toggle("hidden");
});

btnSaveSettings.addEventListener("click", async () => {
  prefs = await savePrefs({
    apiUrl: inputApiUrl.value,
    webUrl: inputWebUrl.value,
  });
  client = new ChatBeatClient(prefs.apiUrl);
  settingsDrawer.classList.add("hidden");
  showToast("服务地址已保存");
  await refreshAll();
});

selectProject.addEventListener("change", () => {
  const proj = projects.find((p) => p.slug === selectProject.value);
  if (proj) {
    renderEpisodesForProject(proj);
    void loadSelectedEpisode();
  }
});

selectEpisode.addEventListener("change", () => {
  void loadSelectedEpisode();
});

btnOpenWebsite.addEventListener("click", () => {
  const pSlug = selectProject.value;
  const eSlug = selectEpisode.value;
  if (!pSlug || !eSlug) return;
  const target = `${prefs.webUrl}/projects/${encodeURIComponent(pSlug)}/episodes/${encodeURIComponent(eSlug)}?tab=music-prompt`;
  void chrome.tabs.create({ url: target });
});

selectPreset.addEventListener("change", () => {
  const preset = MUSIC_STYLE_PRESETS.find((p) => p.id === selectPreset.value);
  if (!preset) {
    if (currentScript) {
      textareaPrompt.value = currentScript.musicPrompt?.prompt ?? "";
      currentStyleName = currentScript.musicPrompt?.style ?? "";
      currentBpm = currentScript.musicPrompt?.bpm;
      updateBpmBadge();
    }
    return;
  }
  const durationSec = currentScript?.durationSec ?? 75;
  textareaPrompt.value = buildPromptFromStylePreset(preset, durationSec);
  currentStyleName = preset.name;
  currentBpm = preset.bpm;
  updateBpmBadge();
  showToast(`已套用「${preset.name}」（仅本次生效）`);
});

btnCopyPrompt.addEventListener("click", async () => {
  const text = getComposedPrompt();
  if (!text) return;
  await navigator.clipboard.writeText(text);
  showToast("已复制完整 Prompt + 歌词");
});

btnSavePrompt.addEventListener("click", async () => {
  const pSlug = selectProject.value;
  const eSlug = selectEpisode.value;
  if (!pSlug || !eSlug) return;
  try {
    await client.patchMusicPrompt(pSlug, eSlug, {
      bpm: currentBpm,
      style: currentStyleName || undefined,
      prompt: textareaPrompt.value,
      lyrics: textareaLyrics.value,
    });
    if (currentScript) {
      currentScript.musicPrompt = {
        bpm: currentBpm,
        style: currentStyleName || undefined,
        prompt: textareaPrompt.value,
        lyrics: textareaLyrics.value,
      };
    }
    showToast("已同步保存到剧集 musicPrompt");
  } catch (err) {
    showToast(`保存失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

batchCountPills.addEventListener("click", async (e) => {
  const target = (e.target as HTMLElement).closest<HTMLButtonElement>(".pill");
  if (!target) return;
  const count = Number(target.dataset.count);
  if (!Number.isFinite(count) || count < 1 || count > 5) return;
  prefs = await savePrefs({ batchCount: count });
  for (const btn of batchCountPills.querySelectorAll(".pill")) {
    btn.classList.toggle("active", btn === target);
  }
});

chkNewChat.addEventListener("change", () => {
  void savePrefs({ autoNewChat: chkNewChat.checked });
});

btnStartBatch.addEventListener("click", () => {
  void startBatchGeneration();
});

btnAbortBatch.addEventListener("click", () => {
  batchAbortController?.abort();
  if (pauseDecisionResolver) {
    const r = pauseDecisionResolver;
    pauseDecisionResolver = null;
    r("abort");
  }
  void sendTabMessage({ type: "ABORT_WAIT_AUDIO" }).catch(() => {});
});

btnPauseRetry.addEventListener("click", () => {
  if (pauseDecisionResolver) {
    const r = pauseDecisionResolver;
    pauseDecisionResolver = null;
    r("retry");
  }
});

btnPauseSkip.addEventListener("click", () => {
  if (pauseDecisionResolver) {
    const r = pauseDecisionResolver;
    pauseDecisionResolver = null;
    r("skip");
  }
});

btnPauseAbort.addEventListener("click", () => {
  if (pauseDecisionResolver) {
    const r = pauseDecisionResolver;
    pauseDecisionResolver = null;
    r("abort");
  }
});

// Manual fallback buttons
btnStepNewChat.addEventListener("click", async () => {
  try {
    await startNewFlowMusicChat();
    showToast("已新建对话");
  } catch (err) {
    showToast(`新建对话失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

btnStepInject.addEventListener("click", async () => {
  try {
    const text = getComposedPrompt();
    if (!text) {
      showToast("Prompt 为空");
      return;
    }
    const res = await sendTabMessage<{ ok: boolean; error?: string }>({
      type: "INJECT_COMPOSER",
      text,
    });
    if (!res?.ok) throw new Error(res?.error || "填入失败");
    showToast("已填入 Flow Music 输入框");
  } catch (err) {
    showToast(`填入失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

btnStepSubmit.addEventListener("click", async () => {
  try {
    const res = await sendTabMessage<{ ok: boolean; error?: string }>({
      type: "SUBMIT_COMPOSER",
    });
    if (!res?.ok) throw new Error(res?.error || "提交失败");
    showToast("已提交生成请求");
  } catch (err) {
    showToast(`提交失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

btnStepCapture.addEventListener("click", async () => {
  try {
    const scan = await sendTabMessage<{
      ok: boolean;
      tracks: DetectedAudioTrack[];
      chatUrl: string;
    }>({ type: "SCAN_AUDIO_TRACKS", mode: "latest-group" });
    if (!scan?.tracks?.length) {
      showToast("当前对话主区未检测到已生成的曲目卡片，可等待生成完成后再抓，或手动上传。");
      return;
    }
    const note = formatAudioVersionNote({
      styleName: currentStyleName,
      chatUrl: scan.chatUrl,
    });
    const added = await uploadDetectedTracks(scan.tracks, note);
    showToast(`成功抓取并回填 ${added} 首音频！`);
  } catch (err) {
    showToast(`抓取失败：${err instanceof Error ? err.message : String(err)}`);
  }
});

btnLocalUpload.addEventListener("click", () => {
  inputLocalAudio.click();
});

inputLocalAudio.addEventListener("change", async () => {
  const files = inputLocalAudio.files;
  if (!files || files.length === 0) return;
  const pSlug = selectProject.value;
  const eSlug = selectEpisode.value;
  if (!pSlug || !eSlug) {
    showToast("请先选择剧集");
    return;
  }

  const tab = await getTargetTab();
  const note = formatAudioVersionNote({
    styleName: currentStyleName,
    chatUrl: tab?.url?.match(/^https:\/\/(?:www\.)?flowmusic\.app\//i) ? tab.url : undefined,
  });

  let added = 0;
  try {
    for (const file of Array.from(files)) {
      const bytes = new Uint8Array(await file.arrayBuffer());
      const dur = await probeAudioDurationFromBytes(bytes, file.type);
      const res = await client.uploadAudioVersion({
        projectSlug: pSlug,
        episodeSlug: eSlug,
        bytes,
        filename: file.name,
        mimeType: file.type || "audio/mpeg",
        style: currentStyleName || undefined,
        bpm: currentBpm,
        note,
        durationSec: dur,
        activate: "auto",
      });
      if (currentScript && res.audioVersions) {
        currentScript.audioVersions = res.audioVersions;
        if (res.audio !== undefined) currentScript.audio = res.audio;
        if (res.activeAudioVersionId !== undefined) {
          currentScript.activeAudioVersionId = res.activeAudioVersionId;
        }
      }
      added += 1;
    }
    renderAudioVersions(
      currentScript?.audioVersions ?? [],
      currentScript?.activeAudioVersionId,
      currentScript?.audio,
    );
    showToast(`已回填 ${added} 首本地音频`);
  } catch (err) {
    showToast(`上传失败：${err instanceof Error ? err.message : String(err)}`);
  } finally {
    inputLocalAudio.value = "";
  }
});

// ─── Bootstrap ───────────────────────────────────────────────────────────────

elExtVersion.addEventListener("click", async () => {
  const copyText = formatVersionCopyText("Extension", EXTENSION_VERSION_INFO, apiVersion);
  try {
    await navigator.clipboard.writeText(copyText);
    showToast("已复制版本信息");
  } catch {
    showToast("复制版本信息失败");
  }
});

async function init(): Promise<void> {
  connectSidePanelLifecyclePort();
  updateVersionBadge();
  populateStylePresets();

  prefs = await loadPrefs();
  client = new ChatBeatClient(prefs.apiUrl);

  inputApiUrl.value = prefs.apiUrl;
  inputWebUrl.value = prefs.webUrl;
  chkNewChat.checked = prefs.autoNewChat;

  for (const btn of batchCountPills.querySelectorAll<HTMLButtonElement>(".pill")) {
    btn.classList.toggle("active", Number(btn.dataset.count) === prefs.batchCount);
  }

  await Promise.all([refreshAll(), checkFlowMusicHealth()]);
}

void init();
