package server

import (
	"bytes"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"testing"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
	"chatbeat/cli/internal/version"
)

func TestHTTPAPI_CRUDAndScriptFlow(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(root, filepath.Join(root, "storage"), "")
	if err != nil {
		t.Fatalf("Open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	srv := New(Options{
		Store: st,
		Version: version.Info{
			Version: "v0.1.0",
			Mode:    "build",
			Tag:     "v0.1.0",
			Branch:  "main",
			Commit:  "bada809",
			Dirty:   false,
		},
	})
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)

	// 1. Health check
	resp, err := http.Get(ts.URL + "/api/health")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("health check failed: %v, status=%v", err, resp)
	}
	var healthResp struct {
		OK          bool         `json:"ok"`
		Version     string       `json:"version"`
		VersionInfo version.Info `json:"versionInfo"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&healthResp); err != nil {
		t.Fatalf("decode health: %v", err)
	}
	resp.Body.Close()
	if !healthResp.OK || healthResp.Version != "v0.1.0" || healthResp.VersionInfo.Commit != "bada809" {
		t.Fatalf("unexpected health payload: %+v", healthResp)
	}

	// 2. Create project
	resp, err = http.Post(ts.URL+"/api/projects", "application/json", bytes.NewBufferString(`{"name":"Test Proj","slug":"proj-1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create project failed: %v", err)
	}
	resp.Body.Close()

	// 3. Create character + upload avatar
	resp, err = http.Post(ts.URL+"/api/characters", "application/json", bytes.NewBufferString(`{"id":"alice","nickname":"Alice","linkToProjectSlug":"proj-1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create character failed: %v", err)
	}
	resp.Body.Close()

	avatarDataURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString([]byte("fakepng"))
	resp, err = http.Post(ts.URL+"/api/characters/alice/avatar", "application/json", bytes.NewBufferString(`{"dataUrl":"`+avatarDataURL+`"}`))
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("upload avatar failed: %v, status=%d", err, resp.StatusCode)
	}
	resp.Body.Close()

	// 4. Create episode
	resp, err = http.Post(ts.URL+"/api/projects/proj-1/episodes", "application/json", bytes.NewBufferString(`{"title":"EP 1","slug":"ep-1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create episode failed: %v, status=%d", err, resp.StatusCode)
	}
	resp.Body.Close()

	// 5. GET script
	resp, err = http.Get(ts.URL + "/api/projects/proj-1/episodes/ep-1/script")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("get script failed: %v, status=%d", err, resp.StatusCode)
	}
	var script model.EpisodeScript
	if err := json.NewDecoder(resp.Body).Decode(&script); err != nil {
		t.Fatalf("decode script: %v", err)
	}
	resp.Body.Close()
	if script.Title != "EP 1" || script.Slug != "ep-1" {
		t.Fatalf("unexpected script: %+v", script)
	}

	// 6. Upload audio bytes + save script with audioVersions
	req, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/projects/proj-1/episodes/ep-1/audio?filename=beat.mp3&version=1", bytes.NewBufferString("mp3bytes"))
	req.Header.Set("Content-Type", "audio/mpeg")
	resp, err = http.DefaultClient.Do(req)
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("upload audio failed: %v, status=%d", err, resp.StatusCode)
	}
	var uploadRes struct {
		Src string `json:"src"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&uploadRes)
	resp.Body.Close()

	script.Audio = uploadRes.Src
	script.ActiveAudioVersionID = "v1"
	script.AudioVersions = []model.AudioVersion{{
		ID:      "v1",
		Version: 1,
		Label:   "V1",
		Src:     uploadRes.Src,
	}}
	bodyBytes, _ := json.Marshal(script)
	resp, err = http.Post(ts.URL+"/api/projects/proj-1/episodes/ep-1/script", "application/json", bytes.NewReader(bodyBytes))
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("save script failed: %v, status=%d", err, resp.StatusCode)
	}
	resp.Body.Close()

	// 7. Re-read script to verify audio_versions round-trip
	resp, err = http.Get(ts.URL + "/api/projects/proj-1/episodes/ep-1/script")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("re-read script failed: %v", err)
	}
	var script2 model.EpisodeScript
	_ = json.NewDecoder(resp.Body).Decode(&script2)
	resp.Body.Close()
	if len(script2.AudioVersions) != 1 || script2.AudioVersions[0].Src != uploadRes.Src {
		t.Fatalf("expected audio version round-trip, got %+v", script2.AudioVersions)
	}

	// 8. Static storage asset serving (avatar)
	resp, err = http.Get(ts.URL + "/avatars/alice.png")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("static avatar serving failed: %v, status=%d", err, resp.StatusCode)
	}
	resp.Body.Close()

	// 9. Ensure chatbeat.db cannot be downloaded via static handler
	resp, err = http.Get(ts.URL + "/chatbeat.db")
	if err != nil || resp.StatusCode != http.StatusNotFound {
		t.Fatalf("expected 404 for /chatbeat.db, got status=%d", resp.StatusCode)
	}
	resp.Body.Close()
}

func TestHTTPAPI_AtomicAudioVersionsAndMusicPrompt(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(root, filepath.Join(root, "storage"), "")
	if err != nil {
		t.Fatalf("Open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	srv := New(Options{Store: st})
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)

	resp, err := http.Post(ts.URL+"/api/projects", "application/json", bytes.NewBufferString(`{"name":"P","slug":"p1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create project failed: %v", err)
	}
	resp.Body.Close()

	resp, err = http.Post(ts.URL+"/api/projects/p1/episodes", "application/json", bytes.NewBufferString(`{"title":"E1","slug":"e1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create episode failed: %v", err)
	}
	resp.Body.Close()

	// PATCH music-prompt atomically
	patchReq, _ := http.NewRequest(
		http.MethodPatch,
		ts.URL+"/api/projects/p1/episodes/e1/music-prompt",
		bytes.NewBufferString(`{"bpm":108,"style":"极简重拍","prompt":"Mandarin rap","lyrics":"[Verse 1]\n你好世界"}`),
	)
	patchReq.Header.Set("Content-Type", "application/json")
	resp, err = http.DefaultClient.Do(patchReq)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("patch music-prompt failed: %v, status=%d", err, resp.StatusCode)
	}
	resp.Body.Close()

	// 1st atomic audio upload (activate=auto -> should activate because episode has no audio yet)
	req1, _ := http.NewRequest(
		http.MethodPost,
		ts.URL+"/api/projects/p1/episodes/e1/audio-versions?filename=track1.mp3&style=Pop-Rap&bpm=120&note=from+gemini&durationSec=72.5&activate=auto",
		bytes.NewBufferString("fake-mp3-1"),
	)
	req1.Header.Set("Content-Type", "audio/mpeg")
	resp, err = http.DefaultClient.Do(req1)
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("upload audio-version 1 failed: %v, status=%d", err, resp.StatusCode)
	}
	var res1 struct {
		OK                   bool                 `json:"ok"`
		Activated            bool                 `json:"activated"`
		ActiveAudioVersionID string               `json:"activeAudioVersionId"`
		AudioVersion         model.AudioVersion   `json:"audioVersion"`
		AudioVersions        []model.AudioVersion `json:"audioVersions"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&res1); err != nil {
		t.Fatalf("decode res1: %v", err)
	}
	resp.Body.Close()
	if !res1.Activated || res1.AudioVersion.Version != 1 || res1.ActiveAudioVersionID != res1.AudioVersion.ID {
		t.Fatalf("expected v1 auto-activated, got %+v", res1)
	}

	// 2nd atomic audio upload (activate=auto -> should NOT override active v1)
	req2, _ := http.NewRequest(
		http.MethodPost,
		ts.URL+"/api/projects/p1/episodes/e1/audio-versions?filename=track2.mp3&activate=auto",
		bytes.NewBufferString("fake-mp3-2"),
	)
	req2.Header.Set("Content-Type", "audio/mpeg")
	resp, err = http.DefaultClient.Do(req2)
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("upload audio-version 2 failed: %v, status=%d", err, resp.StatusCode)
	}
	var res2 struct {
		Activated            bool                 `json:"activated"`
		ActiveAudioVersionID string               `json:"activeAudioVersionId"`
		AudioVersion         model.AudioVersion   `json:"audioVersion"`
		AudioVersions        []model.AudioVersion `json:"audioVersions"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&res2); err != nil {
		t.Fatalf("decode res2: %v", err)
	}
	resp.Body.Close()
	if res2.Activated {
		t.Fatalf("expected v2 NOT to override existing active audio, got %+v", res2)
	}
	if res2.AudioVersion.Version != 2 || len(res2.AudioVersions) != 2 || res2.ActiveAudioVersionID != res1.AudioVersion.ID {
		t.Fatalf("unexpected v2 state: %+v", res2)
	}

	// GET audio-versions
	resp, err = http.Get(ts.URL + "/api/projects/p1/episodes/e1/audio-versions")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("get audio-versions failed: %v, status=%d", err, resp.StatusCode)
	}
	var state struct {
		AudioVersions []model.AudioVersion `json:"audioVersions"`
	}
	_ = json.NewDecoder(resp.Body).Decode(&state)
	resp.Body.Close()
	if len(state.AudioVersions) != 2 {
		t.Fatalf("expected 2 audio versions, got %d", len(state.AudioVersions))
	}

	// Verify music_prompt and scenes were preserved intact
	resp, err = http.Get(ts.URL + "/api/projects/p1/episodes/e1/script")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("get script failed: %v", err)
	}
	var full model.EpisodeScript
	_ = json.NewDecoder(resp.Body).Decode(&full)
	resp.Body.Close()
	if full.MusicPrompt == nil || full.MusicPrompt.Prompt != "Mandarin rap" || len(full.Scenes) == 0 {
		t.Fatalf("expected musicPrompt and starter scenes preserved, got %+v", full)
	}
}
