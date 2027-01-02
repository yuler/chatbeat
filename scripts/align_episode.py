#!/usr/bin/env -S uv run --python 3.13 --script
# /// script
# requires-python = ">=3.11,<3.14"
# dependencies = [
#   "stable-ts>=2.19.0",
#   "openai-whisper>=20240930",
# ]
# ///
"""
ChatBeat Automatic Audio-to-Script Alignment Tool.

Uses local open-source Whisper forced alignment (`stable-ts` `model.align()`,
100% offline, no API key required) + FFmpeg DSP beat-grid detection to align
an episode's known lyrics, scene transitions, chat messages, typing spans,
and camera effects to the real audio track.

Usage:
  mise run align -- <project>/<slug>
  uv run scripts/align_episode.py demo/christmas-return --dry-run
  uv run scripts/align_episode.py demo/christmas-return --model small --json
"""

from __future__ import annotations

import argparse
import copy
import json
import math
import os
import re
import struct
import subprocess
import sys
import tempfile
import warnings
from pathlib import Path
from typing import Any

# Silence harmless upstream SyntaxWarning from stable-ts regex docstring
warnings.filterwarnings("ignore", category=SyntaxWarning)


def round1(val: float) -> float:
    return round(val * 10.0) / 10.0


def clamp(val: float, lo: float, hi: float) -> float:
    return max(lo, min(hi, val))


def strip_markdown_bold(text: str) -> str:
    return re.sub(r"\*\*", "", text).strip()


def find_repo_root() -> Path:
    env_root = os.environ.get("CHATBEAT_ROOT")
    if env_root:
        return Path(env_root).resolve()
    return Path(__file__).resolve().parent.parent


def find_storage_dir(repo_root: Path) -> Path:
    env_storage = os.environ.get("CHATBEAT_STORAGE_DIR")
    if env_storage:
        return Path(env_storage).resolve()
    return repo_root / "storage"


def run_chatbeat_cli(repo_root: Path, args: list[str]) -> str:
    cli_dir = repo_root / "cli"
    dist_bin = cli_dir / "dist" / "chatbeat"
    if dist_bin.exists() and os.access(dist_bin, os.X_OK):
        cmd = [str(dist_bin), *args]
        cwd = repo_root
    else:
        cmd = ["go", "run", "./cmd/chatbeat", *args]
        cwd = cli_dir
    res = subprocess.run(cmd, cwd=cwd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(
            f"chatbeat CLI failed ({' '.join(cmd)}):\n{res.stderr.strip() or res.stdout.strip()}"
        )
    return res.stdout


def load_episode_script(repo_root: Path, ref: str) -> dict[str, Any]:
    raw = run_chatbeat_cli(repo_root, ["episode", "script", "get", ref])
    idx = raw.find("{")
    if idx < 0:
        raise RuntimeError(f"Unexpected output from episode script get: {raw[:200]}")
    return json.loads(raw[idx:])


def save_episode_script(repo_root: Path, ref: str, script: dict[str, Any]) -> None:
    with tempfile.NamedTemporaryFile("w", suffix=".json", delete=False, encoding="utf-8") as tf:
        json.dump(script, tf, ensure_ascii=False, indent=2)
        tmp_path = tf.name
    try:
        run_chatbeat_cli(
            repo_root,
            ["episode", "script", "set", ref, "-f", tmp_path, "-y"],
        )
    finally:
        try:
            os.unlink(tmp_path)
        except OSError:
            pass


def probe_audio_duration(audio_path: Path) -> float:
    out = subprocess.check_output(
        [
            "ffprobe",
            "-v",
            "error",
            "-show_entries",
            "format=duration",
            "-of",
            "default=noprint_wrappers=1:nokey=1",
            str(audio_path),
        ],
        text=True,
    ).strip()
    return float(out)


def detect_bpm_and_phase(
    audio_path: Path, hint_bpm: float | None = None
) -> dict[str, float]:
    """Detect real BPM and beat-1 phase using low-frequency kick onset alignment."""
    cmd = [
        "ffmpeg",
        "-v",
        "error",
        "-i",
        str(audio_path),
        "-af",
        "lowpass=f=180",
        "-ac",
        "1",
        "-ar",
        "4000",
        "-f",
        "s16le",
        "-",
    ]
    raw = subprocess.check_output(cmd)
    n_samples = len(raw) // 2
    if n_samples < 4000:
        bpm = float(hint_bpm or 110.0)
        return {"bpm": bpm, "phase": 0.0, "beatSec": 60.0 / bpm, "barSec": 240.0 / bpm}

    samples = struct.unpack("<" + "h" * n_samples, raw)
    hop = 40  # 10ms at 4000 Hz
    env = []
    for i in range(0, n_samples - hop, hop):
        chunk = samples[i : i + hop]
        env.append(math.sqrt(sum(x * x for x in chunk) / len(chunk)))

    onset = [max(0.0, env[i] - env[i - 1]) for i in range(1, len(env))]
    dur_sec = len(onset) / 100.0

    lo_bpm = int(max(75, (hint_bpm - 18) if hint_bpm else 85) * 10)
    hi_bpm = int(min(165, (hint_bpm + 18) if hint_bpm else 148) * 10)

    best_score = -1.0
    best_bpm = float(hint_bpm or 110.0)
    best_phase = 0.0

    for bpm_10 in range(lo_bpm, hi_bpm + 1, 5):
        bpm = bpm_10 / 10.0
        period = 60.0 / bpm
        max_ph = int(period * 100)
        for ph in range(0, max_ph, 2):
            t = ph / 100.0
            s = 0.0
            cnt = 0
            while t < dur_sec:
                idx = int(round(t * 100))
                if 0 <= idx < len(onset):
                    s += onset[idx]
                    cnt += 1
                t += period
            if cnt > 0:
                score = s / cnt
                # Gentle prior toward hint_bpm (within +-2 BPM) to avoid 4/3 or 3/2 harmonic traps
                if hint_bpm and abs(bpm - hint_bpm) <= 2.0:
                    score *= 1.06
                if score > best_score:
                    best_score = score
                    best_bpm = bpm
                    best_phase = ph / 100.0

    beat_sec = 60.0 / best_bpm
    return {
        "bpm": round(best_bpm, 1),
        "phase": round(best_phase, 2),
        "beatSec": round(beat_sec, 4),
        "barSec": round(beat_sec * 4.0, 4),
    }


def preprocess_vocal_audio(audio_path: Path, use_bandpass: bool) -> Path:
    """Convert audio to 16kHz mono WAV (optionally vocal-bandpass filtered)."""
    tf = tempfile.NamedTemporaryFile(suffix=".wav", delete=False)
    tf.close()
    out_path = Path(tf.name)
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(audio_path)]
    if use_bandpass:
        # Gentle vocal emphasis: removes deep sub-bass kicks & harsh hi-hat fizz while preserving crisp Mandarin consonants
        cmd += ["-af", "highpass=f=160,lowpass=f=5000"]
    cmd += ["-ac", "1", "-ar", "16000", str(out_path)]
    subprocess.run(cmd, check=True)
    return out_path


