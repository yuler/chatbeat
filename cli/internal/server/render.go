package server

import (
	"bufio"
	"context"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
)

const (
	rendererEventPrefix     = "@@CHATBEAT_EVENT@@"
	defaultWorkerIdleMillis = 10 * 60 * 1000 // 10 minutes
)

// RenderOptions configures CLI or API rendering parameters.
type RenderOptions struct {
	FPS         int    `json:"fps,omitempty"`
	Concurrency int    `json:"concurrency,omitempty"`
	Encoder     string `json:"encoder,omitempty"` // "auto" | "videotoolbox" | "x264"
	NoCache     bool   `json:"noCache,omitempty"`
}

// Normalize validates and normalizes RenderOptions.
func (o RenderOptions) Normalize() (RenderOptions, error) {
	out := o
	enc := strings.ToLower(strings.TrimSpace(out.Encoder))
	if enc == "" {
		enc = "auto"
	}
	switch enc {
	case "auto", "videotoolbox", "x264":
		out.Encoder = enc
	default:
		return out, fmt.Errorf("invalid encoder %q (expected auto, videotoolbox, or x264)", o.Encoder)
	}
	if out.Concurrency < 0 {
		return out, fmt.Errorf("invalid concurrency %d (must be >= 0)", o.Concurrency)
	}
	if out.FPS < 0 {
		return out, fmt.Errorf("invalid fps %d (must be >= 0)", o.FPS)
	}
	return out, nil
}

// RenderJobView is the JSON-serializable status of a render job.
type RenderJobView struct {
	ID                 string  `json:"id"`
	ProjectSlug        string  `json:"projectSlug"`
	EpisodeSlug        string  `json:"episodeSlug"`
	Status             string  `json:"status"`
	Stage              string  `json:"stage"`
	QueuePosition      int     `json:"queuePosition,omitempty"`
	Progress           int     `json:"progress"`
	Message            string  `json:"message"`
	OutputRelativePath string  `json:"outputRelativePath"`
	DownloadURL        string  `json:"downloadUrl,omitempty"`
	Error              string  `json:"error,omitempty"`
	RenderedFrames     int     `json:"renderedFrames,omitempty"`
	TotalFrames        int     `json:"totalFrames,omitempty"`
	RenderFPS          float64 `json:"renderFps,omitempty"`
	ElapsedMs          int64   `json:"elapsedMs,omitempty"`
	ETAMs              int64   `json:"etaMs,omitempty"`
	BundleCacheHit     *bool   `json:"bundleCacheHit,omitempty"`
	BrowserReused      *bool   `json:"browserReused,omitempty"`
	Encoder            string  `json:"encoder,omitempty"`
	Concurrency        int     `json:"concurrency,omitempty"`
	BundleMs           int64   `json:"bundleMs,omitempty"`
	InitMs             int64   `json:"initMs,omitempty"`
	RenderMs           int64   `json:"renderMs,omitempty"`
	MuxMs              int64   `json:"muxMs,omitempty"`
	TotalMs            int64   `json:"totalMs,omitempty"`
}

type renderProps struct {
	Script            *model.EpisodeScript `json:"script"`
	ProjectSlug       string               `json:"projectSlug"`
	Characters        []model.Character    `json:"characters"`
	Memes             []model.MemeAsset    `json:"memes,omitempty"`
	CharactersBaseURL string               `json:"charactersBaseUrl,omitempty"`
	EpisodeBaseURL    string               `json:"episodeBaseUrl,omitempty"`
	SkipAudio         bool                 `json:"skipAudio,omitempty"`
}

type rendererEvent struct {
	Type           string  `json:"type"`
	ID             string  `json:"id"`
	CacheHit       bool    `json:"cacheHit"`
	BrowserReused  bool    `json:"browserReused"`
	BundleMs       int64   `json:"bundleMs"`
	InitMs         int64   `json:"initMs"`
	RenderMs       int64   `json:"renderMs"`
	TotalMs        int64   `json:"totalMs"`
	Percent        int     `json:"percent"`
	Stage          string  `json:"stage"`
	RenderedFrames int     `json:"renderedFrames"`
	EncodedFrames  int     `json:"encodedFrames"`
	TotalFrames    int     `json:"totalFrames"`
	Progress       float64 `json:"progress"`
	RenderFPS      float64 `json:"renderFps"`
	AvgFPS         float64 `json:"avgFps"`
	ElapsedMs      int64   `json:"elapsedMs"`
	ETAMs          int64   `json:"etaMs"`
	Encoder        string  `json:"encoder"`
	Concurrency    int     `json:"concurrency"`
	Muted          bool    `json:"muted"`
	Error          string  `json:"error"`
}

