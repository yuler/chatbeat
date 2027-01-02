package server

import (
	"bytes"
	"context"
	"fmt"
	"math"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"sync"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
)

var (
	ffmpegDetectOnce sync.Once
	ffmpegBinPath    string
	ffmpegHasAACAT   bool
)

// DetectFFmpeg locates ffmpeg on PATH and checks whether Apple's aac_at encoder is available.
func DetectFFmpeg() (path string, hasAACAT bool) {
	ffmpegDetectOnce.Do(func() {
		bin, err := exec.LookPath("ffmpeg")
		if err != nil {
			return
		}
		ffmpegBinPath = bin
		out, err := exec.Command(bin, "-hide_banner", "-encoders").CombinedOutput()
		if err == nil && strings.Contains(string(out), "aac_at") {
			ffmpegHasAACAT = true
		}
	})
	return ffmpegBinPath, ffmpegHasAACAT
}

// AudioSFXEvent mirrors the exact SFX timing & ducking logic in ChatBeatComposition.tsx.
type AudioSFXEvent struct {
	TimeSec float64
	IsSelf  bool
	Ducked  bool
}

// CollectAudioSFXEvents computes the WeChat message SFX schedule from an episode script.
func CollectAudioSFXEvents(script *model.EpisodeScript, characters []model.Character) []AudioSFXEvent {
	if script == nil || script.SoundEffects == nil || !*script.SoundEffects {
		return nil
	}

	charSelf := make(map[string]bool, len(characters))
	for _, ch := range characters {
		charSelf[ch.ID] = ch.IsSelf
	}

	isSelfSender := func(senderID string) bool {
		p, ok := script.Participants[senderID]
		if !ok {
			return false
		}
		if p.IsSelf != nil {
			return *p.IsSelf
		}
		if p.CharacterID != "" {
			return charSelf[p.CharacterID]
		}
		return false
	}

	events := make([]AudioSFXEvent, 0, 32)
	for _, scene := range script.Scenes {
		for _, msg := range scene.Messages {
			switch msg.Type {
			case "text", "image", "red-packet", "transfer", "voice":
			default:
				continue
			}
			if script.DurationSec > 0 && msg.Time >= script.DurationSec {
				continue
			}
			t := math.Max(0, msg.Time)
			ducked := isDuckedAtTime(script, t)
			events = append(events, AudioSFXEvent{
				TimeSec: t,
				IsSelf:  isSelfSender(msg.SenderID),
				Ducked:  ducked,
			})
		}
	}
	return events
}

func defaultEffectDuration(kind string) float64 {
	switch kind {
	case "zoom-punch":
		return 1.1
	case "twist":
		return 1.0
	case "shake", "glitch":
		return 0.5
	case "flash":
		return 0.4
	default:
		return 0.8
	}
}

func isDuckedAtTime(script *model.EpisodeScript, timeSec float64) bool {
	for _, l := range script.Lyrics {
		if timeSec >= l.StartTime && timeSec < l.EndTime {
			if l.Intensity == "chorus" || l.Intensity == "drop" {
				return true
			}
		}
	}
	for _, ef := range script.Effects {
		dur := defaultEffectDuration(ef.Type)
		if ef.DurationSec != nil && *ef.DurationSec > 0 {
			dur = *ef.DurationSec
		}
		if timeSec >= ef.StartTime && timeSec < ef.StartTime+dur {
			if ef.Type == "beat-pulse" {
				return true
			}
		}
	}
	return false
}

// CanExternalMuxAudio reports whether local FFmpeg can handle audio muxing for this episode.
func CanExternalMuxAudio(st *store.Store, script *model.EpisodeScript) bool {
	bin, _ := DetectFFmpeg()
	if bin == "" || script == nil {
		return false
	}
	// If BGM is a remote HTTP(S) URL, fall back to Remotion's built-in audio downloader/mixer.
	if strings.HasPrefix(script.Audio, "http://") || strings.HasPrefix(script.Audio, "https://") {
		return false
	}
	if script.Audio != "" {
		bgmPath := filepath.Join(st.StorageDir, filepath.FromSlash(script.Audio))
		if _, err := os.Stat(bgmPath); err != nil {
			return false
		}
	}
	return true
}