def run_forced_alignment(
    audio_path: Path,
    plain_lines: list[str],
    model_name: str,
    language: str,
    device: str,
    use_bandpass: bool,
) -> list[dict[str, Any]]:
    """Run stable-ts Whisper forced alignment for known lyric lines."""
    import stable_whisper  # type: ignore

    wav_path = preprocess_vocal_audio(audio_path, use_bandpass=use_bandpass)
    try:
        # Whisper DTW alignment is most reliable on CPU (MPS has occasional sparse op quirks),
        # and on Apple Silicon CPU `small` runs a 2-minute track in ~6-12s.
        model = stable_whisper.load_model(model_name, device=device)
        text = "\n".join(plain_lines)
        result = model.align(
            str(wav_path),
            text,
            language=language,
            original_split=True,
            fast_mode=False,
            verbose=False,
        )
        if result is None:
            raise RuntimeError("stable-ts model.align() returned None")

        segments = list(result.segments)
        aligned: list[dict[str, Any]] = []

        if len(segments) == len(plain_lines):
            for seg, expected in zip(segments, plain_lines):
                words = list(seg.words) if getattr(seg, "words", None) else []
                probs = [
                    float(w.probability)
                    for w in words
                    if getattr(w, "probability", None) is not None
                ]
                start = float(words[0].start) if words else float(seg.start)
                end = float(words[-1].end) if words else float(seg.end)
                aligned.append(
                    {
                        "text": expected,
                        "start": start,
                        "end": max(end, start + 0.2),
                        "confidence": round(sum(probs) / len(probs), 3) if probs else 0.0,
                        "minProb": round(min(probs), 3) if probs else 0.0,
                        "wordCount": len(words),
                    }
                )
        else:
            # Fallback: flatten all words and greedily match characters to each line
            all_words = [w for seg in segments for w in (getattr(seg, "words", None) or [])]
            w_idx = 0
            for expected in plain_lines:
                clean_target = re.sub(r"[\s，。！？、,.!?:：；;\"'“”‘’\-~～]", "", expected)
                collected = []
                acc = ""
                while w_idx < len(all_words) and len(acc) < max(1, len(clean_target)):
                    w = all_words[w_idx]
                    w_txt = re.sub(r"[\s，。！？、,.!?:：；;\"'“”‘’\-~～]", "", w.word)
                    collected.append(w)
                    acc += w_txt
                    w_idx += 1
                if collected:
                    probs = [
                        float(w.probability)
                        for w in collected
                        if getattr(w, "probability", None) is not None
                    ]
                    start = float(collected[0].start)
                    end = float(collected[-1].end)
                    aligned.append(
                        {
                            "text": expected,
                            "start": start,
                            "end": max(end, start + 0.2),
                            "confidence": round(sum(probs) / len(probs), 3) if probs else 0.0,
                            "minProb": round(min(probs), 3) if probs else 0.0,
                            "wordCount": len(collected),
                        }
                    )
                else:
                    prev_end = aligned[-1]["end"] if aligned else 0.0
                    aligned.append(
                        {
                            "text": expected,
                            "start": prev_end,
                            "end": prev_end + 1.5,
                            "confidence": 0.0,
                            "minProb": 0.0,
                            "wordCount": 0,
                        }
                    )

        return aligned
    finally:
        try:
            os.unlink(wav_path)
        except OSError:
            pass


def snap_to_beat(t: float, beat_info: dict[str, float], max_delta: float = 0.22) -> float:
    phase = beat_info["phase"]
    beat = beat_info["beatSec"]
    if beat <= 0:
        return t
    nearest = phase + round((t - phase) / beat) * beat
    if abs(nearest - t) <= max_delta and nearest >= 0:
        return nearest
    return t


def build_control_points(
    old_lyrics: list[dict[str, Any]],
    new_lyrics: list[dict[str, Any]],
    old_dur: float,
    new_dur: float,
) -> list[tuple[float, float]]:
    """Build strictly monotonic piecewise-linear (old_t -> new_t) control points from lyrics."""
    pts: list[tuple[float, float]] = [(0.0, 0.0)]
    for old_l, new_l in zip(old_lyrics, new_lyrics):
        pts.append((float(old_l["startTime"]), float(new_l["startTime"])))
    if old_lyrics and new_lyrics:
        pts.append((float(old_lyrics[-1]["endTime"]), float(new_lyrics[-1]["endTime"])))
    pts.append((max(old_dur, pts[-1][0] + 0.1), max(new_dur, pts[-1][1] + 0.1)))

    # Enforce strictly increasing x and non-decreasing y
    cleaned: list[tuple[float, float]] = [pts[0]]
    for x, y in pts[1:]:
        px, py = cleaned[-1]
        if x <= px + 1e-4:
            continue
        cleaned.append((x, max(py, y)))
    return cleaned


