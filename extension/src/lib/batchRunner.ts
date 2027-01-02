import type {
  BatchPauseDecision,
  BatchStepProgress,
  DetectedAudioTrack,
  ResponseTurnSnapshot,
  WaitForAudioResult,
} from "./types.ts";

export interface BatchRoundContext {
  round: number;
  totalRounds: number;
}

export interface BatchRunnerDeps {
  totalRounds: number;
  autoNewChat: boolean;
  styleName: string;
  startNewChat: () => Promise<void>;
  injectPrompt: () => Promise<void>;
  submitComposer: () => Promise<{
    baselineTurn: ResponseTurnSnapshot;
    baselineKeys: string[];
  }>;
  waitForAudio: (
    baselineKeys: string[],
    baselineTurn: ResponseTurnSnapshot,
  ) => Promise<WaitForAudioResult>;
  uploadTracks: (
    tracks: DetectedAudioTrack[],
    meta: { round: number; totalRounds: number; chatUrl: string; note: string },
  ) => Promise<number>;
  /** Optional best-effort hook to rename the Flow Music session after upload succeeds. */
  renameSession?: () => Promise<void>;
  onProgress: (progress: BatchStepProgress) => void;
  onPauseForDecision: (error: string, ctx: BatchRoundContext) => Promise<BatchPauseDecision>;
  signal?: AbortSignal;
  stepDelayMs?: number;
}

export interface BatchRunSummary {
  completedRounds: number;
  skippedRounds: number;
  uploadedTracks: number;
  aborted: boolean;
}

export function formatAudioVersionNote(params: {
  styleName?: string;
  chatUrl?: string;
  now?: Date;
}): string {
  const date = params.now ?? new Date();
  const pad = (n: number) => String(n).padStart(2, "0");
  const stamp = `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}:${pad(date.getMinutes())}`;
  const parts: string[] = [];
  if (params.styleName?.trim()) {
    parts.push(params.styleName.trim());
  }
  parts.push(stamp);
  if (params.chatUrl?.trim()) {
    parts.push(params.chatUrl.trim());
  }
  return parts.join(" · ");
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function runMusicBatchLoop(deps: BatchRunnerDeps): Promise<BatchRunSummary> {
  const totalRounds = Math.max(1, Math.min(5, Math.round(deps.totalRounds)));
  const stepDelay = deps.stepDelayMs ?? 450;

  let completedRounds = 0;
  let skippedRounds = 0;
  let uploadedTracks = 0;
  let round = 1;

  const isAborted = () => Boolean(deps.signal?.aborted);

  while (round <= totalRounds) {
    if (isAborted()) {
      deps.onProgress({
        phase: "aborted",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: "批量生成已终止。",
      });
      return { completedRounds, skippedRounds, uploadedTracks, aborted: true };
    }

    try {
      if (deps.autoNewChat) {
        deps.onProgress({
          phase: "new-chat",
          currentRound: round,
          totalRounds,
          uploadedCount: uploadedTracks,
          message: `第 ${round}/${totalRounds} 首：正在新建对话...`,
        });
        await deps.startNewChat();
        await sleep(stepDelay);
      }

      deps.onProgress({
        phase: "inject",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: `第 ${round}/${totalRounds} 首：正在填入风格与歌词...`,
      });
      await deps.injectPrompt();
      await sleep(stepDelay);

      deps.onProgress({
        phase: "submit",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: `第 ${round}/${totalRounds} 首：正在提交生成请求...`,
      });
      const { baselineTurn, baselineKeys } = await deps.submitComposer();

      deps.onProgress({
        phase: "waiting",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: `第 ${round}/${totalRounds} 首：等待 Flow Music 生成音频（通常 30~90 秒）...`,
      });
      const waitRes = await deps.waitForAudio(baselineKeys, baselineTurn);
      if (waitRes.aborted || isAborted()) {
        deps.onProgress({
          phase: "aborted",
          currentRound: round,
          totalRounds,
          uploadedCount: uploadedTracks,
          message: "批量生成已终止。",
        });
        return { completedRounds, skippedRounds, uploadedTracks, aborted: true };
      }
      if (!waitRes.ok || waitRes.tracks.length === 0) {
        throw new Error(waitRes.error || "未检测到新生成的音频。");
      }

      deps.onProgress({
        phase: "uploading",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: `第 ${round}/${totalRounds} 首：检测到 ${waitRes.tracks.length} 轨音频，正在回填到 ChatBeat...`,
      });

      const note = formatAudioVersionNote({
        styleName: deps.styleName,
        chatUrl: waitRes.chatUrl,
      });
      const added = await deps.uploadTracks(waitRes.tracks, {
        round,
        totalRounds,
        chatUrl: waitRes.chatUrl,
        note,
      });

      if (deps.renameSession && !isAborted()) {
        try {
          await deps.renameSession();
        } catch {
          // Best-effort rename: never fail or pause the batch round
        }
      }

      uploadedTracks += added;
      completedRounds += 1;
      round += 1;
      if (round <= totalRounds) {
        await sleep(stepDelay);
      }
    } catch (err) {
      if (isAborted()) {
        deps.onProgress({
          phase: "aborted",
          currentRound: round,
          totalRounds,
          uploadedCount: uploadedTracks,
          message: "批量生成已终止。",
        });
        return { completedRounds, skippedRounds, uploadedTracks, aborted: true };
      }

      const errorMessage = err instanceof Error ? err.message : String(err);
      deps.onProgress({
        phase: "paused",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: `第 ${round}/${totalRounds} 首失败，已暂停等待你的操作。`,
        error: errorMessage,
      });

      const decision = await deps.onPauseForDecision(errorMessage, {
        round,
        totalRounds,
      });

      if (decision === "retry") {
        continue;
      }
      if (decision === "skip") {
        skippedRounds += 1;
        round += 1;
        continue;
      }
      deps.onProgress({
        phase: "aborted",
        currentRound: round,
        totalRounds,
        uploadedCount: uploadedTracks,
        message: `已终止批量任务（已成功回填 ${uploadedTracks} 首）。`,
      });
      return { completedRounds, skippedRounds, uploadedTracks, aborted: true };
    }
  }

  deps.onProgress({
    phase: "done",
    currentRound: totalRounds,
    totalRounds,
    uploadedCount: uploadedTracks,
    message: `批量生成完成：共回填 ${uploadedTracks} 首音频，可点击「去 Website 对比」试听！`,
  });

  return {
    completedRounds,
    skippedRounds,
    uploadedTracks,
    aborted: false,
  };
}
