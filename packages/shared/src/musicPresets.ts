export interface MusicStylePreset {
  id: string;
  name: string;
  bpm: number;
  summary: string;
  genreAndStyle: string;
  vocals: string;
  instrumentation: string;
  moodAndMix: string;
}

export const MUSIC_STYLE_PRESETS: readonly MusicStylePreset[] = [
  {
    id: "minimal-heavy-rap",
    name: "极简重拍 · 复合和声说唱",
    bpm: 108,
    summary: "108 BPM · 极简重拍、无前奏、男声厚实说唱与复合和声",
    genreAndStyle:
      "Minimalist, beat-driven Mandarin Hip-Hop / Rap with bold layered vocal harmonies, spacious rhythmic pauses, and NO instrumental intro (vocals start immediately on beat 1 at 0:00)",
    vocals:
      "one single solo male Mandarin rap vocalist throughout the entire track—loud, booming, resonant, ultra-clear crisp diction, dry upfront lead vocal; unhurried, deliberate half-time rap cadence (NEVER fast or rushed) with crisp 1-to-2 beat rhythmic pauses and staccato gaps between short phrases; tight multi-layered vocal harmonies (stacked unison, octave, and chordal backing harmonies from the same voice) hitting sharply on rhyming line endings and chorus hooks",
    instrumentation:
      "stripped-back minimalist percussion only—punchy dry kick, crisp snapping snare, tight handclaps, subtle sub-bass pulse, dramatic beat drops/stops on pauses; NO intro buildup, NO busy melodic synths, NO cluttered background instruments, leaving maximum headroom for the loud clear vocal and layered harmonies",
    moodAndMix:
      "commanding, impactful, tight groove with crisp stop-and-go rhythmic punch and crystal-clear articulation",
  },
  {
    id: "pop-rap",
    name: "洗脑说唱 Pop-Rap",
    bpm: 120,
    summary: "120 BPM · 轻快弹跳 808、洗脑喜剧说唱",
    genreAndStyle:
      "Catchy Mandarin comedic Pop-Rap / rhythmic Hip-Hop track with NO instrumental intro (vocals start immediately on beat 1 at 0:00)",
    vocals:
      "crisp, playful conversational Mandarin rap & melodic hook vocals with expressive comedic timing and punchy ad-libs",
    instrumentation:
      "bouncy 808 bassline, snappy claps, crisp trap hi-hats, bright pluck synths, sudden record-stop pauses on punchlines",
    moodAndMix:
      "witty, relatable internet humor, infectious head-nodding groove with clear vocal diction",
  },
  {
    id: "funk-pop",
    name: "搞笑魔性 Funk-Pop",
    bpm: 128,
    summary: "128 BPM · 魔性迪斯科贝斯、高能搞笑副歌",
    genreAndStyle:
      "Upbeat modern Mandarin Funk-Pop / Nu-Disco vocal track with NO instrumental intro (vocals start immediately on beat 1 at 0:00)",
    vocals:
      "bright, energetic Mandarin pop vocals with cheeky theatrical delivery and catchy call-and-response chorus harmonies",
    instrumentation:
      "punchy four-on-the-floor kick, groovy slap bass, retro synth stabs, playful muted funk guitar chops, crisp brassy hits",
    moodAndMix:
      "hyper-catchy, hilarious, fast-paced short-drama vibe with explosive chorus drops",
  },
  {
    id: "indie-electronic-rock",
    name: "燃向电子摇滚",
    bpm: 135,
    summary: "135 BPM · 失真吉他与合成器、情绪层层炸裂",
    genreAndStyle:
      "High-energy Mandarin Indie Electronic Rock vocal anthem with NO instrumental intro (vocals start immediately on beat 1 at 0:00)",
    vocals:
      "passionate, slightly gritty Mandarin rock vocals that escalate from deadpan verses into a soaring shout-along chorus",
    instrumentation:
      "crunchy rhythm electric guitar, live driving drums, pulsing analog bass synth, dramatic snare risers into huge chorus payoffs",
    moodAndMix:
      "rebellious, cathartic, chaotic hustle energy with triumphant comic relief",
  },
  {
    id: "guofeng-opera-contrast",
    name: "反差戏腔 / 抒情",
    bpm: 110,
    summary: "110 BPM · 深情国风抒情瞬间反差戏腔",
    genreAndStyle:
      "Dramatic Mandarin Guofeng Pop-Ballad with playful Peking Opera (戏腔) vocal twists and NO instrumental intro (vocals start immediately on beat 1 at 0:00)",
    vocals:
      "overly earnest, melodramatic Mandarin ballad vocals suddenly flipping into witty traditional opera falsetto hooks",
    instrumentation:
      "expressive guzheng & erhu flourishes blended with modern trap beats, lush cinematic strings, crisp sub bass",
    moodAndMix:
      "deadpan serious-to-hilarious contrast, theatrical storytelling, memorable viral hook",
  },
] as const;

export function formatDurationMinuteSec(durationSec: number): string {
  const safe = Math.max(15, Math.round(Number.isFinite(durationSec) ? durationSec : 75));
  const mins = Math.floor(safe / 60);
  const secs = safe % 60;
  return `${mins}:${String(secs).padStart(2, "0")}`;
}

export function buildPromptFromStylePreset(
  preset: MusicStylePreset,
  durationSec = 75,
): string {
  const dur = formatDurationMinuteSec(durationSec);
  return [
    `Mandarin vocal song for a fast-paced vertical comedy chat short video, strictly ${preset.bpm} BPM, ${dur} duration.`,
    "NO instrumental intro — lead vocal enters immediately on beat 1 (0:00).",
    "Clean 2-to-4 second outro after the final vocal line — resolve on a clear final beat/chord with natural reverb tail and smooth fade-out (NEVER abruptly hard-cut right on the last syllable).",
    `Genre & Style: ${preset.genreAndStyle}.`,
    `Vocals: ${preset.vocals}.`,
    `Instrumentation: ${preset.instrumentation}.`,
    `Mood & Mix: ${preset.moodAndMix}.`,
  ].join("\n");
}

export function composeMusicGenerationPrompt(prompt: string, lyrics: string): string {
  const cleanPrompt = prompt.trim();
  const cleanLyrics = lyrics.trim();
  if (!cleanLyrics) return cleanPrompt;
  if (!cleanPrompt) return `Lyrics:\n${cleanLyrics}`;
  return `${cleanPrompt}\n\nLyrics:\n${cleanLyrics}`;
}

export function findMusicStylePreset(idOrName?: string): MusicStylePreset | undefined {
  if (!idOrName) return undefined;
  const target = idOrName.trim().toLowerCase();
  if (!target) return undefined;
  return MUSIC_STYLE_PRESETS.find(
    (p) => p.id.toLowerCase() === target || p.name.toLowerCase() === target,
  );
}