def map_time_piecewise(t: float, control_points: list[tuple[float, float]]) -> float:
    if not control_points:
        return t
    if t <= control_points[0][0]:
        return control_points[0][1]
    for i in range(1, len(control_points)):
        x0, y0 = control_points[i - 1]
        x1, y1 = control_points[i]
        if t <= x1:
            if x1 - x0 <= 1e-6:
                return y0
            ratio = (t - x0) / (x1 - x0)
            return y0 + ratio * (y1 - y0)
    return control_points[-1][1]


def map_with_nearest_lyric_snap(
    old_t: float,
    old_lyrics: list[dict[str, Any]],
    new_lyrics: list[dict[str, Any]],
    control_points: list[tuple[float, float]],
    snap_radius: float = 0.45,
) -> float:
    """
    If an event was anchored right next to a lyric start (within +-snap_radius),
    preserve its exact relative offset to that lyric; otherwise use piecewise-linear mapping.
    """
    best_idx = -1
    best_abs = snap_radius + 1.0
    for i, old_l in enumerate(old_lyrics):
        diff = abs(old_t - float(old_l["startTime"]))
        if diff < best_abs:
            best_abs = diff
            best_idx = i
    if best_idx >= 0 and best_abs <= snap_radius:
        rel = old_t - float(old_lyrics[best_idx]["startTime"])
        return max(0.0, float(new_lyrics[best_idx]["startTime"]) + rel)
    return map_time_piecewise(old_t, control_points)


