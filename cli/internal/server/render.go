package server

import (
	"bufio"
	"encoding/json"
	"fmt"
	"io"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"sync"
	"time"

	"github.com/google/uuid"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
)

// RenderJobView is the JSON-serializable status of a render job.
type RenderJobView struct {
	ID                 string `json:"id"`
	ProjectSlug        string `json:"projectSlug"`
	EpisodeSlug        string `json:"episodeSlug"`
	Status             string `json:"status"`
	Stage              string `json:"stage"`
	Progress           int    `json:"progress"`
	Message            string `json:"message"`
	OutputRelativePath string `json:"outputRelativePath"`
	DownloadURL        string `json:"downloadUrl,omitempty"`
	Error              string `json:"error,omitempty"`
}

type renderJob struct {
	mu        sync.Mutex
	view      RenderJobView
	cmd       *exec.Cmd
	propsPath string
}

func (j *renderJob) snapshot() RenderJobView {
	j.mu.Lock()
	defer j.mu.Unlock()
	return j.view
}

// RenderManager tracks in-memory Remotion render jobs for the HTTP server.
type RenderManager struct {
	mu   sync.RWMutex
	jobs map[string]*renderJob
}

func NewRenderManager() *RenderManager {
	return &RenderManager{
		jobs: make(map[string]*renderJob),
	}
}

type renderProps struct {
	Script      *model.EpisodeScript `json:"script"`
	ProjectSlug string               `json:"projectSlug"`
	Characters  []model.Character    `json:"characters"`
}

// WriteRenderProps writes a temporary Remotion props JSON file from SQLite data.
func WriteRenderProps(st *store.Store, projectSlug, episodeSlug string, fpsOverride int, propsPath string) (*model.EpisodeScript, error) {
	script, err := st.GetScript(projectSlug + "/" + episodeSlug)
	if err != nil {
		return nil, err
	}
	if fpsOverride > 0 {
		script.FPS = fpsOverride
	}
	chars := st.ListRawCharacters()
	if chars == nil {
		chars = []model.Character{}
	}
	payload := renderProps{
		Script:      script,
		ProjectSlug: projectSlug,
		Characters:  chars,
	}
	if err := os.MkdirAll(filepath.Dir(propsPath), 0o755); err != nil {
		return nil, err
	}
	data, err := json.MarshalIndent(payload, "", "  ")
	if err != nil {
		return nil, err
	}
	if err := os.WriteFile(propsPath, data, 0o644); err != nil {
		return nil, err
	}
	return script, nil
}

// RenderEpisodeSync renders an episode synchronously via `bunx remotion render` using SQLite data.
func RenderEpisodeSync(st *store.Store, ref *store.EpisodeRef, fpsOverride int, stdout, stderr io.Writer) error {
	websiteDir := filepath.Join(st.RepoRoot, "website")
	if _, err := os.Stat(websiteDir); err != nil {
		return fmt.Errorf("website directory not found at %s: %w", websiteDir, err)
	}

	epDir := st.EpisodeDir(ref.ProjectSlug, ref.EpisodeSlug)
	if err := os.MkdirAll(epDir, 0o755); err != nil {
		return err
	}
	outPath := filepath.Join(epDir, "out.mp4")
	propsPath := filepath.Join(epDir, fmt.Sprintf(".render-props-%s.json", uuid.NewString()))

	script, err := WriteRenderProps(st, ref.ProjectSlug, ref.EpisodeSlug, fpsOverride, propsPath)
	if err != nil {
		return err
	}
	defer os.Remove(propsPath)

	fmt.Fprintf(stdout, "Rendering episode %q (%dx%d @ %dfps, %.1fs) -> %s\n",
		ref.String(), script.Width, script.Height, script.FPS, script.DurationSec, outPath)

	cmd := exec.Command(
		"bunx",
		"remotion",
		"render",
		"src/remotion/index.ts",
		"ChatBeat",
		outPath,
		"--props="+propsPath,
		"--public-dir="+st.StorageDir,
		"--overwrite",
	)
	cmd.Dir = websiteDir
	cmd.Stdout = stdout
	cmd.Stderr = stderr
	if err := cmd.Run(); err != nil {
		return err
	}
	fmt.Fprintf(stdout, "Done: %s\n", outPath)
	return nil
}

