package server

import (
	"bufio"
	"bytes"
	"context"
	"encoding/base64"
	"encoding/json"
	"net/http"
	"net/http/httptest"
	"path/filepath"
	"strings"
	"testing"
	"time"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
)

func TestMemesPatchAndSearchParsers(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(root, filepath.Join(root, "storage"), "")
	if err != nil {
		t.Fatalf("Open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	srv := New(Options{Store: st})
	t.Cleanup(srv.Close)
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)

	// Upload custom meme
	pngBytes := []byte("\x89PNG\r\n\x1a\nfake")
	dataURL := "data:image/png;base64," + base64.StdEncoding.EncodeToString(pngBytes)
	resp, err := http.Post(ts.URL+"/api/memes", "application/json", bytes.NewBufferString(`{
		"name":"原名",
		"mood":"angry",
		"tags":["暴怒"],
		"dataUrl":"`+dataURL+`"
	}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("upload meme failed: err=%v status=%v", err, resp)
	}
	var createRes struct {
		OK   bool            `json:"ok"`
		Meme model.MemeAsset `json:"meme"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&createRes); err != nil {
		t.Fatalf("decode createRes: %v", err)
	}
	resp.Body.Close()

	// Patch custom meme
	patchReq, _ := http.NewRequest(http.MethodPatch, ts.URL+"/api/memes/"+createRes.Meme.ID, bytes.NewBufferString(`{
		"name":"改名后",
		"mood":"speechless",
		"tags":["无语","冷漠","无语"]
	}`))
	patchReq.Header.Set("Content-Type", "application/json")
	resp, err = http.DefaultClient.Do(patchReq)
	if err != nil || resp.StatusCode != http.StatusOK {
		t.Fatalf("patch meme failed: err=%v status=%v", err, resp)
	}
	var patchRes struct {
		OK   bool            `json:"ok"`
		Meme model.MemeAsset `json:"meme"`
	}
	if err := json.NewDecoder(resp.Body).Decode(&patchRes); err != nil {
		t.Fatalf("decode patchRes: %v", err)
	}
	resp.Body.Close()
	if patchRes.Meme.Name != "改名后" || patchRes.Meme.Mood != "speechless" || len(patchRes.Meme.Tags) != 2 {
		t.Fatalf("unexpected patched meme: %+v", patchRes.Meme)
	}

	// Verify HTML parsers
	fqHTML := `<img data-original="https://img.soutula.com/bmiddle/abc.gif" title="无语猫" /><img data-original="https://img.soutula.com/bmiddle/abc.gif" title="dup" />`
	fqItems := parseFabiaoqingHTML(fqHTML)
	if len(fqItems) != 1 || fqItems[0].Title != "无语猫" || fqItems[0].Source != "fabiaoqing" {
		t.Fatalf("unexpected fabiaoqing items: %+v", fqItems)
	}

	bingHTML := `<a m="{&quot;turl&quot;:&quot;https://tse1.mm.bing.net/th?id=1&quot;,&quot;murl&quot;:&quot;https://example.com/a.gif&quot;,&quot;t&quot;:&quot;发疯小狗&quot;}"></a>`
	bingItems := parseBingImagesHTML(bingHTML, "发疯")
	if len(bingItems) != 1 || bingItems[0].ImageURL != "https://example.com/a.gif" || bingItems[0].Title != "发疯小狗" {
		t.Fatalf("unexpected bing items: %+v", bingItems)
	}
}

func TestEventsSSE_BroadcastsAudioVersionAdded(t *testing.T) {
	root := t.TempDir()
	st, err := store.Open(root, filepath.Join(root, "storage"), "")
	if err != nil {
		t.Fatalf("Open store: %v", err)
	}
	t.Cleanup(func() { _ = st.Close() })

	srv := New(Options{Store: st})
	t.Cleanup(srv.Close)
	ts := httptest.NewServer(srv)
	t.Cleanup(ts.Close)

	// Setup project & episode
	resp, err := http.Post(ts.URL+"/api/projects", "application/json", bytes.NewBufferString(`{"name":"P","slug":"p1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create project failed: %v", err)
	}
	resp.Body.Close()
	resp, err = http.Post(ts.URL+"/api/projects/p1/episodes", "application/json", bytes.NewBufferString(`{"title":"第一集","slug":"ep1"}`))
	if err != nil || resp.StatusCode != http.StatusCreated {
		t.Fatalf("create episode failed: %v", err)
	}
	resp.Body.Close()

	// Subscribe to SSE
	ctx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
	defer cancel()
	sseReq, _ := http.NewRequestWithContext(ctx, http.MethodGet, ts.URL+"/api/events", nil)
	sseResp, err := http.DefaultClient.Do(sseReq)
	if err != nil || sseResp.StatusCode != http.StatusOK {
		t.Fatalf("SSE connect failed: err=%v resp=%v", err, sseResp)
	}
	defer sseResp.Body.Close()

	reader := bufio.NewReader(sseResp.Body)
	// Read initial ": connected" comment line
	line, err := reader.ReadString('\n')
	if err != nil || !strings.HasPrefix(line, ": connected") {
		t.Fatalf("expected connected comment, got %q err=%v", line, err)
	}
	_, _ = reader.ReadString('\n')

	// Upload audio version
	upReq, _ := http.NewRequest(http.MethodPost, ts.URL+"/api/projects/p1/episodes/ep1/audio-versions?filename=rock.mp3&style=%E7%88%86%E8%A3%82%E6%91%87%E6%BB%9A", bytes.NewBufferString("mp3data"))
	upReq.Header.Set("Content-Type", "audio/mpeg")
	upResp, err := http.DefaultClient.Do(upReq)
	if err != nil || upResp.StatusCode != http.StatusCreated {
		t.Fatalf("upload audio version failed: err=%v resp=%v", err, upResp)
	}
	upResp.Body.Close()

	// Read SSE data event
	dataLine, err := reader.ReadString('\n')
	if err != nil {
		t.Fatalf("read SSE event failed: %v", err)
	}
	if !strings.HasPrefix(dataLine, "data: ") {
		t.Fatalf("expected data line, got %q", dataLine)
	}
	var ev struct {
		Type         string             `json:"type"`
		ProjectSlug  string             `json:"projectSlug"`
		EpisodeSlug  string             `json:"episodeSlug"`
		EpisodeTitle string             `json:"episodeTitle"`
		AudioVersion model.AudioVersion `json:"audioVersion"`
	}
	if err := json.Unmarshal([]byte(strings.TrimPrefix(dataLine, "data: ")), &ev); err != nil {
		t.Fatalf("unmarshal SSE payload: %v", err)
	}
	if ev.Type != "audio_version_added" || ev.EpisodeTitle != "第一集" || ev.AudioVersion.Label != "V1 · 爆裂摇滚" {
		t.Fatalf("unexpected SSE event: %+v", ev)
	}
}