def align_script_data(
    original_script: dict[str, Any],
    aligned_raw: list[dict[str, Any]],
    audio_dur: float,
    beat_info: dict[str, float],
    cascade: bool = True,
    snap_scenes: bool = True,
    global_offset: float = 0.0,
) -> tuple[dict[str, Any], dict[str, Any]]:
    script = copy.deepcopy(original_script)
    old_lyrics = original_script.get("lyrics") or []
    new_lyrics = script.get("lyrics") or []
    old_dur = float(original_script.get("durationSec") or audio_dur)

    if len(old_lyrics) != len(aligned_raw):
        raise RuntimeError(
            f"Aligned line count mismatch: expected {len(old_lyrics)}, got {len(aligned_raw)}"
        )

    # 1. Determine clean durationSec (preserve outro tail, pad if vocals end tightly at EOF)
    last_vocal_end = aligned_raw[-1]["end"] + global_offset if aligned_raw else audio_dur
    natural_tail = audio_dur - last_vocal_end
    if natural_tail < 1.0:
        target_dur = float(math.ceil(max(audio_dur, last_vocal_end + 1.6)))
    else:
        target_dur = float(math.ceil(audio_dur))
    script["durationSec"] = int(target_dur) if target_dur.is_integer() else round1(target_dur)

    # 2. Apply raw aligned lyric timestamps + smooth boundaries
    line_reports: list[dict[str, Any]] = []
    for i, (ly, al) in enumerate(zip(new_lyrics, aligned_raw)):
        st = clamp(round1(al["start"] + global_offset), 0.0, target_dur - 0.3)
        et = clamp(round1(al["end"] + global_offset), st + 0.2, target_dur - 0.2)
        ly["startTime"] = st
        ly["endTime"] = et

    # Enforce strict monotonicity & close tiny visual gaps (<= 0.35s) so lyrics don't flicker
    for i in range(1, len(new_lyrics)):
        prev = new_lyrics[i - 1]
        cur = new_lyrics[i]
        if cur["startTime"] < prev["startTime"] + 0.15:
            cur["startTime"] = round1(prev["startTime"] + 0.15)
        if cur["endTime"] <= cur["startTime"] + 0.15:
            cur["endTime"] = round1(min(target_dur - 0.2, cur["startTime"] + 0.3))
        if prev["endTime"] > cur["startTime"]:
            prev["endTime"] = cur["startTime"]
        elif 0 < (cur["startTime"] - prev["endTime"]) <= 0.35:
            prev["endTime"] = cur["startTime"]

    # Smooth outro exit for final lyric (hold ~0.6s after last syllable, exit >=0.6s before video end)
    if new_lyrics:
        final_ly = new_lyrics[-1]
        desired_end = min(target_dur - 0.6, final_ly["endTime"] + 0.6)
        if desired_end > final_ly["startTime"] + 0.3:
            final_ly["endTime"] = round1(desired_end)

    # 3. Cascade sync scenes, messages, typingSpans, and effects
    scene_reports: list[dict[str, Any]] = []
    if cascade and new_lyrics:
        control_pts = build_control_points(old_lyrics, new_lyrics, old_dur, target_dur)
        scenes = script.get("scenes") or []
        old_scenes = original_script.get("scenes") or []

        # Map scene start times
        for s_idx, (sc, old_sc) in enumerate(zip(scenes, old_scenes)):
            old_s_start = float(old_sc.get("startTime", 0.0))
            if s_idx == 0 and old_s_start <= 0.05:
                sc["startTime"] = 0.0
            else:
                # Find first lyric line belonging to this scene
                anchor_idx = None
                for li, ol in enumerate(old_lyrics):
                    if float(ol["startTime"]) >= old_s_start - 0.45:
                        anchor_idx = li
                        break
                if anchor_idx is not None:
                    mapped = float(new_lyrics[anchor_idx]["startTime"])
                    if snap_scenes:
                        snapped = snap_to_beat(mapped, beat_info, max_delta=0.30)
                        # Prefer landing right on or slightly before the first vocal
                        if snapped <= mapped + 0.1:
                            mapped = snapped
                else:
                    mapped = map_time_piecewise(old_s_start, control_pts)
                prev_scene_t = float(scenes[s_idx - 1]["startTime"]) if s_idx > 0 else 0.0
                sc["startTime"] = round1(
                    clamp(mapped, prev_scene_t + 0.5, target_dur - 1.0)
                )

            scene_reports.append(
                {
                    "id": sc["id"],
                    "oldStart": old_s_start,
                    "newStart": sc["startTime"],
                    "delta": round1(sc["startTime"] - old_s_start),
                }
            )

        # Map messages & typingSpans inside each scene
        for s_idx, (sc, old_sc) in enumerate(zip(scenes, old_scenes)):
            sc_start = float(sc["startTime"])
            next_sc_start = (
                float(scenes[s_idx + 1]["startTime"])
                if s_idx + 1 < len(scenes)
                else target_dur
            )
            msg_upper = max(sc_start + 0.2, next_sc_start - 0.15)
            if s_idx == len(scenes) - 1:
                # Leave reading room before final frame
                msg_upper = min(msg_upper, target_dur - 1.2)

            msg_by_id: dict[str, dict[str, Any]] = {}
            prev_msg_t = sc_start
            for msg, old_msg in zip(sc.get("messages") or [], old_sc.get("messages") or []):
                old_mt = float(old_msg["time"])
                mapped_t = map_with_nearest_lyric_snap(
                    old_mt, old_lyrics, new_lyrics, control_pts
                )
                # Ensure message stays inside its scene and respects chronological order
                new_mt = clamp(mapped_t, max(sc_start, prev_msg_t), msg_upper)

                # Enforce recall after targetMessageId
                if msg.get("type") == "recall" and msg.get("targetMessageId"):
                    target_msg = msg_by_id.get(msg["targetMessageId"])
                    if target_msg is not None:
                        new_mt = max(new_mt, float(target_msg["time"]) + 0.4)
                        new_mt = min(new_mt, msg_upper)

                msg["time"] = round1(new_mt)
                if "endTime" in old_msg and old_msg["endTime"] is not None:
                    mapped_et = map_time_piecewise(float(old_msg["endTime"]), control_pts)
                    msg["endTime"] = round1(
                        clamp(mapped_et, msg["time"] + 0.3, min(next_sc_start, target_dur - 0.3))
                    )
                prev_msg_t = msg["time"]
                msg_by_id[msg["id"]] = msg

            for span, old_span in zip(
                sc.get("typingSpans") or [], old_sc.get("typingSpans") or []
            ):
                st = map_with_nearest_lyric_snap(
                    float(old_span["startTime"]), old_lyrics, new_lyrics, control_pts
                )
                et = map_with_nearest_lyric_snap(
                    float(old_span["endTime"]), old_lyrics, new_lyrics, control_pts
                )
                st = clamp(st, sc_start, msg_upper - 0.2)
                et = clamp(et, st + 0.2, msg_upper)
                span["startTime"] = round1(st)
                span["endTime"] = round1(et)

        # Map camera effects
        for fx, old_fx in zip(
            script.get("effects") or [], original_script.get("effects") or []
        ):
            old_ft = float(old_fx["startTime"])
            mapped_ft = map_with_nearest_lyric_snap(
                old_ft, old_lyrics, new_lyrics, control_pts
            )
            fx["startTime"] = round1(clamp(mapped_ft, 0.0, target_dur - 0.8))

    # 4. Build diagnostic report & flag lines that warrant Agent slice inspection
    flagged_windows: list[dict[str, Any]] = []
    shifts: list[float] = []
    confs: list[float] = []

    for i, (old_l, new_l, al) in enumerate(zip(old_lyrics, new_lyrics, aligned_raw)):
        old_s = float(old_l["startTime"])
        new_s = float(new_l["startTime"])
        new_e = float(new_l["endTime"])
        dur = round1(new_e - new_s)
        delta = round1(new_s - old_s)
        conf = float(al["confidence"])
        shifts.append(abs(delta))
        confs.append(conf)

        flags: list[str] = []
        if conf < 0.45:
            flags.append("LOW_CONF")
        if dur > 4.2:
            flags.append("LONG_LINE")
        if dur < 0.45 and len(strip_markdown_bold(new_l["text"])) > 2:
            flags.append("SHORT_LINE")
        if i + 1 < len(new_lyrics):
            gap = round1(float(new_lyrics[i + 1]["startTime"]) - new_e)
            if gap > 1.5:
                flags.append(f"GAP_{gap:.1f}s")

        line_reports.append(
            {
                "id": new_l["id"],
                "text": strip_markdown_bold(new_l["text"]),
                "oldStart": old_s,
                "newStart": new_s,
                "newEnd": new_e,
                "duration": dur,
                "delta": delta,
                "confidence": conf,
                "flags": flags,
            }
        )

        if flags:
            w_start = max(0.0, round1(new_s - 3.0))
            w_end = min(target_dur, round1(new_e + 3.0))
            if flagged_windows and w_start <= flagged_windows[-1]["endSec"] + 2.0:
                flagged_windows[-1]["endSec"] = max(flagged_windows[-1]["endSec"], w_end)
                flagged_windows[-1]["lyricIds"].append(new_l["id"])
                for fl in flags:
                    if fl not in flagged_windows[-1]["reasons"]:
                        flagged_windows[-1]["reasons"].append(fl)
            else:
                flagged_windows.append(
                    {
                        "startSec": w_start,
                        "endSec": w_end,
                        "lyricIds": [new_l["id"]],
                        "reasons": list(flags),
                    }
                )

    report = {
        "audioDurationSec": round(audio_dur, 2),
        "scriptDurationSec": script["durationSec"],
        "beat": beat_info,
        "summary": {
            "lyricCount": len(line_reports),
            "avgConfidence": round(sum(confs) / len(confs), 3) if confs else 0.0,
            "meanAbsShiftSec": round(sum(shifts) / len(shifts), 2) if shifts else 0.0,
            "maxAbsShiftSec": round(max(shifts), 2) if shifts else 0.0,
            "flaggedCount": sum(1 for r in line_reports if r["flags"]),
        },
        "scenes": scene_reports,
        "flaggedWindows": flagged_windows,
        "lyrics": line_reports,
    }
    return script, report