// startLocalAssetServer starts a lightweight loopback HTTP server serving only safe media
// subdirectories from storageDir (audio/, avatars/, images/, sfx/), blocking chatbeat.db and renders/.
func startLocalAssetServer(storageDir string) (string, func(), error) {
	allowedRoots := map[string]bool{
		"audio":   true,
		"avatars": true,
		"images":  true,
		"memes":   true,
		"sfx":     true,
	}

	mux := http.NewServeMux()
	mux.HandleFunc("/", func(w http.ResponseWriter, r *http.Request) {
		if r.Method != http.MethodGet && r.Method != http.MethodHead {
			http.NotFound(w, r)
			return
		}
		cleanRel := strings.TrimPrefix(filepath.Clean("/"+r.URL.Path), "/")
		if cleanRel == "" || cleanRel == "." {
			http.NotFound(w, r)
			return
		}
		topDir := strings.SplitN(filepath.ToSlash(cleanRel), "/", 2)[0]
		if !allowedRoots[topDir] {
			http.NotFound(w, r)
			return
		}
		absPath := filepath.Join(storageDir, filepath.FromSlash(cleanRel))
		if !isUnderDir(absPath, storageDir) {
			http.NotFound(w, r)
			return
		}
		info, err := os.Stat(absPath)
		if err != nil || info.IsDir() {
			http.NotFound(w, r)
			return
		}
		w.Header().Set("Access-Control-Allow-Origin", "*")
		w.Header().Set("Cache-Control", "public, max-age=60")
		http.ServeFile(w, r, absPath)
	})

	ln, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return "", nil, fmt.Errorf("start local asset server: %w", err)
	}
	srv := &http.Server{
		Handler:           mux,
		ReadHeaderTimeout: 5 * time.Second,
	}
	go func() {
		_ = srv.Serve(ln)
	}()

	closeFn := func() {
		_ = srv.Close()
	}
	return "http://" + ln.Addr().String(), closeFn, nil
}

// WriteRenderProps writes a temporary Remotion props JSON file from SQLite data.
func WriteRenderProps(
	st *store.Store,
	projectSlug, episodeSlug string,
	fpsOverride int,
	assetBaseURL string,
	skipAudio bool,
	propsPath string,
) (*model.EpisodeScript, []model.Character, error) {
	script, err := st.GetScript(projectSlug + "/" + episodeSlug)
	if err != nil {
		return nil, nil, err
	}
	if fpsOverride > 0 {
		script.FPS = fpsOverride
	}
	chars := st.ListRawCharacters()
	if chars == nil {
		chars = []model.Character{}
	}
	memes, _ := ListAllMemes(st.StorageDir)
	payload := renderProps{
		Script:            script,
		ProjectSlug:       projectSlug,
		Characters:        chars,
		Memes:             memes,
		CharactersBaseURL: assetBaseURL,
		EpisodeBaseURL:    assetBaseURL,
		SkipAudio:         skipAudio,
	}
	if err := os.MkdirAll(filepath.Dir(propsPath), 0o755); err != nil {
		return nil, nil, err
	}
	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return nil, nil, err
	}
	if err := os.WriteFile(propsPath, data, 0o644); err != nil {
		return nil, nil, err
	}
	return script, chars, nil
}

func rendererScriptPath(repoRoot string) (string, string, error) {
	websiteDir := filepath.Join(repoRoot, "website")
	if _, err := os.Stat(websiteDir); err != nil {
		return "", "", fmt.Errorf("website directory not found at %s: %w", websiteDir, err)
	}
	scriptPath := filepath.Join(websiteDir, "scripts", "remotion-renderer.ts")
	if _, err := os.Stat(scriptPath); err != nil {
		return "", "", fmt.Errorf("renderer script not found at %s: %w", scriptPath, err)
	}
	return websiteDir, scriptPath, nil
}