var (
	ansiRe       = regexp.MustCompile(`\x1b\[[0-9;]*m`)
	pctRe        = regexp.MustCompile(`(\d{1,3})%`)
	frameCountRe = regexp.MustCompile(`(\d+)\s*/\s*(\d+)`)
)

func parseRemotionLine(j *renderJob, raw string) {
	line := strings.TrimSpace(ansiRe.ReplaceAllString(raw, ""))
	if line == "" {
		return
	}
	lower := strings.ToLower(line)

	j.mu.Lock()
	defer j.mu.Unlock()

	if strings.Contains(lower, "bundl") {
		j.view.Stage = "bundling"
		if m := pctRe.FindStringSubmatch(line); len(m) == 2 {
			pct, _ := strconv.Atoi(m[1])
			if pct > 100 {
				pct = 100
			}
			p := int(float64(pct)*0.2 + 0.5)
			if p > j.view.Progress {
				j.view.Progress = p
			}
		} else if j.view.Progress < 8 {
			j.view.Progress = 8
		}
		j.view.Message = "正在打包 Remotion 工程..."
		return
	}

	if strings.Contains(lower, "render") {
		if m := frameCountRe.FindStringSubmatch(line); len(m) == 3 {
			done, _ := strconv.Atoi(m[1])
			total, _ := strconv.Atoi(m[2])
			if total < 1 {
				total = 1
			}
			j.view.Stage = "rendering"
			p := 20 + int(float64(done)/float64(total)*70+0.5)
			if p > 90 {
				p = 90
			}
			if p > j.view.Progress {
				j.view.Progress = p
			}
			j.view.Message = fmt.Sprintf("正在渲染帧 %d / %d", done, total)
			return
		}
	}

	if strings.Contains(lower, "stitch") || strings.Contains(lower, "encod") || strings.Contains(lower, "mux") {
		j.view.Stage = "encoding"
		if m := pctRe.FindStringSubmatch(line); len(m) == 2 {
			pct, _ := strconv.Atoi(m[1])
			if pct > 100 {
				pct = 100
			}
			p := 90 + int(float64(pct)*0.08+0.5)
			if p > j.view.Progress {
				j.view.Progress = p
			}
		} else if j.view.Progress < 92 {
			j.view.Progress = 92
		}
		j.view.Message = "正在合成 MP4 视频..."
		return
	}

	if j.view.Stage == "rendering" {
		if m := pctRe.FindStringSubmatch(line); len(m) == 2 {
			pct, _ := strconv.Atoi(m[1])
			if pct > 100 {
				pct = 100
			}
			p := 20 + int(float64(pct)*0.7+0.5)
			if p > 90 {
				p = 90
			}
			if p > j.view.Progress {
				j.view.Progress = p
			}
		}
	}
}

