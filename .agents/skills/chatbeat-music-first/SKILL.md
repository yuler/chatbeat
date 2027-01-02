---
name: chatbeat-music-first
description: Produce high-rhythm ChatBeat vertical short-drama episodes using a Music-First (以歌定画) two-phase workflow: (1) write authentic, natural WeChat-dialogue, zero-intro lyrics & Google Flow Music prompt first (preserving real chat cadence without forced rhyming or uniform line lengths); (2) after the MP3 is generated, analyze its real vocal/beat timestamps and snap WeChat bubbles, dynamic lyric subtitles, and camera effects onto the beat, then render and inspect out.mp4. Use whenever creating, rewriting, or syncing a ChatBeat episode.
---

# ChatBeat Music-First Production Workflow (以歌定画)

## Core Principle

Never write dense 40+ message chat scripts with guessed timestamps *before* the music exists. AI music generators (Google Flow Music / Lyria) decide their own intro length, verse cadence, and beat drops—pre-hardcoded chat timestamps always desync.

Instead, choose the right stage mode for the story:
- **爆款切片舞台 (`stageMode: "strip"`, Default for viral hit videos — 抖音/小红书爆款首选)**:
  - **Bubble IS the Lyric (气泡即歌词 1:1)**: Every sung line IS a real WeChat chat bubble centered on a pure black / full-screen emotional VFX stage (`showLyricsInStrip: false`, no separate bottom subtitle needed).
  - **Group-sliced rhythm (`1–3` bubbles per screen)** + **Viral Director Engine** automatically rotates across **12 viral motions** (`clone-stack`, `stamp-pile`, `echo-trail`, `pan-scan`, `wipe-reveal`, `wave-ribbon`, `page-curl`, `whip-slide`, `diag-tilt`, `mirror-tile`, `rgb-scream`, `pop`), **5 full-screen emotional VFX backdrops** (`fire`, `hearts`, `speedlines`, `sparks`, `impact`), and an **independent Meme Companion Track** (`storage/memes/`).
  - Use `mise run align -- <project>/<slug> --align-messages` (or auto-detected when `stageMode: "strip"` and `lyrics: []`) so Whisper forced alignment populates exact `time` AND `endTime` on every `ChatMessage`.
- **全屏原生微信模式 (`stageMode: "phone"`, Legacy / narrative monologue mode)**:
  - **Music & Lyrics are the main narrative engine** with sparse **2–4 punchy anchor messages per scene** and floating `LyricOverlay` (`slam`, `double`, `pop-word`, `kinetic-slide`).

---

## Phase 1: Story → Natural Chat Lyrics & Google Flow Music Prompt

### 1. Gather Context
- Read the episode script from SQLite via CLI:
  ```bash
  mise run cli:dev -- episode script get <project>/<slug>
  ```
- Confirm participants (`isSelf`, names, avatars) and theme (`light` / `dark`).
- Collect the user's raw chat logs, story premise, or punchlines.

### 2. Target Structure & Duration
- Default to **60–90 seconds (1:00–1:30)** golden short-video length (4–5 tight acts + brief outro: `[Verse 1]`, `[Pre-Chorus]`, `[Chorus]`, `[Bridge]`, `[Final Chorus]`, `[Outro]`). Only extend to ~120s if the story genuinely needs 6 acts.
- **Always reserve a 2–4s `[Outro]`**: Never end the lyrics on a hard cut flush with the final second—leave a short musical resolution, final beat decay, or 1-line closing tag + instrumental tail so the ending feels landed rather than abruptly chopped off.

### 3. Lyrics Craft Rules
- **真实聊天感优先，严禁强行押韵与句式对齐 (Authentic Chat First — NO Forced Rhymes or Uniform Line Lengths)**:
  - **不要句句硬凑押韵、不要把每行写成字数工整的对仗句！** 强制押韵（如每段死扣同一个韵脚）或句式过于整齐，会瞬间失去微信聊天记录的真实感，变成尴尬的“打油诗 / 数来宝”。
  - **保留真实微信聊天的长短错落感**：像真人发微信一样，自然混用超短反应（如 `额`、`啊？`、`卧槽`、`+1`、`行吧`、`真的假的`）和正常口语短句（6–14 字）。一个人情绪激动时可以连发两三条短消息，而不是憋成一句工整的七言诗。
  - **顺口、好笑、有梗大于押韵**：如果某两句金句/副歌刚好顺口带韵可以留着，但**绝不为了押韵去编造真人绝不会打出来的生硬词句**（例如“绝不差”“全泡汤”“别掉档”）。