// RenderEpisodeSync renders an episode synchronously via the cached Remotion runner + local FFmpeg muxer.
func RenderEpisodeSync(st *store.Store, ref *store.EpisodeRef, opts RenderOptions, stdout, stderr io.Writer) error {
	normOpts, err := opts.Normalize()
	if err != nil {
		return err
	}
	websiteDir, _, err := rendererScriptPath(st.RepoRoot)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(st.RendersDir(), 0o755); err != nil {
		return err
	}

	assetURL, closeAssets, err := startLocalAssetServer(st.StorageDir)
	if err != nil {
		return err
	}
	defer closeAssets()

	scriptPreview, err := st.GetScript(ref.String())
	if err != nil {
		return err
	}
	useExternalMux := CanExternalMuxAudio(st, scriptPreview)

	outPath := st.RenderOutputPath(ref.ProjectSlug, ref.EpisodeSlug)
	videoOutPath := outPath
	if useExternalMux {
		videoOutPath = outPath + ".video-tmp.mp4"
		_ = os.Remove(videoOutPath)
		defer os.Remove(videoOutPath)
	}

	propsPath := filepath.Join(os.TempDir(), fmt.Sprintf("chatbeat-render-props-%s.json", uuid.NewString()))
	script, chars, err := WriteRenderProps(st, ref.ProjectSlug, ref.EpisodeSlug, normOpts.FPS, assetURL, useExternalMux, propsPath)
	if err != nil {
		return err
	}
	defer os.Remove(propsPath)

	startedAt := time.Now()
	fmt.Fprintf(stdout, "Rendering episode %q (%dx%d @ %dfps, %.1fs) -> %s\n",
		ref.String(), script.Width, script.Height, script.FPS, script.DurationSec, outPath)

	cmdArgs := []string{
		"scripts/remotion-renderer.ts",
		"render",
		"--props=" + propsPath,
		"--output=" + videoOutPath,
		"--encoder=" + normOpts.Encoder,
		"--json-events",
	}
	if normOpts.Concurrency > 0 {
		cmdArgs = append(cmdArgs, "--concurrency="+strconv.Itoa(normOpts.Concurrency))
	}
	if normOpts.NoCache {
		cmdArgs = append(cmdArgs, "--no-cache")
	}
	if useExternalMux {
		cmdArgs = append(cmdArgs, "--muted")
	}

	cmd := exec.Command("bun", cmdArgs...)
	cmd.Dir = websiteDir
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		return err
	}
	cmd.Stderr = stderr

	if err := cmd.Start(); err != nil {
		return err
	}

	var doneEv *rendererEvent
	var errMsg string
	lastLogPct := -10

	scanner := bufio.NewScanner(stdoutPipe)
	scanner.Split(splitCRorLF)
	scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
	for scanner.Scan() {
		line := strings.TrimSpace(scanner.Text())
		if !strings.HasPrefix(line, rendererEventPrefix) {
			if line != "" {
				fmt.Fprintln(stdout, line)
			}
			continue
		}
		var ev rendererEvent
		if err := json.Unmarshal([]byte(strings.TrimPrefix(line, rendererEventPrefix)), &ev); err != nil {
			continue
		}
		switch ev.Type {
		case "bundle":
			status := "rebuilt"
			if ev.CacheHit {
				status = "cache hit"
			}
			fmt.Fprintf(stdout, "  Bundle: %s (%.2fs)\n", status, float64(ev.BundleMs)/1000)
		case "start":
			audioMode := "remotion-audio"
			if useExternalMux {
				audioMode = "ffmpeg-mux"
			}
			fmt.Fprintf(stdout, "  Config: %d frames | encoder=%s | concurrency=%d | audio=%s | init=%.2fs\n",
				ev.TotalFrames, ev.Encoder, ev.Concurrency, audioMode, float64(ev.InitMs)/1000)
		case "progress":
			pct := 0
			if ev.TotalFrames > 0 {
				pct = int(float64(ev.RenderedFrames) / float64(ev.TotalFrames) * 100)
			}
			if pct >= lastLogPct+10 || (ev.RenderedFrames == ev.TotalFrames && lastLogPct < 100) {
				lastLogPct = pct
				fmt.Fprintf(stdout, "  Rendering: %d/%d (%d%%) · %.1f fps · ETA %.1fs\n",
					ev.RenderedFrames, ev.TotalFrames, pct, ev.RenderFPS, float64(ev.ETAMs)/1000)
			}
		case "done":
			evCopy := ev
			doneEv = &evCopy
		case "error":
			errMsg = ev.Error
		}
	}

	if err := cmd.Wait(); err != nil {
		if errMsg != "" {
			return fmt.Errorf("%s (%w)", errMsg, err)
		}
		return err
	}

	var muxMs int64
	if useExternalMux {
		muxStart := time.Now()
		if err := MuxAudioToMP4(context.Background(), st, script, chars, videoOutPath, outPath); err != nil {
			return err
		}
		muxMs = time.Since(muxStart).Milliseconds()
	}

	totalMs := time.Since(startedAt).Milliseconds()
	if doneEv != nil {
		fmt.Fprintf(stdout, "Done: %s (total %.2fs | bundle %.2fs | init %.2fs | render %.2fs @ %.1f fps | mux %.2fs)\n",
			outPath,
			float64(totalMs)/1000,
			float64(doneEv.BundleMs)/1000,
			float64(doneEv.InitMs)/1000,
			float64(doneEv.RenderMs)/1000,
			doneEv.AvgFPS,
			float64(muxMs)/1000,
		)
	} else {
		fmt.Fprintf(stdout, "Done: %s (%.2fs)\n", outPath, float64(totalMs)/1000)
	}
	return nil
}