def print_human_report(ref: str, report: dict[str, Any], written: bool) -> None:
    beat = report["beat"]
    s = report["summary"]
    mode = "APPLIED to SQLite" if written else "DRY-RUN (not saved)"
    print(f"\n=== ChatBeat Auto-Align [{ref}] ({mode}) ===")
    print(
        f"Audio: {report['audioDurationSec']}s -> Script durationSec: {report['scriptDurationSec']}s"
    )
    print(
        f"Beat:  {beat['bpm']} BPM | phase={beat['phase']}s | beat={beat['beatSec']}s | bar={beat['barSec']}s"
    )
    print(
        f"Stats: {s['lyricCount']} lines | avg conf={s['avgConfidence']:.2f} | "
        f"mean |Δ|={s['meanAbsShiftSec']}s | max |Δ|={s['maxAbsShiftSec']}s | "
        f"flagged={s['flaggedCount']}"
    )

    if report["scenes"]:
        print("\nScenes:")
        for sc in report["scenes"]:
            sign = "+" if sc["delta"] >= 0 else ""
            print(
                f"  {sc['id']:<10} {sc['oldStart']:>5.1f}s -> {sc['newStart']:>5.1f}s ({sign}{sc['delta']:.1f}s)"
            )

    if report.get("effects"):
        print("\nEffects:")
        for fx in report["effects"]:
            sign = "+" if fx["delta"] >= 0 else ""
            print(
                f"  {fx['id']:<18} ({fx['type']:<10}) {fx['oldStart']:>5.1f}s -> {fx['newStart']:>5.1f}s ({sign}{fx['delta']:.1f}s)"
            )

    print("\nLyrics:")
    print(f"  {'ID':<5} {'Old -> New':<16} {'Delta':<8} {'End':<6} {'Conf':<5} {'Flags':<14} Text")
    for lr in report["lyrics"]:
        delta_str = f"{lr['delta']:+.1f}s"
        fl = ",".join(lr["flags"]) if lr["flags"] else "-"
        print(
            f"  {lr['id']:<5} {lr['oldStart']:>5.1f} -> {lr['newStart']:<5.1f}s "
            f"{delta_str:<8} {lr['newEnd']:>5.1f}s {lr['confidence']:<5.2f} "
            f"{fl:<14} {lr['text']}"
        )

    if report["flaggedWindows"]:
        print("\nRecommended Agent QA Audio Slices (flagged lines):")
        for w in report["flaggedWindows"]:
            print(
                f"  - {w['startSec']:.1f}s–{w['endSec']:.1f}s "
                f"(ms: {int(w['startSec']*1000)}–{int(w['endSec']*1000)}) "
                f"lines={','.join(w['lyricIds'])} reasons={','.join(w['reasons'])}"
            )
    else:
        print("\nAll lines aligned cleanly with high confidence — no anomalies flagged!")


def extract_alignable_messages(
    script: dict[str, Any],
) -> list[tuple[int, int, str]]:
    """Return (scene_idx, msg_idx, plain_text) for messages that can be forced-aligned directly."""
    items: list[tuple[int, int, str]] = []
    for s_idx, sc in enumerate(script.get("scenes") or []):
        for m_idx, msg in enumerate(sc.get("messages") or []):
            mtype = msg.get("type")
            text = ""
            if mtype == "text":
                text = (msg.get("text") or "").strip()
            elif mtype == "voice" and msg.get("transcript"):
                text = str(msg.get("transcript")).strip()
            elif mtype == "image" and msg.get("caption"):
                text = str(msg.get("caption")).strip()
            # Skip pure punctuation-only placeholders like "..." or "???" that Whisper cannot phonetically match
            clean_phonetic = re.sub(r"[\s，。！？、,.!?:：；;\"'“”‘’\-~～…·]+", "", text)
            if clean_phonetic:
                items.append((s_idx, m_idx, strip_markdown_bold(text)))
    return items