func isDirectCopyAACFile(path string) bool {
	ext := strings.ToLower(filepath.Ext(path))
	return ext == ".m4a" || ext == ".aac"
}

// MuxAudioToMP4 combines a muted H.264 video file with the episode's BGM and optional SFX tracks
// using local FFmpeg, writing atomically to outPath.
func MuxAudioToMP4(
	ctx context.Context,
	st *store.Store,
	script *model.EpisodeScript,
	characters []model.Character,
	videoPath string,
	outPath string,
) error {
	ffmpegBin, hasAACAT := DetectFFmpeg()
	if ffmpegBin == "" {
		return fmt.Errorf("ffmpeg not found on PATH")
	}

	bgmPath := ""
	if script.Audio != "" {
		candidate := filepath.Join(st.StorageDir, filepath.FromSlash(script.Audio))
		if _, err := os.Stat(candidate); err == nil {
			bgmPath = candidate
		}
	}

	sfxEvents := CollectAudioSFXEvents(script, characters)
	sendWav := filepath.Join(st.StorageDir, "sfx", "send.wav")
	recvWav := filepath.Join(st.StorageDir, "sfx", "receive.wav")
	hasSendWav := false
	hasRecvWav := false
	if _, err := os.Stat(sendWav); err == nil {
		hasSendWav = true
	}
	if _, err := os.Stat(recvWav); err == nil {
		hasRecvWav = true
	}

	filteredSFX := make([]AudioSFXEvent, 0, len(sfxEvents))
	for _, ev := range sfxEvents {
		if ev.IsSelf && !hasSendWav {
			continue
		}
		if !ev.IsSelf && !hasRecvWav {
			continue
		}
		filteredSFX = append(filteredSFX, ev)
	}

	// Case 0: No BGM and no SFX -> videoPath is already the final MP4.
	if bgmPath == "" && len(filteredSFX) == 0 {
		if videoPath == outPath {
			return nil
		}
		return os.Rename(videoPath, outPath)
	}

	durationSec := script.DurationSec
	if durationSec <= 0 {
		durationSec = 12
	}
	durStr := fmt.Sprintf("%.3f", durationSec)

	tmpOut := outPath + ".mux-tmp.mp4"
	_ = os.Remove(tmpOut)
	defer os.Remove(tmpOut)

	aacEncoder := "aac"
	if hasAACAT {
		aacEncoder = "aac_at"
	}

	// Case 1: BGM only, no SFX -> ultra-fast stream copy (M4A/AAC) or single-track AAC encode.
	if len(filteredSFX) == 0 {
		args := []string{
			"-y",
			"-hide_banner",
			"-loglevel", "error",
			"-i", videoPath,
			"-i", bgmPath,
			"-map", "0:v:0",
			"-map", "1:a:0",
			"-c:v", "copy",
		}
		if isDirectCopyAACFile(bgmPath) {
			args = append(args, "-c:a", "copy")
		} else {
			args = append(args, "-c:a", aacEncoder, "-b:a", "192k", "-ar", "48000", "-ac", "2")
		}
		args = append(args, "-t", durStr, "-movflags", "+faststart", tmpOut)

		if err := runFFmpeg(ctx, ffmpegBin, args); err != nil {
			return err
		}
		return os.Rename(tmpOut, outPath)
	}

	// Case 2: SFX enabled (with or without BGM) -> build a compact filter_complex using asplit.
	var selfEvents, recvEvents []AudioSFXEvent
	for _, ev := range filteredSFX {
		if ev.IsSelf {
			selfEvents = append(selfEvents, ev)
		} else {
			recvEvents = append(recvEvents, ev)
		}
	}

	args := []string{
		"-y",
		"-hide_banner",
		"-loglevel", "error",
		"-i", videoPath,
	}
	nextInputIdx := 1
	bgmIdx := -1
	if bgmPath != "" {
		args = append(args, "-i", bgmPath)
		bgmIdx = nextInputIdx
		nextInputIdx++
	}
	sendIdx := -1
	if len(selfEvents) > 0 {
		args = append(args, "-i", sendWav)
		sendIdx = nextInputIdx
		nextInputIdx++
	}
	recvIdx := -1
	if len(recvEvents) > 0 {
		args = append(args, "-i", recvWav)
		recvIdx = nextInputIdx
		nextInputIdx++
	}

	var fc strings.Builder
	mixLabels := make([]string, 0, 1+len(selfEvents)+len(recvEvents))

	// Base audio bed (BGM trimmed/padded to durationSec, or silent stereo track)
	if bgmIdx >= 0 {
		fmt.Fprintf(&fc, "[%d:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:%s,apad=whole_dur=%s[base];\n",
			bgmIdx, durStr, durStr)
	} else {
		fmt.Fprintf(&fc, "anullsrc=r=48000:cl=stereo:d=%s[base];\n", durStr)
	}
	mixLabels = append(mixLabels, "[base]")

	appendSFXGroup := func(inputIdx int, prefix string, evs []AudioSFXEvent) {
		if inputIdx < 0 || len(evs) == 0 {
			return
		}
		if len(evs) == 1 {
			fmt.Fprintf(&fc, "[%d:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:0.45[%s0];\n",
				inputIdx, prefix)
		} else {
			fmt.Fprintf(&fc, "[%d:a]aresample=48000,aformat=sample_fmts=fltp:channel_layouts=stereo,atrim=0:0.45,asplit=%d",
				inputIdx, len(evs))
			for i := range evs {
				fmt.Fprintf(&fc, "[%s%d]", prefix, i)
			}
			fc.WriteString(";\n")
		}
		for i, ev := range evs {
			vol := "0.32"
			if ev.Ducked {
				vol = "0.10"
			}
			delayMs := int(math.Round(ev.TimeSec * 1000))
			if delayMs < 0 {
				delayMs = 0
			}
			outLabel := fmt.Sprintf("[%sm%d]", prefix, i)
			if delayMs > 0 {
				fmt.Fprintf(&fc, "[%s%d]volume=%s,adelay=%d:all=1%s;\n", prefix, i, vol, delayMs, outLabel)
			} else {
				fmt.Fprintf(&fc, "[%s%d]volume=%s%s;\n", prefix, i, vol, outLabel)
			}
			mixLabels = append(mixLabels, outLabel)
		}
	}

	appendSFXGroup(sendIdx, "s", selfEvents)
	appendSFXGroup(recvIdx, "r", recvEvents)

	for _, lbl := range mixLabels {
		fc.WriteString(lbl)
	}
	fmt.Fprintf(&fc, "amix=inputs=%d:duration=first:dropout_transition=0:normalize=0,alimiter=limit=0.98:attack=5:release=50[aout]\n",
		len(mixLabels))

	filterScriptFile, err := os.CreateTemp("", "chatbeat-ffmpeg-fc-*.txt")
	if err != nil {
		return fmt.Errorf("create ffmpeg filter script: %w", err)
	}
	filterScriptPath := filterScriptFile.Name()
	defer os.Remove(filterScriptPath)
	if _, err := filterScriptFile.WriteString(fc.String()); err != nil {
		_ = filterScriptFile.Close()
		return err
	}
	if err := filterScriptFile.Close(); err != nil {
		return err
	}

	args = append(args,
		"-filter_complex_script", filterScriptPath,
		"-map", "0:v:0",
		"-map", "[aout]",
		"-c:v", "copy",
		"-c:a", aacEncoder,
		"-b:a", "192k",
		"-ar", "48000",
		"-ac", "2",
		"-t", durStr,
		"-movflags", "+faststart",
		tmpOut,
	)

	if err := runFFmpeg(ctx, ffmpegBin, args); err != nil {
		return err
	}
	return os.Rename(tmpOut, outPath)
}

func runFFmpeg(ctx context.Context, ffmpegBin string, args []string) error {
	cmd := exec.CommandContext(ctx, ffmpegBin, args...)
	var stderr bytes.Buffer
	cmd.Stderr = &stderr
	if err := cmd.Run(); err != nil {
		msg := strings.TrimSpace(stderr.String())
		if msg != "" {
			return fmt.Errorf("ffmpeg audio mux failed: %s (%w)", msg, err)
		}
		return fmt.Errorf("ffmpeg audio mux failed: %w", err)
	}
	return nil
}