// ─── Web Server Persistent Worker & Queue ─────────────────────────────────────

type renderJob struct {
	mu           sync.Mutex
	view         RenderJobView
	st           *store.Store
	opts         RenderOptions
	outPath      string
	videoOutPath string
	propsPath    string
	script       *model.EpisodeScript
	chars        []model.Character
	useExtMux    bool
	startedAt    time.Time
	closeAssets  func()
	muxCancel    context.CancelFunc
	doneCh       chan struct{}
	doneOnce     sync.Once
}

func (j *renderJob) snapshot() RenderJobView {
	j.mu.Lock()
	defer j.mu.Unlock()
	v := j.view
	if v.Status == "running" && !j.startedAt.IsZero() {
		v.ElapsedMs = time.Since(j.startedAt).Milliseconds()
	}
	return v
}

func (j *renderJob) signalDone() {
	j.doneOnce.Do(func() {
		close(j.doneCh)
	})
}

func (j *renderJob) cleanupTempFiles() {
	j.mu.Lock()
	propsPath := j.propsPath
	videoOutPath := j.videoOutPath
	outPath := j.outPath
	closeAssets := j.closeAssets
	j.propsPath = ""
	j.closeAssets = nil
	j.mu.Unlock()

	if propsPath != "" {
		_ = os.Remove(propsPath)
	}
	if videoOutPath != "" && videoOutPath != outPath {
		_ = os.Remove(videoOutPath)
	}
	if closeAssets != nil {
		closeAssets()
	}
}

type workerCommand struct {
	Type        string `json:"type"`
	ID          string `json:"id,omitempty"`
	PropsPath   string `json:"propsPath,omitempty"`
	OutputPath  string `json:"outputPath,omitempty"`
	Concurrency int    `json:"concurrency,omitempty"`
	Encoder     string `json:"encoder,omitempty"`
	NoCache     bool   `json:"noCache,omitempty"`
	Muted       bool   `json:"muted,omitempty"`
}

type remotionWorker struct {
	cmd        *exec.Cmd
	stdin      io.WriteCloser
	stdinMu    sync.Mutex
	stderrMu   sync.Mutex
	stderrTail string
	exitedCh   chan struct{}
	idleExit   bool
}

func (w *remotionWorker) send(c workerCommand) error {
	w.stdinMu.Lock()
	defer w.stdinMu.Unlock()
	data, err := json.Marshal(c)
	if err != nil {
		return err
	}
	_, err = w.stdin.Write(append(data, '\n'))
	return err
}

func (w *remotionWorker) lastStderr() string {
	w.stderrMu.Lock()
	defer w.stderrMu.Unlock()
	return strings.TrimSpace(w.stderrTail)
}

func (w *remotionWorker) appendStderr(line string) {
	w.stderrMu.Lock()
	defer w.stderrMu.Unlock()
	w.stderrTail += line + "\n"
	if len(w.stderrTail) > 1500 {
		w.stderrTail = w.stderrTail[len(w.stderrTail)-1500:]
	}
}

// RenderManager tracks in-memory Remotion render jobs with a single-job FIFO queue
// and a lazily-started persistent Remotion worker (warm Chromium, 10m idle timeout).
type RenderManager struct {
	mu           sync.Mutex
	jobs         map[string]*renderJob
	queue        []*renderJob
	active       *renderJob
	worker       *remotionWorker
	closed       bool
	idleTimeout  time.Duration
}

func NewRenderManager() *RenderManager {
	return &RenderManager{
		jobs:        make(map[string]*renderJob),
		idleTimeout: defaultWorkerIdleMillis * time.Millisecond,
	}
}

// Close shuts down the warm render worker cleanly.
func (m *RenderManager) Close() {
	m.mu.Lock()
	m.closed = true
	w := m.worker
	m.worker = nil
	active := m.active
	queued := m.queue
	m.queue = nil
	m.mu.Unlock()

	for _, qj := range queued {
		qj.mu.Lock()
		if qj.view.Status == "queued" {
			qj.view.Status = "cancelled"
			qj.view.Message = "服务正在关闭，已取消导出"
			qj.view.QueuePosition = 0
		}
		qj.mu.Unlock()
		qj.signalDone()
	}
	if active != nil {
		active.mu.Lock()
		if active.muxCancel != nil {
			active.muxCancel()
		}
		active.mu.Unlock()
	}
	if w != nil {
		_ = w.send(workerCommand{Type: "shutdown"})
		select {
		case <-w.exitedCh:
		case <-time.After(2 * time.Second):
			if w.cmd != nil && w.cmd.Process != nil {
				_ = w.cmd.Process.Kill()
			}
		}
	}
}