- **Breathable real-WeChat phrasing (好唱不烫嘴)**: Avoid cramming 18+ characters or awkward tongue-twisters into one bubble—just like real WeChat chatting, break longer thoughts into 2–3 quick consecutive bubbles so the AI vocalist delivers them naturally without rushing or slurring.
- **Mode-aware writing**:
  - In `strip` mode (**Bubble IS the Lyric**), every lyric line IS the literal WeChat bubble shown on screen—write 100% authentic conversational chat lines with natural pacing, reactions, and comedic twists.
  - In `phone` mode, lyrics may weave in brief narrator/inner-monologue commentary around sparse anchor bubbles, still keeping wording natural and conversational rather than stiffly rhymed.

### 4. Google Flow Music Prompt Formula
Always include these constraints in `script.musicPrompt.prompt` (prompt template: `Mandarin vocal song for a fast-paced vertical comedy chat short video, strictly <BPM> BPM, <M:SS> duration.` + `Genre & Style` + `Vocals` + `Instrumentation` + `Mood & Mix`):
- **Tempo & Duration**: `strictly 108–115 BPM, <M:SS> duration.` (or preset BPM below)
- **Zero Intro**: `NO instrumental intro — lead vocal enters immediately on beat 1 (0:00).`
- **Smooth Outro**: `Clean 2-to-4 second outro after the final vocal line — resolve on a clear final beat/chord with natural reverb tail and smooth fade-out (NEVER abruptly hard-cut right on the last syllable).`
- **Vocal Cadence & Timbre**: `one single solo male Mandarin rap vocalist throughout the entire track—loud, booming, resonant, ultra-clear crisp diction, dry upfront lead vocal; unhurried, deliberate half-time rap cadence (NEVER fast or rushed) with crisp 1-to-2 beat staccato pauses between short phrases; tight multi-layered vocal harmonies (stacked unison, octave, and chordal backing harmonies from the same voice) hitting sharply on rhyming line endings and chorus hooks.`
- **Minimalist Beat**: `stripped-back minimalist percussion only—punchy dry kick, crisp snapping snare, tight handclaps, subtle sub-bass pulse, dramatic beat stops on pauses; NO intro buildup, NO busy melodic synths, NO cluttered background instruments.`

#### Style Presets (风格预设库 — 在 SKILL 中持续打磨)
Default to **爆裂摇滚 · 情绪过山车（爆款首选）** for `stageMode: "strip"` viral chat-singing videos, or **极简重拍 · 复合和声说唱** for `stageMode: "phone"`:

0. **爆裂摇滚 · 情绪过山车（爆款首选）** (`132 BPM`, Strip Stage Default)
   - **Genre & Style**: `Explosive Mandarin Comedy Pop-Rock / Arena Funk-Rock anthem for viral vertical WeChat chat singing videos, featuring extreme dynamic contrast (deadpan spoken/conversational verses exploding into soaring, dramatic belting rock choruses) and NO instrumental intro (vocals start immediately on beat 1 at 0:00)`
   - **Vocals**: `ultra-expressive Mandarin rock vocalist with crystal-clear theatrical diction—deadpan conversational phrasing in verses exploding into gritty, soaring high-belt rock screams and sustained power notes on punchlines and choruses, punctuated by abrupt beat-stops`
   - **Instrumentation**: `tight punchy live rock drums, crunchy overdriven electric guitars, funky slap bass groove, dramatic drum-fill risers, hard silent stop-time breaks right before deadpan punchlines`
   - **Mood & Mix**: `hilariously over-the-top melodrama, viral Douyin short-video energy, razor-sharp upfront vocals with huge verse-to-chorus emotional whiplash`

0b. **魔性 Funk 吐槽 · 灵魂飙歌** (`124 BPM`, Strip Stage Roast/Bestie Default)
   - **Genre & Style**: `High-drama Mandarin Funk-Soul Rock / Comedic Groove track built for viral WeChat chat roast videos, with razor-sharp stop-and-go rhythmic breaks and NO instrumental intro`
   - **Vocals**: `theatrical, sassy Mandarin pop-soul vocalist flipping between deadpan talk-singing, silky falsetto pleading, and explosive raspy high-belt roars`
   - **Instrumentation**: `slapping funky bassline, crisp snapping snare, choppy rhythmic electric guitar, brass horn stabs, sudden full-band freeze-breaks`
   - **Mood & Mix**: `addictive head-nodding groove, peak internet comedy sass, ultra-clear crisp lyrics`

