package server

import (
	"encoding/base64"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"strconv"
	"strings"
	"time"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
	"chatbeat/cli/internal/version"
)

var (
	reProject           = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)$`)
	reProjectChars      = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/characters$`)
	reProjectEpisodes   = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes$`)
	reEpisode           = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)$`)
	reEpisodeScript     = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)/script$`)
	reEpisodeAudio      = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)/audio$`)
	reEpisodeAudioVers  = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)/audio-versions$`)
	reEpisodeMusicPrmpt = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)/music-prompt$`)
	reEpisodeRender     = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)/render$`)
	reEpisodeVideo      = regexp.MustCompile(`^/api/projects/([a-z0-9][a-z0-9_-]*)/episodes/([a-z0-9][a-z0-9_-]*)/video$`)
	reCharacter         = regexp.MustCompile(`^/api/characters/([a-z0-9][a-z0-9_-]*)$`)
	reCharacterAvatar   = regexp.MustCompile(`^/api/characters/([a-z0-9][a-z0-9_-]*)/avatar$`)
	reRenderJob         = regexp.MustCompile(`^/api/render-jobs/([a-zA-Z0-9-]+)$`)
	reAvatarDataURL     = regexp.MustCompile(`^data:(image/(?:png|jpeg|jpg|webp));base64,([A-Za-z0-9+/=]+)$`)
)

var avatarMIMEToExt = map[string]string{
	"image/png":  "png",
	"image/jpeg": "jpg",
	"image/jpg":  "jpg",
	"image/webp": "webp",
}

var audioMIMEToExt = map[string]string{
	"audio/mpeg":   "mp3",
	"audio/mp3":    "mp3",
	"audio/wav":    "wav",
	"audio/x-wav":  "wav",
	"audio/wave":   "wav",
	"audio/mp4":    "m4a",
	"audio/x-m4a":  "m4a",
	"audio/m4a":    "m4a",
	"audio/aac":    "aac",
	"audio/ogg":    "ogg",
	"audio/flac":   "flac",
	"audio/x-flac": "flac",
	"audio/webm":   "webm",
}

var allowedAudioExts = map[string]bool{
	"mp3":  true,
	"wav":  true,
	"m4a":  true,
	"aac":  true,
	"ogg":  true,
	"flac": true,
	"webm": true,
}

const maxAudioUploadBytes = 100 * 1024 * 1024

// Options configures the HTTP server.
type Options struct {
	Store     *store.Store
	StaticDir string       // Optional directory (e.g. website/dist) for standalone SPA serving
	Version   version.Info // Optional version metadata (defaults to version.Current())
}

// Server serves Chatbeat's /api/* endpoints and optional static files.
type Server struct {
	store     *store.Store
	renders   *RenderManager
	events    *EventBroker
	staticDir string
	version   version.Info
}

// New constructs a Server handler.
func New(opts Options) *Server {
	ver := opts.Version
	if ver.Version == "" {
		ver = version.Current()
	}
	return &Server{
		store:     opts.Store,
		renders:   NewRenderManager(),
		events:    NewEventBroker(),
		staticDir: opts.StaticDir,
		version:   ver,
	}
}

// Close releases background resources (such as the warm Remotion render worker).
func (s *Server) Close() {
	if s.events != nil {
		s.events.Close()
	}
	if s.renders != nil {
		s.renders.Close()
	}
}

func (s *Server) ServeHTTP(w http.ResponseWriter, r *http.Request) {
	path := r.URL.Path
	if strings.HasPrefix(path, "/api/") {
		s.handleAPI(w, r)
		return
	}
	s.handleStatic(w, r)
}

func (s *Server) handleStatic(w http.ResponseWriter, r *http.Request) {
	if r.Method != http.MethodGet && r.Method != http.MethodHead {
		http.NotFound(w, r)
		return
	}
	cleanRel := strings.TrimPrefix(filepath.Clean("/"+r.URL.Path), "/")

	// 1. Serve files from storage/ (avatars, episode assets, sfx, etc.)
	if cleanRel != "" && cleanRel != "." && !strings.HasPrefix(cleanRel, "chatbeat.db") {
		storageAbs := filepath.Join(s.store.StorageDir, filepath.FromSlash(cleanRel))
		if isUnderDir(storageAbs, s.store.StorageDir) {
			if info, err := os.Stat(storageAbs); err == nil && !info.IsDir() {
				http.ServeFile(w, r, storageAbs)
				return
			}
		}
	}

	// 2. Serve built frontend from staticDir if configured
	if s.staticDir != "" {
		if cleanRel != "" && cleanRel != "." {
			candidate := filepath.Join(s.staticDir, filepath.FromSlash(cleanRel))
			if isUnderDir(candidate, s.staticDir) {
				if info, err := os.Stat(candidate); err == nil && !info.IsDir() {
					http.ServeFile(w, r, candidate)
					return
				}
			}
		}
		indexPath := filepath.Join(s.staticDir, "index.html")
		if info, err := os.Stat(indexPath); err == nil && !info.IsDir() {
			http.ServeFile(w, r, indexPath)
			return
		}
	}

	http.NotFound(w, r)
}

func isUnderDir(target, base string) bool {
	absBase, err := filepath.Abs(base)
	if err != nil {
		return false
	}
	absTarget, err := filepath.Abs(target)
	if err != nil {
		return false
	}
	return absTarget == absBase || strings.HasPrefix(absTarget, absBase+string(filepath.Separator))
}

func writeJSON(w http.ResponseWriter, status int, payload any) {
	w.Header().Set("Content-Type", "application/json; charset=utf-8")
	w.WriteHeader(status)
	enc := json.NewEncoder(w)
	enc.SetEscapeHTML(false)
	_ = enc.Encode(payload)
}

func writeError(w http.ResponseWriter, err error) {
	status := http.StatusBadRequest
	if errors.Is(err, store.ErrNotFound) {
		status = http.StatusNotFound
	} else if errors.Is(err, store.ErrConflict) {
		status = http.StatusConflict
	}
	writeJSON(w, status, map[string]any{
		"ok":    false,
		"error": err.Error(),
	})
}

func readJSONBody(r *http.Request, dst any) error {
	defer r.Body.Close()
	body, err := io.ReadAll(io.LimitReader(r.Body, 32*1024*1024))
	if err != nil {
		return err
	}
	if len(strings.TrimSpace(string(body))) == 0 {
		return nil
	}
	return json.Unmarshal(body, dst)
}

func applyLocalCORS(w http.ResponseWriter, r *http.Request) {
	origin := r.Header.Get("Origin")
	if origin == "" {
		return
	}
	if strings.HasPrefix(origin, "chrome-extension://") ||
		strings.HasPrefix(origin, "http://localhost:") ||
		strings.HasPrefix(origin, "http://127.0.0.1:") ||
		origin == "http://localhost" ||
		origin == "http://127.0.0.1" {
		w.Header().Set("Access-Control-Allow-Origin", origin)
		w.Header().Set("Vary", "Origin")
		w.Header().Set("Access-Control-Allow-Methods", "GET, POST, PATCH, PUT, DELETE, OPTIONS")
		w.Header().Set("Access-Control-Allow-Headers", "Content-Type")
	}
}

func (s *Server) handleAPI(w http.ResponseWriter, r *http.Request) {
	applyLocalCORS(w, r)
	if r.Method == http.MethodOptions {
		w.WriteHeader(http.StatusNoContent)
		return
	}

	urlPath := r.URL.Path
	method := r.Method

	if method == http.MethodGet && urlPath == "/api/health" {
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":          true,
			"version":     s.version.Version,
			"versionInfo": s.version,
		})
		return
	}

	if method == http.MethodGet && urlPath == "/api/events" {
		s.handleEventsSSE(w, r)
		return
	}

	if s.handleMemes(w, r) {
		return
	}

	// GET / POST /api/projects
	if urlPath == "/api/projects" {
		switch method {
		case http.MethodGet:
			projects, err := s.store.ListProjects()
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"projects": projects})
			return
		case http.MethodPost:
			var body struct {
				Name        string          `json:"name"`
				Slug        string          `json:"slug"`
				Description string          `json:"description"`
				WechatTheme model.ThemeMode `json:"wechatTheme"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			proj, err := s.store.CreateProject(store.CreateProjectInput{
				Name:        body.Name,
				Slug:        body.Slug,
				Description: body.Description,
				WechatTheme: body.WechatTheme,
			})
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "project": proj})
			return
		}
	}

	// PATCH / DELETE /api/projects/:projectSlug
	if m := reProject.FindStringSubmatch(urlPath); m != nil {
		projectSlug := m[1]
		switch method {
		case http.MethodPatch:
			var body struct {
				Name        *string          `json:"name"`
				Description *string          `json:"description"`
				WechatTheme *model.ThemeMode `json:"wechatTheme"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			proj, err := s.store.UpdateProject(projectSlug, store.UpdateProjectInput{
				Name:        body.Name,
				Description: body.Description,
				WechatTheme: body.WechatTheme,
			})
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "project": proj})
			return
		case http.MethodDelete:
			if err := s.store.DeleteProject(projectSlug); err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
			return
		}
	}

	// GET / POST /api/characters
	if urlPath == "/api/characters" {
		switch method {
		case http.MethodGet:
			writeJSON(w, http.StatusOK, map[string]any{
				"characters": s.store.ListCharacters(),
			})
			return
		case http.MethodPost:
			var body struct {
				ID                string `json:"id"`
				Nickname          string `json:"nickname"`
				Bio               string `json:"bio"`
				AvatarColor       string `json:"avatarColor"`
				AvatarText        string `json:"avatarText"`
				IsSelf            bool   `json:"isSelf"`
				LinkToProjectSlug string `json:"linkToProjectSlug"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			ch, err := s.store.CreateCharacter(store.CreateCharacterInput{
				ID:                body.ID,
				Nickname:          body.Nickname,
				Bio:               body.Bio,
				AvatarColor:       body.AvatarColor,
				AvatarText:        body.AvatarText,
				IsSelf:            body.IsSelf,
				LinkToProjectSlug: body.LinkToProjectSlug,
			})
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "character": ch})
			return
		}
	}

	// PATCH / DELETE /api/characters/:characterId
	if m := reCharacter.FindStringSubmatch(urlPath); m != nil {
		characterID := m[1]
		switch method {
		case http.MethodPatch:
			var body struct {
				Nickname    *string `json:"nickname"`
				Bio         *string `json:"bio"`
				AvatarColor *string `json:"avatarColor"`
				AvatarText  *string `json:"avatarText"`
				IsSelf      *bool   `json:"isSelf"`
				ClearAvatar bool    `json:"clearAvatar"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			ch, err := s.store.UpdateCharacter(characterID, store.UpdateCharacterInput{
				Nickname:    body.Nickname,
				Bio:         body.Bio,
				AvatarColor: body.AvatarColor,
				AvatarText:  body.AvatarText,
				IsSelf:      body.IsSelf,
				ClearAvatar: body.ClearAvatar,
			})
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "character": ch})
			return
		case http.MethodDelete:
			res, err := s.store.DeleteCharacter(characterID)
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"ok":               true,
				"detachedEpisodes": res.DetachedEpisodes,
				"detachedProjects": res.DetachedProjects,
			})
			return
		}
	}

	// POST /api/characters/:characterId/avatar
	if m := reCharacterAvatar.FindStringSubmatch(urlPath); m != nil && method == http.MethodPost {
		characterID := m[1]
		var body struct {
			DataURL string `json:"dataUrl"`
		}
		if err := readJSONBody(r, &body); err != nil {
			writeError(w, err)
			return
		}
		dm := reAvatarDataURL.FindStringSubmatch(body.DataURL)
		if dm == nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"ok":    false,
				"error": "仅支持 PNG、JPG、WebP 格式图片",
			})
			return
		}
		ext := avatarMIMEToExt[dm[1]]
		rawBytes, err := base64.StdEncoding.DecodeString(dm[2])
		if err != nil {
			writeError(w, err)
			return
		}
		ch, err := s.store.SetCharacterAvatarBytes(characterID, ext, rawBytes)
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{"ok": true, "character": ch})
		return
	}

	// GET / PUT /api/projects/:projectSlug/characters
	if m := reProjectChars.FindStringSubmatch(urlPath); m != nil {
		projectSlug := m[1]
		switch method {
		case http.MethodGet:
			linked, err := s.store.GetProjectCast(projectSlug)
			if err != nil {
				writeError(w, err)
				return
			}
			ids := make([]string, len(linked))
			for i, c := range linked {
				ids[i] = c.ID
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"characters":   linked,
				"characterIds": ids,
			})
			return
		case http.MethodPut:
			var body struct {
				CharacterIDs []string `json:"characterIds"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			if body.CharacterIDs == nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "characterIds 必须是数组",
				})
				return
			}
			proj, err := s.store.SetProjectCast(projectSlug, body.CharacterIDs)
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"ok":           true,
				"characterIds": proj.CharacterIDs,
				"project":      proj,
			})
			return
		}
	}

	// POST /api/projects/:projectSlug/episodes
	if m := reProjectEpisodes.FindStringSubmatch(urlPath); m != nil && method == http.MethodPost {
		projectSlug := m[1]
		var body struct {
			Title     string          `json:"title"`
			Slug      string          `json:"slug"`
			Theme     model.ThemeMode `json:"theme"`
			CloneFrom *struct {
				ProjectSlug string `json:"projectSlug"`
				EpisodeSlug string `json:"episodeSlug"`
			} `json:"cloneFrom"`
		}
		if err := readJSONBody(r, &body); err != nil {
			writeError(w, err)
			return
		}
		cloneRef := ""
		if body.CloneFrom != nil && body.CloneFrom.ProjectSlug != "" && body.CloneFrom.EpisodeSlug != "" {
			cloneRef = body.CloneFrom.ProjectSlug + "/" + body.CloneFrom.EpisodeSlug
		}
		ep, script, err := s.store.CreateEpisode(store.CreateEpisodeInput{
			ProjectSlug: projectSlug,
			Title:       body.Title,
			Slug:        body.Slug,
			Theme:       body.Theme,
			CloneFrom:   cloneRef,
		})
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusCreated, map[string]any{
			"ok":      true,
			"episode": ep,
			"script":  script,
		})
		return
	}

	// PATCH / DELETE /api/projects/:projectSlug/episodes/:episodeSlug
	if m := reEpisode.FindStringSubmatch(urlPath); m != nil {
		ref := m[1] + "/" + m[2]
		switch method {
		case http.MethodPatch:
			var body struct {
				Title *string          `json:"title"`
				Theme *model.ThemeMode `json:"theme"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			ep, err := s.store.UpdateEpisode(ref, store.UpdateEpisodeInput{
				Title: body.Title,
				Theme: body.Theme,
			})
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "episode": ep})
			return
		case http.MethodDelete:
			if _, err := s.store.DeleteEpisode(ref); err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
			return
		}
	}

	// GET / POST /api/projects/:projectSlug/episodes/:episodeSlug/script
	if m := reEpisodeScript.FindStringSubmatch(urlPath); m != nil {
		ref := m[1] + "/" + m[2]
		switch method {
		case http.MethodGet:
			script, err := s.store.GetScript(ref)
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, script)
			return
		case http.MethodPost:
			var script model.EpisodeScript
			if err := readJSONBody(r, &script); err != nil {
				writeError(w, err)
				return
			}
			ep, _, err := s.store.SetScript(ref, &script, false)
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"ok":      true,
				"episode": ep,
			})
			return
		}
	}

	// GET / POST /api/projects/:projectSlug/episodes/:episodeSlug/audio-versions
	if m := reEpisodeAudioVers.FindStringSubmatch(urlPath); m != nil {
		projectSlug, episodeSlug := m[1], m[2]
		switch method {
		case http.MethodGet:
			state, err := s.store.GetEpisodeAudioState(projectSlug, episodeSlug)
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{
				"ok":                   true,
				"audio":                state.Audio,
				"activeAudioVersionId": state.ActiveAudioVersionID,
				"audioVersions":        state.AudioVersions,
			})
			return
		case http.MethodPost:
			q := r.URL.Query()
			origName := strings.TrimSpace(q.Get("filename"))
			if origName == "" {
				origName = "audio.mp3"
			}

			ct := strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]))
			extFromName := strings.TrimPrefix(strings.ToLower(filepath.Ext(origName)), ".")
			ext := extFromName
			if !allowedAudioExts[ext] {
				ext = audioMIMEToExt[ct]
			}
			if !allowedAudioExts[ext] {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "仅支持 MP3、WAV、M4A、AAC、OGG、FLAC、WebM 音频格式",
				})
				return
			}

			defer r.Body.Close()
			data, err := io.ReadAll(io.LimitReader(r.Body, maxAudioUploadBytes+1))
			if err != nil {
				writeError(w, err)
				return
			}
			if len(data) > maxAudioUploadBytes {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "音频文件过大，不能超过 100MB",
				})
				return
			}

			var bpmPtr *int
			if rawBpm := strings.TrimSpace(q.Get("bpm")); rawBpm != "" {
				if v, err := strconv.Atoi(rawBpm); err == nil && v > 0 {
					bpmPtr = &v
				}
			}
			var durPtr *float64
			if rawDur := strings.TrimSpace(q.Get("durationSec")); rawDur != "" {
				if v, err := strconv.ParseFloat(rawDur, 64); err == nil && v > 0 {
					durPtr = &v
				}
			}

			av, activated, state, err := s.store.AddAudioBytes(projectSlug, episodeSlug, store.AddAudioBytesInput{
				Data:         data,
				Ext:          ext,
				Filename:     origName,
				Label:        q.Get("label"),
				Style:        q.Get("style"),
				BPM:          bpmPtr,
				Note:         q.Get("note"),
				DurationSec:  durPtr,
				ActivateMode: q.Get("activate"),
			})
			if err != nil {
				writeError(w, err)
				return
			}

			resp := map[string]any{
				"ok":           true,
				"audioVersion": av,
				"activated":    activated,
				"size":         len(data),
			}
			if state != nil {
				resp["audio"] = state.Audio
				resp["activeAudioVersionId"] = state.ActiveAudioVersionID
				resp["audioVersions"] = state.AudioVersions
			}

			if s.events != nil && av != nil {
				epTitle := episodeSlug
				if _, ep, _, err := s.store.GetEpisode(projectSlug + "/" + episodeSlug); err == nil && ep != nil && strings.TrimSpace(ep.Title) != "" {
					epTitle = ep.Title
				}
				s.events.Publish(map[string]any{
					"type":         "audio_version_added",
					"projectSlug":  projectSlug,
					"episodeSlug":  episodeSlug,
					"episodeTitle": epTitle,
					"audioVersion": av,
					"activated":    activated,
					"timestamp":    time.Now().UTC().Format(time.RFC3339),
				})
			}

			writeJSON(w, http.StatusCreated, resp)
			return
		}
	}

	// PATCH /api/projects/:projectSlug/episodes/:episodeSlug/music-prompt
	if m := reEpisodeMusicPrmpt.FindStringSubmatch(urlPath); m != nil && method == http.MethodPatch {
		projectSlug, episodeSlug := m[1], m[2]
		var mp model.MusicPromptConfig
		if err := readJSONBody(r, &mp); err != nil {
			writeError(w, err)
			return
		}
		if err := s.store.UpdateEpisodeMusicPrompt(projectSlug, episodeSlug, &mp); err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":          true,
			"musicPrompt": mp,
		})
		return
	}

	// POST / DELETE /api/projects/:projectSlug/episodes/:episodeSlug/audio
	if m := reEpisodeAudio.FindStringSubmatch(urlPath); m != nil {
		projectSlug, episodeSlug := m[1], m[2]
		switch method {
		case http.MethodPost:
			q := r.URL.Query()
			origName := strings.TrimSpace(q.Get("filename"))
			if origName == "" {
				origName = "audio.mp3"
			}
			versionNum := 1
			if v, err := strconv.Atoi(q.Get("version")); err == nil && v > 0 {
				versionNum = v
			}

			ct := strings.ToLower(strings.TrimSpace(strings.Split(r.Header.Get("Content-Type"), ";")[0]))
			extFromName := strings.TrimPrefix(strings.ToLower(filepath.Ext(origName)), ".")
			ext := extFromName
			if !allowedAudioExts[ext] {
				ext = audioMIMEToExt[ct]
			}
			if !allowedAudioExts[ext] {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "仅支持 MP3、WAV、M4A、AAC、OGG、FLAC、WebM 音频格式",
				})
				return
			}

			defer r.Body.Close()
			data, err := io.ReadAll(io.LimitReader(r.Body, maxAudioUploadBytes+1))
			if err != nil {
				writeError(w, err)
				return
			}
			if len(data) > maxAudioUploadBytes {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "音频文件过大，不能超过 100MB",
				})
				return
			}

			src, err := s.store.SaveEpisodeAudioBytes(projectSlug, episodeSlug, ext, versionNum, data)
			if err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusCreated, map[string]any{
				"ok":       true,
				"src":      src,
				"filename": origName,
				"size":     len(data),
			})
			return
		case http.MethodDelete:
			var body struct {
				Src string `json:"src"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return
			}
			if err := s.store.DeleteEpisodeAudioFile(projectSlug, episodeSlug, body.Src); err != nil {
				writeError(w, err)
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
			return
		}
	}

	// POST /api/projects/:projectSlug/episodes/:episodeSlug/render
	if m := reEpisodeRender.FindStringSubmatch(urlPath); m != nil && method == http.MethodPost {
		projectSlug, episodeSlug := m[1], m[2]
		if _, err := s.store.ResolveEpisode(projectSlug + "/" + episodeSlug); err != nil {
			writeError(w, err)
			return
		}
		var opts RenderOptions
		if r.Body != nil {
			if err := readJSONBody(r, &opts); err != nil {
				writeError(w, err)
				return
			}
		}
		job, err := s.renders.Start(s.store, projectSlug, episodeSlug, opts)
		if err != nil {
			writeError(w, err)
			return
		}
		writeJSON(w, http.StatusAccepted, map[string]any{"ok": true, "job": job})
		return
	}

	// GET / DELETE /api/render-jobs/:jobId
	if m := reRenderJob.FindStringSubmatch(urlPath); m != nil {
		jobID := m[1]
		switch method {
		case http.MethodGet:
			job, ok := s.renders.Get(jobID)
			if !ok {
				writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "渲染任务不存在"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "job": job})
			return
		case http.MethodDelete:
			job, ok := s.renders.Cancel(jobID)
			if !ok {
				writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "渲染任务不存在"})
				return
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "job": job})
			return
		}
	}

	// GET /api/projects/:projectSlug/episodes/:episodeSlug/video
	if m := reEpisodeVideo.FindStringSubmatch(urlPath); m != nil && method == http.MethodGet {
		projectSlug, episodeSlug := m[1], m[2]
		outPath := s.store.RenderOutputPath(projectSlug, episodeSlug)
		if _, err := os.Stat(outPath); err != nil {
			writeJSON(w, http.StatusNotFound, map[string]any{"ok": false, "error": "尚未导出视频文件"})
			return
		}
		w.Header().Set("Content-Type", "video/mp4")
		w.Header().Set("Content-Disposition", fmt.Sprintf(`attachment; filename="%s.mp4"`, episodeSlug))
		http.ServeFile(w, r, outPath)
		return
	}

	writeJSON(w, http.StatusNotFound, map[string]any{
		"ok":    false,
		"error": fmt.Sprintf("Unknown API route: %s %s", method, urlPath),
	})
}
