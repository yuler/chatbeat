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
)

func TestHTTPAPI_CRUDAndScriptFlow(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(root, filepath.Join(root, "storage"), "")
	if err != nil {
		t.Fatalf("Open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	srv := New(Options{Store: st})
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)

	// 1. Health check
	resp, err := http.Get(ts.URL + "/api/health")
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("health check failed: %v, status=%v", err, resp)
	}
	resp.Body.Close()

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
	resp, err = http.Get(ts.URL + "/characters/avatars/alice.png")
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