func (m *RenderManager) updateQueuePositionsLocked() {
	for i, job := range m.queue {
		pos := i + 1
		job.mu.Lock()
		if job.view.Status == "queued" {
			job.view.QueuePosition = pos
			job.view.Message = fmt.Sprintf("排队中（前方还有 %d 个导出任务）...", pos)
		}
		job.mu.Unlock()
	}
}

// Start enqueues a render job and returns its initial view immediately.
func (m *RenderManager) Start(st *store.Store, projectSlug, episodeSlug string, opts ...RenderOptions) (RenderJobView, error) {
	var rawOpts RenderOptions
	if len(opts) > 0 {
		rawOpts = opts[0]
	}
	normOpts, err := rawOpts.Normalize()
	if err != nil {
		return RenderJobView{}, err
	}
	if _, _, err := rendererScriptPath(st.RepoRoot); err != nil {
		return RenderJobView{}, err
	}
	if err := os.MkdirAll(st.RendersDir(), 0o755); err != nil {
		return RenderJobView{}, err
	}
	if _, err := st.GetScript(projectSlug + "/" + episodeSlug); err != nil {
		return RenderJobView{}, err
	}

	jobID := uuid.NewString()
	outPath := st.RenderOutputPath(projectSlug, episodeSlug)

	job := &renderJob{
		st:      st,
		opts:    normOpts,
		outPath: outPath,
		doneCh:  make(chan struct{}),
		view: RenderJobView{
			ID:                 jobID,
			ProjectSlug:        projectSlug,
			EpisodeSlug:        episodeSlug,
			Status:             "queued",
			Stage:              "queued",
			Progress:           0,
			Message:            "正在加入导出队列...",
			OutputRelativePath: st.RenderOutputRelPath(projectSlug, episodeSlug),
		},
	}

	m.mu.Lock()
	if m.closed {
		m.mu.Unlock()
		return RenderJobView{}, errors.New("render manager is closed")
	}
	m.jobs[jobID] = job
	if m.active == nil {
		m.active = job
		job.view.Status = "running"
		job.view.Stage = "preparing"
		job.view.Progress = 2
		job.view.Message = "正在初始化渲染引擎..."
		job.startedAt = time.Now()
		go m.runJob(job)
	} else {
		m.queue = append(m.queue, job)
		m.updateQueuePositionsLocked()
	}
	m.mu.Unlock()

	return job.snapshot(), nil
}

func (m *RenderManager) startNextLocked() {
	for len(m.queue) > 0 {
		next := m.queue[0]
		m.queue = m.queue[1:]
		next.mu.Lock()
		if next.view.Status != "queued" {
			next.mu.Unlock()
			continue
		}
		next.view.Status = "running"
		next.view.Stage = "preparing"
		next.view.QueuePosition = 0
		next.view.Progress = 2
		next.view.Message = "正在初始化渲染引擎..."
		next.startedAt = time.Now()
		next.mu.Unlock()

		m.active = next
		m.updateQueuePositionsLocked()
		go m.runJob(next)
		return
	}
	m.active = nil
}

func (m *RenderManager) ensureWorkerLocked(repoRoot string) (*remotionWorker, error) {
	if m.worker != nil {
		select {
		case <-m.worker.exitedCh:
			m.worker = nil
		default:
			return m.worker, nil
		}
	}

	websiteDir, _, err := rendererScriptPath(repoRoot)
	if err != nil {
		return nil, err
	}

	idleMs := int64(m.idleTimeout / time.Millisecond)
	cmd := exec.Command(
		"bun",
		"scripts/remotion-renderer.ts",
		"worker",
		fmt.Sprintf("--idle-timeout-ms=%d", idleMs),
	)
	cmd.Dir = websiteDir

	stdinPipe, err := cmd.StdinPipe()
	if err != nil {
		return nil, err
	}
	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		_ = stdinPipe.Close()
		return nil, err
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		_ = stdinPipe.Close()
		return nil, err
	}

	if err := cmd.Start(); err != nil {
		_ = stdinPipe.Close()
		return nil, err
	}

	w := &remotionWorker{
		cmd:      cmd,
		stdin:    stdinPipe,
		exitedCh: make(chan struct{}),
	}
	m.worker = w

	readyCh := make(chan error, 1)
	go m.monitorWorker(w, stdoutPipe, stderrPipe, readyCh)

	// Wait briefly for worker ready signal while releasing m.mu to avoid blocking Get/Cancel
	m.mu.Unlock()
	var readyErr error
	select {
	case readyErr = <-readyCh:
	case <-time.After(15 * time.Second):
		readyErr = errors.New("timed out waiting for Remotion render worker to start")
	}
	m.mu.Lock()

	if readyErr != nil {
		if m.worker == w {
			m.worker = nil
		}
		if w.cmd.Process != nil {
			_ = w.cmd.Process.Kill()
		}
		return nil, readyErr
	}
	return w, nil
}

