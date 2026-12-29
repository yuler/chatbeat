---
name: chatbeat-music-first
description: Produce high-rhythm ChatBeat vertical short-drama episodes using a Music-First (以歌定画) two-phase workflow: (1) write narrative, strong-rhyme, zero-intro lyrics & Google Flow Music prompt first; (2) after the MP3 is generated, analyze its real vocal/beat timestamps and snap sparse, punchy WeChat anchor bubbles, dynamic lyric subtitles, and camera effects onto the beat, then render and inspect out.mp4. Use whenever creating, rewriting, or syncing a ChatBeat episode.
---

# ChatBeat Music-First Production Workflow (以歌定画)

## Core Principle

Never write dense 40+ message chat scripts with guessed timestamps *before* the music exists. AI music generators (Google Flow Music / Lyria) decide their own intro length, verse cadence, and beat drops—pre-hardcoded chat timestamps always desync.

Instead, invert the balance:
- **Music & Lyrics are the main narrative engine**: rich storytelling, emotional吐槽, strong end-rhymes, and punchy rhythmic pauses carry the full story.
- **WeChat Chat is sparse, high-impact visual proof**: only **2–4 punchy anchor messages per scene** (key lines, images, voice transcripts, recalls, red packets, transfers) popping strictly on the beat.
- **On-screen `LyricOverlay`** displays the sung story above the WeChat input bar with BPM-synced bounce and `**keyword**` emphasis.

---

## Phase 1: Story → Rich Rhymed Lyrics & Google Flow Music Prompt

### 1. Gather Context
- Read the episode script from SQLite via CLI:
  ```bash
  mise run cli:dev -- episode script get <project>/<slug>
  ```
- Confirm participants (`isSelf`, names, avatars) and theme (`light` / `dark`).
- Collect the user's raw chat logs, story premise, or punchlines.

### 2. Target Structure & Duration
- Default to **60–90 seconds (1:00–1:30)** golden short-video length (4–5 tight acts: `[Verse 1]`, `[Pre-Chorus]`, `[Chorus]`, `[Bridge]`, `[Final Chorus]`). Only extend to ~120s if the story genuinely needs 6 acts.

### 3. Lyrics Craft Rules
- **Short staccato phrasing (`3+5` or `7–10` Chinese chars per line)**: Keep every line crisp and breathable so the AI vocalist NEVER rushes, slurs, or invents gibberish filler.
- **Narrative richness over verbatim copy**: Sing the context, inner monologue, and punchlines—do not blindly dump every chat bubble verbatim.
- **Strong per-section end-rhymes (分段换韵)**: Every section (3–4 lines) shares ONE booming, clean Mandarin end-rhyme (preferring 双押 or strong open vowels like `-ang`, `-ao`, `-an`, `-ian`, `-ong`). Switch rhymes on each new section for maximum lift.
- **Avoid tongue-twisters**: Never cram 16+ characters or awkward consonant clusters into one line.

### 4. Google Flow Music Prompt Formula
Always include these constraints in `script.musicPrompt.prompt`:
- **Tempo & Duration**: `strictly 108–115 BPM, <M:SS> duration.`
- **Zero Intro**: `NO instrumental intro — lead vocal enters immediately on beat 1 (0:00).`
- **Vocal Cadence & Timbre**: `one single solo male Mandarin rap vocalist throughout the entire track—loud, booming, resonant, ultra-clear crisp diction, dry upfront lead vocal; unhurried, deliberate half-time rap cadence (NEVER fast or rushed) with crisp 1-to-2 beat staccato pauses between short phrases; tight multi-layered vocal harmonies (stacked unison, octave, and chordal backing harmonies from the same voice) hitting sharply on rhyming line endings and chorus hooks.`
- **Minimalist Beat**: `stripped-back minimalist percussion only—punchy dry kick, crisp snapping snare, tight handclaps, subtle sub-bass pulse, dramatic beat stops on pauses; NO intro buildup, NO busy melodic synths, NO cluttered background instruments.`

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
- Measure exact duration with `ffprobe` and set `durationSec` to match (`Math.round(duration)`).
- Register the version in `audioVersions`, and set `audio` and `activeAudioVersionId`.

### 2. Listen & Map Real Timestamps
- Listen to the MP3 using `read_file` with `AudioOptions` (`StartTime: 0, EndTime: 300000`).
- Log exact timestamps (to 0.1s–0.5s precision) for:
  - Intro duration (if any) & first vocal entry
  - Every section boundary (`[Verse 1]`, `[Pre-Chorus]`, `[Chorus]`, `[Bridge]`, `[Final Chorus]`)
  - Every vocal line start/end and dramatic beat stops/drops

### 3. Build Beat-Locked `script.json`
- **Scenes (`scenes[]`)**: Set each scene's `startTime` to the exact section transition beat. Use varied transitions (`flip`, `zoom-in`, `slide-left`, `slide-up`).
- **Sparse Punchy Chat (`messages[]`)**: Place **2–4 high-impact messages per scene** (text punchlines, images, voice bubbles, recalls, red packets, transfers) snapped directly onto the vocal beats they correspond to. Keep WeChat phrasing natural and snappy—never clutter the screen.
- **Dynamic On-Screen Lyrics (`lyrics[]`)**: Populate line-by-line or couplet-by-couplet timed `LyricLine` entries matching the real audio timestamps:
  - Set `intensity`: `"normal"` for verses/bridges, `"chorus"` for risers/pre-chorus peaks, `"drop"` for main choruses/final drops.
  - Wrap key rhyming words or punchlines in `**...**` (e.g., `"AI短剧，连载**我来搞**"`) to trigger `LyricOverlay` color highlight.
- **Camera Effects (`effects[]`)**: Snap `beat-pulse` to chorus/drop spans, `zoom-punch`/`flash` to key punchlines, `heartbeat` to tense/boss moments, `glitch`/`shake` to reversals and rejections. (WeChat SFX automatically ducks during `chorus`/`drop`/`beat-pulse`.)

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