def align_messages_directly(
    original_script: dict[str, Any],
    msg_refs: list[tuple[int, int, str]],
    aligned_raw: list[dict[str, Any]],
    audio_dur: float,
    beat_info: dict[str, float],
    cascade: bool = True,
    snap_scenes: bool = True,
    global_offset: float = 0.0,
) -> tuple[dict[str, Any], dict[str, Any]]:
    """Bubble-as-Lyric forced alignment: directly writes exact time & endTime onto ChatMessages."""
    script = copy.deepcopy(original_script)
    scenes = script.get("scenes") or []
    old_scenes = original_script.get("scenes") or []
    old_dur = float(original_script.get("durationSec") or audio_dur)

    last_vocal_end = aligned_raw[-1]["end"] + global_offset if aligned_raw else audio_dur
    natural_tail = audio_dur - last_vocal_end
    if natural_tail < 1.0:
        target_dur = float(math.ceil(max(audio_dur, last_vocal_end + 1.6)))
    else:
        target_dur = float(math.ceil(audio_dur))
    script["durationSec"] = int(target_dur) if target_dur.is_integer() else round1(target_dur)

    line_reports: list[dict[str, Any]] = []
    flagged_windows: list[dict[str, Any]] = []
    shifts: list[float] = []
    confs: list[float] = []
    prev_start = -1.0

    for idx, ((s_idx, m_idx, text), al) in enumerate(zip(msg_refs, aligned_raw)):
        msg = scenes[s_idx]["messages"][m_idx]
        old_s = float(old_scenes[s_idx]["messages"][m_idx]["time"])
        st = clamp(round1(al["start"] + global_offset), 0.0, target_dur - 0.4)
        if prev_start >= 0 and st < prev_start + 0.15:
            st = round1(min(target_dur - 0.4, prev_start + 0.15))
        et = clamp(round1(al["end"] + global_offset), st + 0.35, target_dur - 0.2)
        msg["time"] = st
        msg["endTime"] = et
        prev_start = st

        dur = round1(et - st)
        delta = round1(st - old_s)
        conf = float(al["confidence"])
        shifts.append(abs(delta))
        confs.append(conf)
        flags: list[str] = []
        if conf < 0.45:
            flags.append("LOW_CONF")
        if dur > 4.5:
            flags.append("LONG_LINE")
        if dur < 0.4 and len(text) > 2:
            flags.append("SHORT_LINE")

        line_reports.append(
            {
                "id": msg["id"],
                "text": text,
                "oldStart": old_s,
                "newStart": st,
                "newEnd": et,
                "duration": dur,
                "delta": delta,
                "confidence": conf,
                "flags": flags,
            }
        )
        if flags:
            w_start = max(0.0, round1(st - 3.0))
            w_end = min(target_dur, round1(et + 3.0))
            if flagged_windows and w_start <= flagged_windows[-1]["endSec"] + 2.0:
                flagged_windows[-1]["endSec"] = max(flagged_windows[-1]["endSec"], w_end)
                flagged_windows[-1]["lyricIds"].append(msg["id"])
                for fl in flags:
                    if fl not in flagged_windows[-1]["reasons"]:
                        flagged_windows[-1]["reasons"].append(fl)
            else:
                flagged_windows.append(
                    {
                        "startSec": w_start,
                        "endSec": w_end,
                        "lyricIds": [msg["id"]],
                        "reasons": list(flags),
                    }
                )

    # Smooth non-overlap on endTime and align scene startTimes to their first message
    aligned_set = {(s_i, m_i) for s_i, m_i, _ in msg_refs}
    scene_reports: list[dict[str, Any]] = []
    for s_idx, sc in enumerate(scenes):
        msgs = sc.get("messages") or []
        prev_scene_floor = 0.0
        if s_idx > 0:
            prev_msgs = scenes[s_idx - 1].get("messages") or []
            if prev_msgs:
                prev_scene_floor = float(prev_msgs[-1]["time"]) + 0.1
            else:
                prev_scene_floor = float(scenes[s_idx - 1].get("startTime", 0.0)) + 0.4

        # Interpolate skipped unaligned messages (time-divider, recall, pure punctuation)
        msg_by_id: dict[str, dict[str, Any]] = {
            m["id"]: m for m in msgs if isinstance(m, dict) and m.get("id")
        }
        for m_idx, msg in enumerate(msgs):
            if (s_idx, m_idx) in aligned_set:
                continue
            mtype = msg.get("type")
            has_end = mtype not in ("time-divider", "recall") or (
                msg.get("endTime") is not None
            )
            prev_end = None
            for back in range(m_idx - 1, -1, -1):
                if (s_idx, back) in aligned_set:
                    prev_end = float(msgs[back].get("endTime", msgs[back]["time"] + 0.5))
                    break
            next_start = None
            for fwd in range(m_idx + 1, len(msgs)):
                if (s_idx, fwd) in aligned_set:
                    next_start = float(msgs[fwd]["time"])
                    break

            if prev_end is not None and next_start is not None:
                if next_start > prev_end:
                    msg["time"] = round1(prev_end)
                    if has_end:
                        msg["endTime"] = round1(max(prev_end + 0.35, next_start))
                else:
                    msg["time"] = round1(next_start)
                    if has_end:
                        msg["endTime"] = round1(max(next_start + 0.35, prev_end))
            elif prev_end is not None:
                msg["time"] = round1(min(target_dur - 0.5, prev_end + 0.1))
                if has_end:
                    msg["endTime"] = round1(min(target_dur - 0.2, msg["time"] + 0.8))
            elif next_start is not None:
                # Scene-leading unaligned message (e.g. time-divider before first vocal bubble)
                lead_t = clamp(next_start - 0.3, prev_scene_floor, next_start)
                msg["time"] = round1(lead_t)
                if has_end:
                    msg["endTime"] = round1(max(msg["time"] + 0.3, next_start))

            if mtype == "recall" and msg.get("targetMessageId"):
                target_msg = msg_by_id.get(msg["targetMessageId"])
                if target_msg is not None:
                    msg["time"] = round1(
                        min(target_dur - 0.3, max(float(msg["time"]), float(target_msg["time"]) + 0.4))
                    )

        # Clamp overlapping endTimes
        for m_idx in range(len(msgs) - 1):
            cur = msgs[m_idx]
            nxt = msgs[m_idx + 1]
            if cur.get("endTime") is not None and float(cur["endTime"]) > float(nxt["time"]):
                cur["endTime"] = round1(max(float(cur["time"]) + 0.25, float(nxt["time"])))

        old_s_start = float(old_scenes[s_idx].get("startTime", 0.0))
        if s_idx == 0:
            sc["startTime"] = 0.0
        elif msgs:
            mapped = float(msgs[0]["time"])
            if snap_scenes:
                snapped = snap_to_beat(mapped, beat_info, max_delta=0.28)
                # Snap on or slightly before the first message so leading dividers remain visible
                if snapped <= mapped:
                    mapped = snapped
            prev_sc_t = float(scenes[s_idx - 1]["startTime"])
            sc["startTime"] = round1(clamp(mapped, prev_sc_t + 0.4, target_dur - 0.8))
        scene_reports.append(
            {
                "id": sc["id"],
                "oldStart": old_s_start,
                "newStart": sc["startTime"],
                "delta": round1(sc["startTime"] - old_s_start),
            }
        )

    # Cascade-remap typingSpans & camera effects using aligned message anchors
    effect_reports: list[dict[str, Any]] = []
    if cascade and msg_refs:
        old_anchors = [
            {
                "startTime": float(old_scenes[s_i]["messages"][m_i]["time"]),
                "endTime": float(
                    old_scenes[s_i]["messages"][m_i].get("endTime")
                    if old_scenes[s_i]["messages"][m_i].get("endTime") is not None
                    else float(old_scenes[s_i]["messages"][m_i]["time"]) + 0.5
                ),
            }
            for s_i, m_i, _ in msg_refs
        ]
        new_anchors = [
            {
                "startTime": float(scenes[s_i]["messages"][m_i]["time"]),
                "endTime": float(
                    scenes[s_i]["messages"][m_i].get("endTime")
                    if scenes[s_i]["messages"][m_i].get("endTime") is not None
                    else float(scenes[s_i]["messages"][m_i]["time"]) + 0.5
                ),
            }
            for s_i, m_i, _ in msg_refs
        ]
        control_pts = build_control_points(old_anchors, new_anchors, old_dur, target_dur)

        for s_idx, (sc, old_sc) in enumerate(zip(scenes, old_scenes)):
            sc_start = float(sc["startTime"])
            next_sc_start = (
                float(scenes[s_idx + 1]["startTime"])
                if s_idx + 1 < len(scenes)
                else target_dur
            )
            span_upper = max(sc_start + 0.2, next_sc_start - 0.15)
            for span, old_span in zip(
                sc.get("typingSpans") or [], old_sc.get("typingSpans") or []
            ):
                st = map_with_nearest_lyric_snap(
                    float(old_span["startTime"]), old_anchors, new_anchors, control_pts
                )
                et = map_with_nearest_lyric_snap(
                    float(old_span["endTime"]), old_anchors, new_anchors, control_pts
                )
                st = clamp(st, sc_start, span_upper - 0.2)
                et = clamp(et, st + 0.2, span_upper)
                span["startTime"] = round1(st)
                span["endTime"] = round1(et)

        for fx, old_fx in zip(
            script.get("effects") or [], original_script.get("effects") or []
        ):
            old_ft = float(old_fx["startTime"])
            mapped_ft = map_with_nearest_lyric_snap(
                old_ft, old_anchors, new_anchors, control_pts
            )
            new_ft = round1(clamp(mapped_ft, 0.0, max(0.0, target_dur - 0.8)))
            fx["startTime"] = new_ft
            effect_reports.append(
                {
                    "id": fx.get("id", ""),
                    "type": fx.get("type", ""),
                    "oldStart": old_ft,
                    "newStart": new_ft,
                    "delta": round1(new_ft - old_ft),
                }
            )

    report = {
        "mode": "messages",
        "audioDurationSec": round(audio_dur, 2),
        "scriptDurationSec": script["durationSec"],
        "beat": beat_info,
        "summary": {
            "lyricCount": len(line_reports),
            "avgConfidence": round(sum(confs) / len(confs), 3) if confs else 0.0,
            "meanAbsShiftSec": round(sum(shifts) / len(shifts), 2) if shifts else 0.0,
            "maxAbsShiftSec": round(max(shifts), 2) if shifts else 0.0,
            "flaggedCount": sum(1 for r in line_reports if r["flags"]),
        },
        "scenes": scene_reports,
        "effects": effect_reports,
        "flaggedWindows": flagged_windows,
        "lyrics": line_reports,
    }
    return script, report