func (m *RenderManager) monitorWorker(w *remotionWorker, stdoutPipe, stderrPipe io.ReadCloser, readyCh chan<- error) {
	var wg sync.WaitGroup
	readySent := false
	sendReady := func(err error) {
		if !readySent {
			readySent = true
			readyCh <- err
		}
	}

	wg.Add(2)
	go func() {
		defer wg.Done()
		scanner := bufio.NewScanner(stderrPipe)
		scanner.Split(splitCRorLF)
		scanner.Buffer(make([]byte, 0, 32*1024), 512*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if line != "" {
				w.appendStderr(line)
			}
		}
	}()

	go func() {
		defer wg.Done()
		scanner := bufio.NewScanner(stdoutPipe)
		scanner.Split(splitCRorLF)
		scanner.Buffer(make([]byte, 0, 64*1024), 1024*1024)
		for scanner.Scan() {
			line := strings.TrimSpace(scanner.Text())
			if !strings.HasPrefix(line, rendererEventPrefix) {
				continue
			}
			var ev rendererEvent
			if err := json.Unmarshal([]byte(strings.TrimPrefix(line, rendererEventPrefix)), &ev); err != nil {
				continue
			}
			if ev.Type == "ready" {
				sendReady(nil)
				continue
			}
			if ev.Type == "idle-exit" {
				w.idleExit = true
				continue
			}
			m.handleWorkerEvent(ev)
		}
	}()

	wg.Wait()
	waitErr := w.cmd.Wait()
	close(w.exitedCh)

	if !readySent {
		msg := w.lastStderr()
		if msg == "" && waitErr != nil {
			msg = waitErr.Error()
		}
		if msg == "" {
			msg = "Remotion worker exited before ready"
		}
		sendReady(errors.New(msg))
	}

	m.mu.Lock()
	if m.worker == w {
		m.worker = nil
	}
	active := m.active
	m.mu.Unlock()

	// If the worker crashed mid-render, fail the active job cleanly so the queue unblocks.
	if active != nil && !w.idleExit {
		active.mu.Lock()
		isStillRendering := active.view.Status == "running" && active.view.Stage != "muxing" && active.view.Stage != "done"
		if isStillRendering {
			errMsg := w.lastStderr()
			if errMsg == "" && waitErr != nil {
				errMsg = waitErr.Error()
			}
			if errMsg == "" {
				errMsg = "渲染进程意外退出"
			}
			active.view.Status = "error"
			active.view.Error = errMsg
			active.view.Message = "视频渲染失败"
			active.view.TotalMs = time.Since(active.startedAt).Milliseconds()
		}
		active.mu.Unlock()
		if isStillRendering {
			active.signalDone()
		}
	}
}

