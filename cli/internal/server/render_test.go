package server

import (
	"net/http"
	"os"
	"path/filepath"
	"testing"

	"chatbeat/cli/internal/model"
)

func TestRenderOptionsNormalize(t *testing.T) {
	opts, err := (RenderOptions{}).Normalize()
	if err != nil {
		t.Fatalf("expected default options valid, got %v", err)
	}
	if opts.Encoder != "auto" {
		t.Fatalf("expected default encoder auto, got %q", opts.Encoder)
	}

	opts, err = (RenderOptions{Encoder: "VideoToolbox", Concurrency: 8, FPS: 30, NoCache: true}).Normalize()
	if err != nil {
		t.Fatalf("unexpected error: %v", err)
	}
	if opts.Encoder != "videotoolbox" || opts.Concurrency != 8 || !opts.NoCache {
		t.Fatalf("unexpected normalized opts: %+v", opts)
	}

	if _, err := (RenderOptions{Encoder: "nvenc"}).Normalize(); err == nil {
		t.Fatalf("expected invalid encoder error")
	}
	if _, err := (RenderOptions{Concurrency: -1}).Normalize(); err == nil {
		t.Fatalf("expected invalid concurrency error")
	}
}

func TestLocalAssetServerIsolation(t *testing.T) {
	storageDir := t.TempDir()
	if err := os.MkdirAll(filepath.Join(storageDir, "avatars"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.MkdirAll(filepath.Join(storageDir, "renders"), 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(storageDir, "avatars", "a.png"), []byte("png"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(storageDir, "renders", "out.mp4"), []byte("mp4"), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(storageDir, "chatbeat.db"), []byte("sqlite"), 0o644); err != nil {
		t.Fatal(err)
	}

	baseURL, closeFn, err := startLocalAssetServer(storageDir)
	if err != nil {
		t.Fatalf("startLocalAssetServer: %v", err)
	}
	t.Cleanup(closeFn)

	resp, err := http.Get(baseURL + "/avatars/a.png")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("expected 200 for avatar, got err=%v status=%v", err, resp)
	}
	resp.Body.Close()

	for _, blocked := range []string{"/chatbeat.db", "/renders/out.mp4", "/../etc/passwd"} {
		resp, err := http.Get(baseURL + blocked)
		if err != nil {
			t.Fatalf("request %s failed: %v", blocked, err)
		}
		resp.Body.Close()
		if resp.StatusCode != http.StatusNotFound {
			t.Fatalf("expected 404 for %s, got %d", blocked, resp.StatusCode)
		}
	}
}

func TestCollectAudioSFXEvents(t *testing.T) {
	soundOn := true
	isSelfTrue := true
	beatDur := 1.0
	script := &model.EpisodeScript{
		DurationSec: 10,
		SoundEffects: &soundOn,
		Participants: map[string]model.Participant{
			"me":    {ID: "me", Name: "我", IsSelf: &isSelfTrue},
			"boss":  {ID: "boss", Name: "老板", CharacterID: "char-boss"},
			"self2": {ID: "self2", Name: "小号", CharacterID: "char-self"},
		},
		Lyrics: []model.LyricLine{
			{ID: "l1", StartTime: 2.0, EndTime: 4.0, Text: "chorus line", Intensity: "chorus"},
		},
		Effects: []model.CameraEffect{
			{ID: "e1", Type: "beat-pulse", StartTime: 5.0, DurationSec: &beatDur},
		},
		Scenes: []model.ChatScene{
			{
				ID: "s1",
				Messages: []model.ChatMessage{
					{ID: "m0", Type: "time-divider", Time: 0.5, Text: "10:00"},
					{ID: "m1", Type: "text", SenderID: "boss", Time: 1.0, Text: "hi"},
					{ID: "m2", Type: "text", SenderID: "me", Time: 2.5, Text: "during chorus"},
					{ID: "m3", Type: "red-packet", SenderID: "self2", Time: 5.2, Title: "发红包"},
					{ID: "m4", Type: "text", SenderID: "boss", Time: 12.0, Text: "after end"},
				},
			},
		},
	}
	chars := []model.Character{
		{ID: "char-boss", Nickname: "老板", IsSelf: false},
		{ID: "char-self", Nickname: "我", IsSelf: true},
	}

	events := CollectAudioSFXEvents(script, chars)
	if len(events) != 3 {
		t.Fatalf("expected 3 SFX events, got %d: %+v", len(events), events)
	}
	if events[0].IsSelf || events[0].Ducked {
		t.Fatalf("event 0 should be other & unducked, got %+v", events[0])
	}
	if !events[1].IsSelf || !events[1].Ducked {
		t.Fatalf("event 1 should be self & ducked (chorus), got %+v", events[1])
	}
	if !events[2].IsSelf || !events[2].Ducked {
		t.Fatalf("event 2 should be self (via characterId) & ducked (beat-pulse), got %+v", events[2])
	}
}