def bootstrap_lyrics_from_music_prompt(
    script: dict[str, Any], audio_dur: float
) -> list[dict[str, Any]]:
    """If script.lyrics is empty, populate LyricLine[] from musicPrompt.lyrics."""
    raw_lyrics = ((script.get("musicPrompt") or {}).get("lyrics") or "").strip()
    if not raw_lyrics:
        return []

    intensity = "normal"
    entries: list[tuple[str, str]] = []
    for raw_line in raw_lyrics.splitlines():
        line = raw_line.strip()
        if not line:
            continue
        if re.match(r"^\[.+\]$", line):
            tag = line.lower()
            if "final chorus" in tag or "drop" in tag or ("chorus" in tag and "pre" not in tag):
                intensity = "drop"
            elif "pre-chorus" in tag or "pre chorus" in tag or "hook" in tag:
                intensity = "chorus"
            else:
                intensity = "normal"
            continue
        entries.append((line, intensity))

    if not entries:
        return []

    step = max(0.5, audio_dur / len(entries))
    bootstrapped: list[dict[str, Any]] = []
    for idx, (text, inten) in enumerate(entries, start=1):
        st = round1((idx - 1) * step)
        et = round1(min(audio_dur, idx * step))
        bootstrapped.append(
            {
                "id": f"l{idx}",
                "startTime": st,
                "endTime": max(round1(st + 0.3), et),
                "text": text,
                "intensity": inten,
            }
        )
    return bootstrapped