func (m *RenderManager) handleWorkerEvent(ev rendererEvent) {
	if ev.ID == "" {
		return
	}
	m.mu.Lock()
	job, ok := m.jobs[ev.ID]
	m.mu.Unlock()
	if !ok {
		return
	}

	switch ev.Type {
	case "bundle-progress":
		job.mu.Lock()
		if job.view.Status == "running" {
			job.view.Stage = "bundling"
			p := 2 + int(float64(ev.Percent)*0.13+0.5)
			if p > 15 {
				p = 15
			}
			if p > job.view.Progress {
				job.view.Progress = p
			}
			job.view.Message = fmt.Sprintf("正在打包 Remotion 工程 (%d%%)...", ev.Percent)
		}
		job.mu.Unlock()

	case "bundle":
		job.mu.Lock()
		if job.view.Status == "running" {
			hit := ev.CacheHit
			job.view.BundleCacheHit = &hit
			job.view.BundleMs = ev.BundleMs
			if job.view.Progress < 15 {
				job.view.Progress = 15
			}
			if ev.CacheHit {
				job.view.Message = "命中打包缓存，正在启动渲染..."
			} else {
				job.view.Message = "打包完成，正在启动渲染..."
			}
		}
		job.mu.Unlock()

	case "start":
		job.mu.Lock()
		if job.view.Status == "running" {
			hit := ev.CacheHit
			reused := ev.BrowserReused
			job.view.Stage = "rendering"
			job.view.TotalFrames = ev.TotalFrames
			job.view.Encoder = ev.Encoder
			job.view.Concurrency = ev.Concurrency
			job.view.BundleCacheHit = &hit
			job.view.BrowserReused = &reused
			job.view.BundleMs = ev.BundleMs
			job.view.InitMs = ev.InitMs
			if job.view.Progress < 16 {
				job.view.Progress = 16
			}
			job.view.Message = fmt.Sprintf("正在渲染帧 0 / %d", ev.TotalFrames)
		}
		job.mu.Unlock()

	case "progress":
		job.mu.Lock()
		if job.view.Status == "running" {
			job.view.RenderedFrames = ev.RenderedFrames
			if ev.TotalFrames > 0 {
				job.view.TotalFrames = ev.TotalFrames
			}
			job.view.RenderFPS = ev.RenderFPS
			job.view.ETAMs = ev.ETAMs
			if ev.Stage == "encoding" {
				job.view.Stage = "encoding"
				encPct := 0.0
				if ev.TotalFrames > 0 {
					encPct = float64(ev.EncodedFrames) / float64(ev.TotalFrames)
				}
				p := 88 + int(encPct*6+0.5)
				if p > 94 {
					p = 94
				}
				if p > job.view.Progress {
					job.view.Progress = p
				}
				job.view.Message = "正在封装视频流..."
			} else {
				job.view.Stage = "rendering"
				renPct := 0.0
				if ev.TotalFrames > 0 {
					renPct = float64(ev.RenderedFrames) / float64(ev.TotalFrames)
				}
				p := 16 + int(renPct*72+0.5)
				if p > 88 {
					p = 88
				}
				if p > job.view.Progress {
					job.view.Progress = p
				}
				job.view.Message = fmt.Sprintf("正在渲染帧 %d / %d", ev.RenderedFrames, ev.TotalFrames)
			}
		}
		job.mu.Unlock()

	case "done":
		job.mu.Lock()
		if job.view.Status == "cancelled" {
			job.mu.Unlock()
			job.signalDone()
			return
		}
		hit := ev.CacheHit
		reused := ev.BrowserReused
		job.view.BundleCacheHit = &hit
		job.view.BrowserReused = &reused
		job.view.BundleMs = ev.BundleMs
		job.view.InitMs = ev.InitMs
		job.view.RenderMs = ev.RenderMs
		job.view.RenderFPS = ev.AvgFPS
		job.view.RenderedFrames = ev.TotalFrames
		job.view.TotalFrames = ev.TotalFrames
		job.view.ETAMs = 0
		useExtMux := job.useExtMux
		if useExtMux {
			job.view.Stage = "muxing"
			if job.view.Progress < 94 {
				job.view.Progress = 94
			}
			job.view.Message = "正在极速合成音轨..."
		}
		job.mu.Unlock()
		job.signalDone()

	case "cancelled":
		job.mu.Lock()
		job.view.Status = "cancelled"
		job.view.Message = "已取消渲染"
		job.view.ETAMs = 0
		job.view.TotalMs = time.Since(job.startedAt).Milliseconds()
		job.mu.Unlock()
		job.signalDone()

	case "error":
		job.mu.Lock()
		if job.view.Status != "cancelled" {
			job.view.Status = "error"
			job.view.Error = ev.Error
			job.view.Message = "视频渲染失败"
			job.view.ETAMs = 0
			job.view.TotalMs = time.Since(job.startedAt).Milliseconds()
		}
		job.mu.Unlock()
		job.signalDone()
	}
}