// Start launches an asynchronous render job and returns its initial view.
func (m *RenderManager) Start(st *store.Store, projectSlug, episodeSlug string) (RenderJobView, error) {
	websiteDir := filepath.Join(st.RepoRoot, "website")
	if _, err := os.Stat(websiteDir); err != nil {
		return RenderJobView{}, fmt.Errorf("website directory not found at %s: %w", websiteDir, err)
	}

	epDir := st.EpisodeDir(projectSlug, episodeSlug)
	if err := os.MkdirAll(epDir, 0o755); err != nil {
		return RenderJobView{}, err
	}

	jobID := uuid.NewString()
	outPath := filepath.Join(epDir, "out.mp4")
	propsPath := filepath.Join(epDir, fmt.Sprintf(".render-props-%s.json", jobID))

	if _, err := WriteRenderProps(st, projectSlug, episodeSlug, 0, propsPath); err != nil {
		return RenderJobView{}, err
	}

	cmd := exec.Command(
		"bunx",
		"remotion",
		"render",
		"src/remotion/index.ts",
		"ChatBeat",
		outPath,
		"--props="+propsPath,
		"--public-dir="+st.StorageDir,
		"--overwrite",
	)
	cmd.Dir = websiteDir

	stdoutPipe, err := cmd.StdoutPipe()
	if err != nil {
		_ = os.Remove(propsPath)
		return RenderJobView{}, err
	}
	stderrPipe, err := cmd.StderrPipe()
	if err != nil {
		_ = os.Remove(propsPath)
		return RenderJobView{}, err
	}

	job := &renderJob{
		view: RenderJobView{
			ID:                 jobID,
			ProjectSlug:        projectSlug,
			EpisodeSlug:        episodeSlug,
			Status:             "running",
			Stage:              "preparing",
			Progress:           3,
			Message:            "正在初始化 Remotion 渲染器...",
			OutputRelativePath: fmt.Sprintf("storage/projects/%s/episodes/%s/out.mp4", projectSlug, episodeSlug),
		},
		cmd:       cmd,
		propsPath: propsPath,
	}

	if err := cmd.Start(); err != nil {
		_ = os.Remove(propsPath)
		return RenderJobView{}, err
	}

	m.mu.Lock()
	m.jobs[jobID] = job
	m.mu.Unlock()

	go func() {
		var wg sync.WaitGroup
		var tailMu sync.Mutex
		stderrTail := ""

		scanPipe := func(r io.Reader, captureTail bool) {
			defer wg.Done()
			scanner := bufio.NewScanner(r)
			scanner.Split(splitCRorLF)
			buf := make([]byte, 0, 64*1024)
			scanner.Buffer(buf, 1024*1024)
			for scanner.Scan() {
				text := scanner.Text()
				if captureTail {
					tailMu.Lock()
					stderrTail += text + "\n"
					if len(stderrTail) > 1200 {
						stderrTail = stderrTail[len(stderrTail)-1200:]
					}
					tailMu.Unlock()
				}
				parseRemotionLine(job, text)
			}
		}

		wg.Add(2)
		go scanPipe(stdoutPipe, false)
		go scanPipe(stderrPipe, true)
		wg.Wait()

		waitErr := cmd.Wait()
		_ = os.Remove(propsPath)

		job.mu.Lock()
		defer job.mu.Unlock()
		job.cmd = nil
		if job.view.Status == "cancelled" {
			return
		}
		if waitErr == nil {
			if _, statErr := os.Stat(outPath); statErr == nil {
				job.view.Status = "done"
				job.view.Stage = "done"
				job.view.Progress = 100
				job.view.Message = "视频渲染完成"
				job.view.DownloadURL = fmt.Sprintf("/api/projects/%s/episodes/%s/video?t=%d", projectSlug, episodeSlug, time.Now().UnixMilli())
				return
			}
		}
		job.view.Status = "error"
		tailMu.Lock()
		errMsg := strings.TrimSpace(stderrTail)
		tailMu.Unlock()
		if errMsg == "" && waitErr != nil {
			errMsg = waitErr.Error()
		}
		job.view.Error = errMsg
		job.view.Message = "视频渲染失败"
	}()

	return job.snapshot(), nil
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
	m.mu.RLock()
	job, ok := m.jobs[jobID]
	m.mu.RUnlock()
	if !ok {
		return RenderJobView{}, false
	}
	return job.snapshot(), true
}

func (m *RenderManager) Cancel(jobID string) (RenderJobView, bool) {
	m.mu.RLock()
	job, ok := m.jobs[jobID]
	m.mu.RUnlock()
	if !ok {
		return RenderJobView{}, false
	}

	job.mu.Lock()
	if job.view.Status == "running" {
		job.view.Status = "cancelled"
		job.view.Message = "已取消渲染"
		if job.cmd != nil && job.cmd.Process != nil {
			_ = job.cmd.Process.Kill()
		}
		_ = os.Remove(job.propsPath)
	}
	view := job.view
	job.mu.Unlock()
	return view, true
}