def main() -> int:
    parser = argparse.ArgumentParser(
        description="Automatically align ChatBeat episode lyrics & tracks to real audio."
    )
    parser.add_argument("ref", help="Episode reference (<project>/<slug> or unique <slug>)")
    parser.add_argument(
        "--model",
        default="small",
        help="Local Whisper model size for forced alignment (tiny|base|small|medium|turbo, default: small)",
    )
    parser.add_argument("--language", default="zh", help="Lyrics language code (default: zh)")
    parser.add_argument(
        "--device",
        default="cpu",
        help="Torch device for alignment (cpu|mps, default: cpu for deterministic DTW)",
    )
    parser.add_argument(
        "--dry-run",
        action="store_true",
        help="Run alignment and print report without writing back to SQLite",
    )
    parser.add_argument(
        "--script-file",
        help="Optional path to a local script JSON to align instead of reading from SQLite (implies --dry-run unless --apply-to-db)",
    )
    parser.add_argument(
        "--apply-to-db",
        action="store_true",
        help="Force writing aligned script to SQLite even when --script-file is provided",
    )
    parser.add_argument(
        "--out-file",
        help="Optional path to write the aligned script JSON",
    )
    parser.add_argument(
        "--no-cascade",
        action="store_true",
        help="Only align lyrics[], do not cascade-update scenes/messages/effects",
    )
    parser.add_argument(
        "--no-bandpass",
        action="store_true",
        help="Disable vocal bandpass preprocessing before forced alignment",
    )
    parser.add_argument(
        "--no-snap-scenes",
        action="store_true",
        help="Disable snapping scene transitions to the detected BPM beat grid",
    )
    parser.add_argument(
        "--offset",
        type=float,
        default=-0.15,
        help="Global timing offset in seconds (default: -0.15 to compensate Whisper vowel-center lag + pop-in animation)",
    )
    parser.add_argument(
        "--align-messages",
        action="store_true",
        help="Directly align ChatMessage text bubbles (populates time & endTime for Strip Stage Bubble-as-Lyric mode)",
    )
    parser.add_argument(
        "--json",
        action="store_true",
        help="Output machine-readable JSON report to stdout",
    )
    args = parser.parse_args()

    repo_root = find_repo_root()
    storage_dir = find_storage_dir(repo_root)

    if args.script_file:
        script = json.loads(Path(args.script_file).read_text(encoding="utf-8"))
    else:
        script = load_episode_script(repo_root, args.ref)

    audio_rel = script.get("audio")
    if not audio_rel:
        print(f"Error: episode '{args.ref}' has no audio attached.", file=sys.stderr)
        return 1

    audio_path = Path(audio_rel)
    if not audio_path.is_absolute():
        audio_path = storage_dir / audio_rel
    if not audio_path.exists():
        print(f"Error: audio file not found: {audio_path}", file=sys.stderr)
        return 1

    audio_dur = probe_audio_duration(audio_path)
    hint_bpm = (script.get("musicPrompt") or {}).get("bpm")

    use_message_mode = args.align_messages or (
        script.get("stageMode") == "strip" and not (script.get("lyrics") or [])
    )

    if use_message_mode:
        msg_refs = extract_alignable_messages(script)
        if not msg_refs:
            print(
                f"Error: episode '{args.ref}' has no alignable chat messages.",
                file=sys.stderr,
            )
            return 1
        plain_lines = [text for _, _, text in msg_refs]
        if not args.json:
            print(
                f"Aligning {args.ref} in Bubble-as-Lyric mode ({len(plain_lines)} messages, {audio_dur:.2f}s audio) "
                f"using local Whisper '{args.model}'...",
                file=sys.stderr,
            )
        beat_info = detect_bpm_and_phase(audio_path, hint_bpm=hint_bpm)
        aligned_raw = run_forced_alignment(
            audio_path=audio_path,
            plain_lines=plain_lines,
            model_name=args.model,
            language=args.language,
            device=args.device,
            use_bandpass=not args.no_bandpass,
        )
        updated_script, report = align_messages_directly(
            original_script=script,
            msg_refs=msg_refs,
            aligned_raw=aligned_raw,
            audio_dur=audio_dur,
            beat_info=beat_info,
            cascade=not args.no_cascade,
            snap_scenes=not args.no_snap_scenes,
            global_offset=args.offset,
        )
    else:
        lyrics = script.get("lyrics") or []
        if not lyrics:
            lyrics = bootstrap_lyrics_from_music_prompt(script, audio_dur)
            if lyrics:
                script["lyrics"] = lyrics
                if not args.json:
                    print(
                        f"Bootstrapped {len(lyrics)} lyric lines from musicPrompt.lyrics.",
                        file=sys.stderr,
                    )
            else:
                print(
                    f"Error: episode '{args.ref}' has neither lyrics[] nor musicPrompt.lyrics to align.",
                    file=sys.stderr,
                )
                return 1

        plain_lines = [strip_markdown_bold(l["text"]) for l in lyrics]

        if not args.json:
            print(
                f"Aligning {args.ref} ({len(plain_lines)} lyric lines, {audio_dur:.2f}s audio) "
                f"using local Whisper '{args.model}'...",
                file=sys.stderr,
            )

        beat_info = detect_bpm_and_phase(audio_path, hint_bpm=hint_bpm)
        aligned_raw = run_forced_alignment(
            audio_path=audio_path,
            plain_lines=plain_lines,
            model_name=args.model,
            language=args.language,
            device=args.device,
            use_bandpass=not args.no_bandpass,
        )

        updated_script, report = align_script_data(
            original_script=script,
            aligned_raw=aligned_raw,
            audio_dur=audio_dur,
            beat_info=beat_info,
            cascade=not args.no_cascade,
            snap_scenes=not args.no_snap_scenes,
            global_offset=args.offset,
        )

    if args.out_file:
        Path(args.out_file).write_text(
            json.dumps(updated_script, ensure_ascii=False, indent=2) + "\n",
            encoding="utf-8",
        )

    should_write = (not args.dry_run) and (not args.script_file or args.apply_to_db)
    if should_write:
        save_episode_script(repo_root, args.ref, updated_script)

    report["written"] = should_write
    if args.json:
        print(json.dumps(report, ensure_ascii=False, indent=2))
    else:
        print_human_report(args.ref, report, written=should_write)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