func (m *RenderManager) runJob(job *renderJob) {
	defer func() {
		job.cleanupTempFiles()
		m.mu.Lock()
		if m.active == job {
			m.startNextLocked()
		}
		m.mu.Unlock()
	}()

	failJob := func(err error) {
		job.mu.Lock()
		if job.view.Status != "cancelled" {
			job.view.Status = "error"
			job.view.Error = err.Error()
			job.view.Message = "视频渲染失败"
			job.view.ETAMs = 0
			job.view.TotalMs = time.Since(job.startedAt).Milliseconds()
		}
		job.mu.Unlock()
	}

	assetURL, closeAssets, err := startLocalAssetServer(job.st.StorageDir)
	if err != nil {
		failJob(err)
		return
	}

	scriptPreview, err := job.st.GetScript(job.view.ProjectSlug + "/" + job.view.EpisodeSlug)
	if err != nil {
		closeAssets()
		failJob(err)
		return
	}
	useExtMux := CanExternalMuxAudio(job.st, scriptPreview)
	videoOutPath := job.outPath
	if useExtMux {
		videoOutPath = job.outPath + ".video-tmp.mp4"
		_ = os.Remove(videoOutPath)
	}
	propsPath := filepath.Join(os.TempDir(), fmt.Sprintf("chatbeat-render-props-%s.json", job.view.ID))
	script, chars, err := WriteRenderProps(
		job.st,
		job.view.ProjectSlug,
		job.view.EpisodeSlug,
		job.opts.FPS,
		assetURL,
		useExtMux,
		propsPath,
	)
	if err != nil {
		closeAssets()
		failJob(err)
		return
	}

	job.mu.Lock()
	if job.view.Status == "cancelled" {
		job.mu.Unlock()
		closeAssets()
		_ = os.Remove(propsPath)
		return
	}
	job.propsPath = propsPath
	job.videoOutPath = videoOutPath
	job.script = script
	job.chars = chars
	job.useExtMux = useExtMux
	job.closeAssets = closeAssets
	job.mu.Unlock()

	m.mu.Lock()
	worker, err := m.ensureWorkerLocked(job.st.RepoRoot)
	m.mu.Unlock()
	if err != nil {
		failJob(err)
		return
	}

	sendErr := worker.send(workerCommand{
		Type:        "render",
		ID:          job.view.ID,
		PropsPath:   propsPath,
		OutputPath:  videoOutPath,
		Concurrency: job.opts.Concurrency,
		Encoder:     job.opts.Encoder,
		NoCache:     job.opts.NoCache,
		Muted:       useExtMux,
	})
	if sendErr != nil {
		failJob(fmt.Errorf("dispatch render to worker: %w", sendErr))
		return
	}

	// Wait for Remotion worker to finish rendering video frames
	<-job.doneCh

	job.mu.Lock()
	status := job.view.Status
	job.mu.Unlock()
	if status != "running" {
		return
	}

	// External FFmpeg audio muxing stage (only when useExtMux is enabled)
	if useExtMux {
		muxCtx, muxCancel := context.WithCancel(context.Background())
		job.mu.Lock()
		if job.view.Status == "cancelled" {
			job.mu.Unlock()
			muxCancel()
			return
		}
		job.muxCancel = muxCancel
		job.mu.Unlock()

		muxStart := time.Now()
		muxErr := MuxAudioToMP4(muxCtx, job.st, script, chars, videoOutPath, job.outPath)
		muxMs := time.Since(muxStart).Milliseconds()
		muxCancel()

		job.mu.Lock()
		job.muxCancel = nil
		if job.view.Status == "cancelled" {
			job.mu.Unlock()
			return
		}
		job.view.MuxMs = muxMs
		job.mu.Unlock()

		if muxErr != nil {
			failJob(muxErr)
			return
		}
	}

	if _, statErr := os.Stat(job.outPath); statErr != nil {
		failJob(fmt.Errorf("rendered MP4 missing at %s: %w", job.outPath, statErr))
		return
	}

	job.mu.Lock()
	if job.view.Status != "cancelled" {
		totalMs := time.Since(job.startedAt).Milliseconds()
		job.view.Status = "done"
		job.view.Stage = "done"
		job.view.Progress = 100
		job.view.ETAMs = 0
		job.view.ElapsedMs = totalMs
		job.view.TotalMs = totalMs
		job.view.Message = "视频渲染完成"
		job.view.DownloadURL = fmt.Sprintf("/api/projects/%s/episodes/%s/video?t=%d",
			job.view.ProjectSlug, job.view.EpisodeSlug, time.Now().UnixMilli())
	}
	job.mu.Unlock()
}

func splitCRorLF(data []byte, atEOF bool) (advance int, token []byte, err error) {
	if atEOF && len(data) == 0 {
		return 0, nil, nil
	}
	for i, b := range data {
		if b == '\n' || b == '\r' {
			return i + 1, data[:i], nil
		}
	}
	if atEOF {
		return len(data), data, nil
	}
	return 0, nil, nil
}

func (m *RenderManager) Get(jobID string) (RenderJobView, bool) {
	m.mu.Lock()
	job, ok := m.jobs[jobID]
	m.mu.Unlock()
	if !ok {
		return RenderJobView{}, false
	}
	return job.snapshot(), true
}

func (m *RenderManager) Cancel(jobID string) (RenderJobView, bool) {
	m.mu.Lock()
	job, ok := m.jobs[jobID]
	if !ok {
		m.mu.Unlock()
		return RenderJobView{}, false
	}

	var workerToNotify *remotionWorker
	var wasQueued bool

	job.mu.Lock()
	switch job.view.Status {
	case "queued":
		wasQueued = true
		job.view.Status = "cancelled"
		job.view.QueuePosition = 0
		job.view.Message = "已取消渲染"
		for i, qj := range m.queue {
			if qj == job {
				m.queue = append(m.queue[:i], m.queue[i+1:]...)
				break
			}
		}
		m.updateQueuePositionsLocked()
	case "running":
		job.view.Status = "cancelled"
		job.view.ETAMs = 0
		job.view.Message = "已取消渲染"
		if job.muxCancel != nil {
			job.muxCancel()
		}
		if m.active == job && m.worker != nil {
			workerToNotify = m.worker
		}
	}
	view := job.view
	job.mu.Unlock()
	m.mu.Unlock()

	if wasQueued {
		job.signalDone()
	}
	if workerToNotify != nil {
		_ = workerToNotify.send(workerCommand{Type: "cancel", ID: jobID})
	}
	return view, true
}
