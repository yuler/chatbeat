export interface MusicStylePreset {
  id: string;
  name: string;
  shortName: string;
  bpm: number;
  summary: string;
  genreAndStyle: string;
  vocals: string;
  instrumentation: string;
  moodAndMix: string;
}

export const DEFAULT_FEATURED_MUSIC_PRESET_IDS = [
  "explosive-comedy-rock",
  "dramatic-funk-roast",
  "minimal-heavy-rap",
] as const;

export const MUSIC_STYLE_PRESETS: readonly MusicStylePreset[] = [
  {
    id: "explosive-comedy-rock",
    name: "爆裂摇滚 · 情绪过山车（爆款首选）",
    shortName: "爆裂摇滚",
    bpm: 132,
    summary: "132 BPM · 抖音爆款聊天歌！主歌冷静吐槽→副歌嘶吼飙高音大反差",
    genreAndStyle:
      "Explosive Mandarin Comedy Pop-Rock / Arena Funk-Rock anthem for viral vertical WeChat chat singing videos, featuring extreme dynamic contrast (deadpan spoken/conversational verses exploding into soaring, dramatic belting rock choruses) and NO instrumental intro (vocals enter immediately on beat 1 at 0:00)",
    vocals:
      "ultra-expressive Mandarin rock vocalist with crystal-clear theatrical diction—deadpan, calm, cheeky conversational phrasing in verses that abruptly explodes into gritty, soaring high-belt rock screams and sustained power notes on punchlines and choruses, punctuated by hilarious abrupt beat-stops and comedic gasps",
    instrumentation:
      "tight punchy live rock drums, crunchy overdriven electric guitars, funky slap bass groove, dramatic drum-fill risers, hard silent stop-time breaks right before deadpan punchlines, crashing cymbals on high-note payoffs",
    moodAndMix:
      "hilariously over-the-top melodrama, viral Douyin short-video energy, razor-sharp upfront vocals with huge verse-to-chorus emotional whiplash",
  },
  {
    id: "dramatic-funk-roast",
    name: "魔性 Funk 吐槽 · 灵魂飙歌",
    shortName: "魔性 Funk",
    bpm: 124,
    summary: "124 BPM · 闺蜜/情侣互怼神曲！律动贝斯+高能灵魂转音+突然停拍",
    genreAndStyle:
      "High-drama Mandarin Funk-Soul Rock / Comedic Groove track built for viral WeChat chat roast videos, with razor-sharp stop-and-go rhythmic breaks and NO instrumental intro (vocals enter immediately on beat 1 at 0:00)",
    vocals:
      "theatrical, sassy Mandarin pop-soul vocalist seamlessly flipping between deadpan eye-roll talk-singing, silky falsetto pleading, and explosive raspy high-belt roars on exasperated punchlines",
    instrumentation:
      "slapping funky bassline, crisp snapping snare, choppy rhythmic electric guitar, brass horn stabs, sudden full-band freeze-breaks on comedic twists",
    moodAndMix:
      "addictive head-nodding groove, peak internet comedy sass, ultra-clear crisp lyrics that hit like punchlines",
  },
  {
    id: "minimal-heavy-rap",
    name: "极简重拍 · 复合和声说唱",
    shortName: "极简重拍说唱",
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
    shortName: "洗脑说唱",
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
    shortName: "Funk-Pop",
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
    shortName: "电子摇滚",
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
    shortName: "反差戏腔",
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
    (p) =>
      p.id.toLowerCase() === target ||
      p.name.toLowerCase() === target ||
      p.shortName.toLowerCase() === target,
  );
}

export function getMusicStyleShortName(idOrName?: string): string {
  const raw = (idOrName ?? "").trim();
  if (!raw) return "";
  const preset = findMusicStylePreset(raw);
  if (preset) return preset.shortName;
  const primary = raw.split(/[·（(]/)[0]?.trim() ?? raw;
  return primary.slice(0, 14) || raw.slice(0, 14);
}