1. **极简重拍 · 复合和声说唱** (`108 BPM`, Phone Mode Default)
   - **Genre & Style**: `Minimalist, beat-driven Mandarin Hip-Hop / Rap with bold layered vocal harmonies, spacious rhythmic pauses, and NO instrumental intro (vocals start immediately on beat 1 at 0:00)`
   - **Vocals**: `one single solo male Mandarin rap vocalist throughout the entire track—loud, booming, resonant, ultra-clear crisp diction, dry upfront lead vocal; unhurried, deliberate half-time rap cadence (NEVER fast or rushed) with crisp 1-to-2 beat rhythmic pauses and staccato gaps between short phrases; tight multi-layered vocal harmonies (stacked unison, octave, and chordal backing harmonies from the same voice) hitting sharply on rhyming line endings and chorus hooks`
   - **Instrumentation**: `stripped-back minimalist percussion only—punchy dry kick, crisp snapping snare, tight handclaps, subtle sub-bass pulse, dramatic beat drops/stops on pauses; NO intro buildup, NO busy melodic synths, NO cluttered background instruments, leaving maximum headroom for the loud clear vocal and layered harmonies`
   - **Mood & Mix**: `commanding, impactful, tight groove with crisp stop-and-go rhythmic punch and crystal-clear articulation`

2. **洗脑说唱 Pop-Rap** (`120 BPM`)
   - **Genre & Style**: `Catchy Mandarin comedic Pop-Rap / rhythmic Hip-Hop track`
   - **Vocals**: `crisp, playful conversational Mandarin rap & melodic hook vocals with expressive comedic timing and punchy ad-libs`
   - **Instrumentation**: `bouncy 808 bassline, snappy claps, crisp trap hi-hats, bright pluck synths, sudden record-stop pauses on punchlines`
   - **Mood & Mix**: `witty, relatable internet humor, infectious head-nodding groove with clear vocal diction`

3. **搞笑魔性 Funk-Pop** (`128 BPM`)
   - **Genre & Style**: `Upbeat modern Mandarin Funk-Pop / Nu-Disco vocal track`
   - **Vocals**: `bright, energetic Mandarin pop vocals with cheeky theatrical delivery and catchy call-and-response chorus harmonies`
   - **Instrumentation**: `punchy four-on-the-floor kick, groovy slap bass, retro synth stabs, playful muted funk guitar chops, crisp brassy hits`
   - **Mood & Mix**: `hyper-catchy, hilarious, fast-paced short-drama vibe with explosive chorus drops`

4. **燃向电子摇滚** (`135 BPM`)
   - **Genre & Style**: `High-energy Mandarin Indie Electronic Rock vocal anthem`
   - **Vocals**: `passionate, slightly gritty Mandarin rock vocals that escalate from deadpan verses into a soaring shout-along chorus`
   - **Instrumentation**: `crunchy rhythm electric guitar, live driving drums, pulsing analog bass synth, dramatic snare risers into huge chorus payoffs`
   - **Mood & Mix**: `rebellious, cathartic, chaotic hustle energy with triumphant comic relief`

5. **反差戏腔 / 抒情** (`110 BPM`)
   - **Genre & Style**: `Dramatic Mandarin Guofeng Pop-Ballad with playful Peking Opera (戏腔) vocal twists`
   - **Vocals**: `overly earnest, melodramatic Mandarin ballad vocals suddenly flipping into witty traditional opera falsetto hooks`
   - **Instrumentation**: `expressive guzheng & erhu flourishes blended with modern trap beats, lush cinematic strings, crisp sub bass`
   - **Mood & Mix**: `deadpan serious-to-hilarious contrast, theatrical storytelling, memorable viral hook`

### 5. Save Phase 1 Output & Handoff
- Write `musicPrompt` (`bpm`, `style`, `prompt`, `lyrics`) and sparse draft scenes into SQLite via:
  ```bash
  mise run cli:dev -- episode script set <project>/<slug> -f <json-file>
  ```
- Present the ready-to-paste combined prompt (`prompt` + `Lyrics:`) to the user and wait for them to generate the MP3 in Google Flow Music.

---

## Phase 2: Audio Analysis → Beat-Locked Chat, Lyrics, Effects & Render QA

### 1. Ingest Audio
- Locate the generated MP3 (e.g., in `~/Downloads/` or `assets/`), copy it to `storage/projects/<project>/episodes/<slug>/assets/music-v<N>-<slug>.mp3` (remove duplicates if identical MD5).
- Measure exact duration with `ffprobe` and set `durationSec` so the ending never clips or feels rushed:
  - If the track already includes a natural **1.5–4s** musical outro/decay tail, set `durationSec` to at least `Math.ceil(duration)` (never round down and clip the tail).
  - If the track ends tightly right on the last vocal syllable (<1.0s tail), pad `durationSec` by **+1.5–2.0s** beyond the audio end so the final chat bubble has visual breathing room to settle instead of slamming shut.
- Register the version in `audioVersions`, and set `audio` and `activeAudioVersionId`.

### 2. Auto-Align Real Timestamps (Deterministic Forced Alignment + Targeted QA)
Never estimate timestamps by listening to a full 60–120s track in one shot (multimodal audio estimation drifts by 3–9s after the first minute). Always use the local offline forced-alignment pipeline first:

1. **Run deterministic forced alignment + BPM beat-grid detection**:
   ```bash
   mise run align -- <project>/<slug>
   ```
   - Uses local offline Whisper forced alignment (`stable-ts`, zero API key) against the episode's known `lyrics[]` (or bootstraps from `musicPrompt.lyrics` if `lyrics[]` is empty).
   - Automatically detects real BPM & beat phase, snaps scene transitions to the beat grid, cascade-syncs `scenes[]`, `messages[]`, `typingSpans[]`, and `effects[]`, enforces non-overlap / recall / outro-tail constraints, and writes back to SQLite.
   - Use `--dry-run` to preview or `--json` for structured output; supports `--model small|medium|turbo` and `--offset <sec>`.
2. **Targeted Agent QA on Flagged Windows Only**:
   - Check the `Recommended Agent QA Audio Slices` section printed by `mise run align`.
   - ONLY if lines are flagged (`LOW_CONF`, `LONG_LINE`, `SHORT_LINE`, `GAP_*`), listen to those specific **10–15s audio slices** via `read_file` (`AudioOptions` with exact `StartTime`/`EndTime` in ms) and fine-tune just those lines/bubbles.
   - For unflagged high-confidence lines, trust the forced-alignment timestamps directly.

### 3. Build Beat-Locked `script.json`
- **Scenes (`scenes[]`)**: Set each scene's `startTime` to the exact section transition beat. Use the 4 polished transitions (`slide-left`, `notif-drop`, `snap-cut`, `slide-up`, or `"random"`). Avoid legacy `flip`/`zoom-in`.
- **Sparse Punchy Chat (`messages[]`)**: Place **2–4 high-impact messages per scene** (text punchlines, images, voice bubbles, recalls, red packets, transfers) snapped directly onto the vocal beats they correspond to. Keep WeChat phrasing natural and snappy—never clutter the screen.
- **Dynamic On-Screen Lyrics (`lyrics[]`)**: Populate line-by-line or couplet-by-couplet timed `LyricLine` entries matching the real audio timestamps:
  - Set `intensity`: `"normal"` for verses/bridges, `"chorus"` for risers/pre-chorus peaks, `"drop"` for main choruses/final drops.
  - Omit `style` (or set `"auto"`) to let the engine deterministically rotate across the 4 kinetic styles (`slam`, `double`, `pop-word`, `kinetic-slide`), or explicitly set `"double"` on rap double-rhyme / chorus punchlines (`×2` stamp + echo). Do NOT add `subtext` clutter.
  - Wrap key rhyming words or punchlines in `**...**` (e.g., `"AI短剧，连载**我来搞**"`) to trigger `LyricOverlay` color highlight.
- **Camera Effects (`effects[]`) — Short & Punchy (4 Curated Shots)**: Never use long continuous shaking. Use the 4 curated short-duration shots sparingly on key narrative beats:
  - `zoom-punch` (`durationSec: 2.0`, optional `focusX`/`focusY` 0–100): fast focus push-in onto a punchline bubble (~2s total).
  - `shake` (`durationSec: 0.5`): short, punchy damped shock shake on big reveals/hits.
  - `twist` (`durationSec: 1.2`): dramatic whip-tilt + subtle 3D perspective turn on plot twists / reversals.
  - `glitch` (`durationSec: 0.5`): crisp RGB slice tear on breakdown / zero-balance moments.
- **Smooth Ending / Outro Pacing (平滑收尾)**:
  - **Closing chat bubble**: Land the final punchline message at least **1.5–2.5s before `durationSec`** so viewers have enough time to read it before the video ends.
  - **Final lyric exit**: Hold the final `LyricLine` briefly (~0.4–0.8s) after the last word finishes, then set its `endTime` **0.5–1.5s before `durationSec`** (avoid pinning `endTime === durationSec` so the subtitle fades out cleanly instead of cutting off on the last frame).
  - **Outro camera settle**: Let any final `zoom-punch` or `twist` resolve before the last 1.0s; avoid triggering `shake` or `glitch` right at the end.

### 4. Render & Audiovisual QA
- Validate JSON syntax, then render:
  ```bash
  (cd website && bun scripts/render.ts <project>/<slug>)
  ```
- Inspect the rendered `storage/projects/<project>/episodes/<slug>/out.mp4` using `read_file` with `VideoOptions` (`ContentLayers: ["frames", "audio"]`, `FPS: 0.5`, covering the full duration in chunks).
- Verify:
  1. Scene transitions and message bubbles land cleanly on the vocal beats.
  2. `LyricOverlay` text is readable, unclipped, and synced to the vocals.
  3. Audio/SFX balance is punchy with no clipping or desync.
  4. Ending feels smooth and resolved: the final beat/vocal decays naturally without an abrupt cut, the closing chat bubble has breathing room to read, and the final lyric exits cleanly before the last frame.
