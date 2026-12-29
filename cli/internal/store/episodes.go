package store

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"
	"strings"

	"chatbeat/cli/internal/model"
)

var allowedAudioExts = map[string]bool{
	"mp3":  true,
	"wav":  true,
	"m4a":  true,
	"aac":  true,
	"ogg":  true,
	"flac": true,
	"webm": true,
}

const maxAudioBytes = 100 * 1024 * 1024

// EpisodeRef identifies a resolved episode on disk.
type EpisodeRef struct {
	ProjectSlug string `json:"projectSlug"`
	EpisodeSlug string `json:"episodeSlug"`
	EpisodeDir  string `json:"episodeDir"`
	ScriptPath  string `json:"scriptPath"`
}

func (r EpisodeRef) String() string {
	return r.ProjectSlug + "/" + r.EpisodeSlug
}

// ResolveEpisode resolves "<project>/<episode>" or a globally unique "<episode>".
func (s *Store) ResolveEpisode(target string) (*EpisodeRef, error) {
	target = strings.TrimSpace(target)
	if target == "" {
		return nil, fmt.Errorf("episode reference must not be empty: %w", ErrInvalid)
	}

	if strings.Contains(target, "/") {
		parts := strings.Split(target, "/")
		if len(parts) != 2 || parts[0] == "" || parts[1] == "" {
			return nil, fmt.Errorf("invalid episode reference %q (expected <project>/<episode>): %w", target, ErrInvalid)
		}
		projectSlug, episodeSlug := parts[0], parts[1]
		scriptPath := s.ScriptPath(projectSlug, episodeSlug)
		if !fileExists(scriptPath) {
			return nil, fmt.Errorf("episode %q: %w", target, ErrNotFound)
		}
		return &EpisodeRef{
			ProjectSlug: projectSlug,
			EpisodeSlug: episodeSlug,
			EpisodeDir:  s.EpisodeDir(projectSlug, episodeSlug),
			ScriptPath:  scriptPath,
		}, nil
	}

	matches := make([]EpisodeRef, 0)
	projEntries, err := os.ReadDir(s.ProjectsDir())
	if err == nil {
		for _, pe := range projEntries {
			if !pe.IsDir() {
				continue
			}
			scriptPath := s.ScriptPath(pe.Name(), target)
			if fileExists(scriptPath) {
				matches = append(matches, EpisodeRef{
					ProjectSlug: pe.Name(),
					EpisodeSlug: target,
					EpisodeDir:  s.EpisodeDir(pe.Name(), target),
					ScriptPath:  scriptPath,
				})
			}
		}
	}

	if len(matches) == 0 {
		return nil, fmt.Errorf("episode %q: %w", target, ErrNotFound)
	}
	if len(matches) > 1 {
		refs := make([]string, len(matches))
		for i, m := range matches {
			refs[i] = m.String()
		}
		sort.Strings(refs)
		return nil, fmt.Errorf("multiple episodes named %q found (%s); specify <project>/<episode>: %w",
			target, strings.Join(refs, ", "), ErrInvalid)
	}
	return &matches[0], nil
}

func (s *Store) readEpisodeSummary(projectSlug, episodeSlug string) (*model.EpisodeSummary, error) {
	scriptPath := s.ScriptPath(projectSlug, episodeSlug)
	data, err := os.ReadFile(scriptPath)
	if err != nil {
		return nil, err
	}
	var script model.EpisodeScript
	if err := json.Unmarshal(data, &script); err != nil {
		return nil, err
	}
	stat, err := os.Stat(scriptPath)
	if err != nil {
		return nil, err
	}
	title := script.Title
	if title == "" {
		title = episodeSlug
	}
	theme := model.ThemeLight
	if script.Theme == model.ThemeDark {
		theme = model.ThemeDark
	}
	return &model.EpisodeSummary{
		ProjectSlug: projectSlug,
		Slug:        episodeSlug,
		Title:       title,
		Theme:       theme,
		DurationSec: script.DurationSec,
		SceneCount:  len(script.Scenes),
		HasVideo:    fileExists(filepath.Join(s.EpisodeDir(projectSlug, episodeSlug), "out.mp4")),
		UpdatedAt:   stat.ModTime().UTC().Format("2006-01-02T15:04:05.000Z"),
	}, nil
}

// ListEpisodes lists episodes for a specific project, or across all projects if projectSlug is empty.
func (s *Store) ListEpisodes(projectSlug string) ([]model.EpisodeSummary, error) {
	out := make([]model.EpisodeSummary, 0)
	if projectSlug != "" {
		proj, err := s.GetProject(projectSlug)
		if err != nil {
			return nil, err
		}
		return proj.Episodes, nil
	}

	projects, err := s.ListProjects()
	if err != nil {
		return nil, err
	}
	for _, p := range projects {
		out = append(out, p.Episodes...)
	}
	return out, nil
}

// GetEpisode returns the summary and full script for an episode reference.
func (s *Store) GetEpisode(ref string) (*EpisodeRef, *model.EpisodeSummary, *model.EpisodeScript, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, nil, nil, err
	}
	script, err := s.GetScript(ref)
	if err != nil {
		return nil, nil, nil, err
	}
	summary, err := s.readEpisodeSummary(resolved.ProjectSlug, resolved.EpisodeSlug)
	if err != nil {
		return nil, nil, nil, err
	}
	return resolved, summary, script, nil
}

func boolPtr(v bool) *bool { return &v }
func intPtr(v int) *int    { return &v }

func createStarterEpisodeScript(slug, title string, theme model.ThemeMode, projectChars []model.Character) *model.EpisodeScript {
	participants := make(map[string]model.Participant)
	selfID := "me"
	otherID := "other"
	otherName := "对方"

	if len(projectChars) > 0 {
		var selfChar, otherChar *model.Character
		for i := range projectChars {
			if projectChars[i].IsSelf && selfChar == nil {
				selfChar = &projectChars[i]
			}
		}
		for i := range projectChars {
			if selfChar == nil || projectChars[i].ID != selfChar.ID {
				otherChar = &projectChars[i]
				break
			}
		}
		for _, ch := range projectChars {
			isSelf := selfChar != nil && ch.ID == selfChar.ID
			participants[ch.ID] = model.Participant{
				ID:          ch.ID,
				CharacterID: ch.ID,
				Name:        ch.Nickname,
				AvatarColor: ch.AvatarColor,
				AvatarText:  ch.AvatarText,
				IsSelf:      boolPtr(isSelf),
			}
		}
		if selfChar != nil {
			selfID = selfChar.ID
		} else {
			participants["me"] = model.Participant{
				ID:          "me",
				Name:        "我",
				AvatarColor: "#07C160",
				AvatarText:  "我",
				IsSelf:      boolPtr(true),
			}
		}
		if otherChar != nil {
			otherID = otherChar.ID
			otherName = otherChar.Nickname
		} else {
			participants["other"] = model.Participant{
				ID:          "other",
				Name:        "对方",
				AvatarColor: "#27272A",
				AvatarText:  "Ta",
			}
		}
	} else {
		participants["me"] = model.Participant{
			ID:          "me",
			Name:        "我",
			AvatarColor: "#07C160",
			AvatarText:  "我",
			IsSelf:      boolPtr(true),
		}
		participants["other"] = model.Participant{
			ID:          "other",
			Name:        "对方",
			AvatarColor: "#27272A",
			AvatarText:  "Ta",
		}
	}

	return &model.EpisodeScript{
		Slug:         slug,
		Title:        title,
		Theme:        theme,
		FPS:          30,
		Width:        1080,
		Height:       1920,
		DurationSec:  12,
		SoundEffects: boolPtr(true),
		Participants: participants,
		Scenes: []model.ChatScene{
			{
				ID:          "scene-1",
				Title:       otherName,
				UnreadCount: intPtr(1),
				StatusTime:  "21:30",
				Battery:     intPtr(82),
				StartTime:   0,
				Transition:  "none",
				TypingSpans: []model.TypingSpan{
					{
						ID:        "typing-1",
						StartTime: 0.3,
						EndTime:   1.2,
						Label:     "对方正在输入...",
					},
				},
				Messages: []model.ChatMessage{
					{
						ID:   "m1",
						Type: "time-divider",
						Time: 0.1,
						Text: "21:30",
					},
					{
						ID:       "m2",
						Type:     "text",
						SenderID: otherID,
						Time:     1.3,
						Text:     "在吗？有个事想跟你说",
					},
					{
						ID:       "m3",
						Type:     "text",
						SenderID: selfID,
						Time:     3.5,
						Text:     "在的，怎么啦？",
					},
				},
			},
		},
		Lyrics: []model.LyricLine{
			{
				ID:        "l1",
				StartTime: 1.3,
				EndTime:   3.4,
				Text:      "每次收到「在吗」心跳就漏一拍",
				Intensity: "normal",
			},
			{
				ID:        "l2",
				StartTime: 3.5,
				EndTime:   6.5,
				Text:      "表面波澜不惊，内心已经写完三套预案",
				Intensity: "chorus",
			},
		},
	}
}

// CreateEpisodeInput specifies parameters for CreateEpisode.
type CreateEpisodeInput struct {
	ProjectSlug string
	Title       string
	Slug        string
	Theme       model.ThemeMode
	CloneFrom   string
}

// CreateEpisode creates a new episode (starter template or cloned from another episode).
func (s *Store) CreateEpisode(in CreateEpisodeInput) (*model.EpisodeSummary, *model.EpisodeScript, error) {
	meta, err := s.readProjectMetaFile(in.ProjectSlug)
	if err != nil {
		return nil, nil, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, nil, fmt.Errorf("episode title must not be empty: %w", ErrInvalid)
	}

	episodesDir := s.EpisodesDir(in.ProjectSlug)
	if err := os.MkdirAll(episodesDir, 0o755); err != nil {
		return nil, nil, err
	}

	requestedSlug := strings.TrimSpace(in.Slug)
	var episodeSlug string
	if requestedSlug != "" {
		episodeSlug = Slugify(requestedSlug, "episode")
	} else {
		episodeSlug = uniqueDirSlug(episodesDir, title, "episode")
	}
	if !SlugRegexp.MatchString(episodeSlug) {
		return nil, nil, fmt.Errorf("invalid episode slug %q: %w", episodeSlug, ErrInvalid)
	}

	episodeDir := s.EpisodeDir(in.ProjectSlug, episodeSlug)
	if _, err := os.Stat(episodeDir); err == nil {
		return nil, nil, fmt.Errorf("episode %s/%s: %w", in.ProjectSlug, episodeSlug, ErrConflict)
	}

	theme := in.Theme
	if theme == "" {
		theme = meta.WechatTheme
		if theme == "" {
			theme = model.ThemeLight
		}
	} else if theme != model.ThemeLight && theme != model.ThemeDark {
		return nil, nil, fmt.Errorf("invalid theme %q (expected light or dark): %w", theme, ErrInvalid)
	}

	var script *model.EpisodeScript
	if strings.TrimSpace(in.CloneFrom) != "" {
		srcRef, err := s.ResolveEpisode(in.CloneFrom)
		if err != nil {
			return nil, nil, fmt.Errorf("clone source: %w", err)
		}
		srcScript, err := s.GetScript(srcRef.String())
		if err != nil {
			return nil, nil, err
		}
		cloned := *srcScript
		cloned.Slug = episodeSlug
		cloned.Title = title
		if in.Theme != "" {
			cloned.Theme = in.Theme
		}
		script = &cloned

		if err := os.MkdirAll(filepath.Join(episodeDir, "assets"), 0o755); err != nil {
			return nil, nil, err
		}
		srcAssets := filepath.Join(srcRef.EpisodeDir, "assets")
		if dirExists(srcAssets) {
			if err := copyDir(srcAssets, filepath.Join(episodeDir, "assets")); err != nil {
				_ = os.RemoveAll(episodeDir)
				return nil, nil, err
			}
		}
	} else {
		if err := os.MkdirAll(filepath.Join(episodeDir, "assets"), 0o755); err != nil {
			return nil, nil, err
		}
		script = createStarterEpisodeScript(episodeSlug, title, theme, s.readProjectLinkedCharacters(in.ProjectSlug))
	}

	if err := writeJSONAtomic(s.ScriptPath(in.ProjectSlug, episodeSlug), script); err != nil {
		_ = os.RemoveAll(episodeDir)
		return nil, nil, err
	}

	summary, err := s.readEpisodeSummary(in.ProjectSlug, episodeSlug)
	if err != nil {
		return nil, nil, err
	}
	return summary, script, nil
}

// UpdateEpisodeInput specifies optional metadata fields to update on an episode.
type UpdateEpisodeInput struct {
	Title *string
	Theme *model.ThemeMode
}

// UpdateEpisode updates title and/or theme in script.json.
func (s *Store) UpdateEpisode(ref string, in UpdateEpisodeInput) (*model.EpisodeSummary, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	script, err := s.GetScript(resolved.String())
	if err != nil {
		return nil, err
	}
	if in.Title != nil {
		trimmed := strings.TrimSpace(*in.Title)
		if trimmed == "" {
			return nil, fmt.Errorf("episode title must not be empty: %w", ErrInvalid)
		}
		script.Title = trimmed
	}
	if in.Theme != nil {
		if *in.Theme != model.ThemeLight && *in.Theme != model.ThemeDark {
			return nil, fmt.Errorf("invalid theme %q (expected light or dark): %w", *in.Theme, ErrInvalid)
		}
		script.Theme = *in.Theme
	}
	if err := writeJSONAtomic(resolved.ScriptPath, script); err != nil {
		return nil, err
	}
	return s.readEpisodeSummary(resolved.ProjectSlug, resolved.EpisodeSlug)
}

// DeleteEpisode removes the entire episode directory.
func (s *Store) DeleteEpisode(ref string) (*EpisodeRef, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	if err := os.RemoveAll(resolved.EpisodeDir); err != nil {
		return nil, err
	}
	return resolved, nil
}

// GetScript reads and parses script.json for an episode.
func (s *Store) GetScript(ref string) (*model.EpisodeScript, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	data, err := os.ReadFile(resolved.ScriptPath)
	if err != nil {
		return nil, err
	}
	var script model.EpisodeScript
	if err := json.Unmarshal(data, &script); err != nil {
		return nil, fmt.Errorf("parse %s: %w", resolved.ScriptPath, err)
	}
	return &script, nil
}

// SetScript writes script.json for an episode, preserving the canonical episode slug.
func (s *Store) SetScript(ref string, script *model.EpisodeScript, validate bool) (*model.EpisodeSummary, *model.ValidationResult, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, nil, err
	}
	script.Slug = resolved.EpisodeSlug
	if validate {
		res := model.ValidateScript(script)
		if !res.Valid {
			return nil, &res, fmt.Errorf("script validation failed (%d issue(s)): %w", len(res.Issues), ErrInvalid)
		}
	}
	if err := writeJSONAtomic(resolved.ScriptPath, script); err != nil {
		return nil, nil, err
	}
	summary, err := s.readEpisodeSummary(resolved.ProjectSlug, resolved.EpisodeSlug)
	if err != nil {
		return nil, nil, err
	}
	return summary, nil, nil
}

// AddAudioInput specifies parameters for AddAudio.
type AddAudioInput struct {
	FilePath    string
	Label       string
	Style       string
	BPM         *int
	Note        string
	DurationSec *float64
	Activate    bool
}

// AddAudio copies an audio file into episode assets/ and appends an AudioVersion to script.json.
func (s *Store) AddAudio(ref string, in AddAudioInput) (*model.AudioVersion, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	info, err := os.Stat(in.FilePath)
	if err != nil {
		return nil, fmt.Errorf("stat audio file: %w", err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("audio path is a directory: %w", ErrInvalid)
	}
	if info.Size() == 0 {
		return nil, fmt.Errorf("audio file is empty: %w", ErrInvalid)
	}
	if info.Size() > maxAudioBytes {
		return nil, fmt.Errorf("audio file exceeds 100MB limit: %w", ErrInvalid)
	}

	ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(in.FilePath)), ".")
	if !allowedAudioExts[ext] {
		return nil, fmt.Errorf("unsupported audio format %q (supported: mp3, wav, m4a, aac, ogg, flac, webm): %w", ext, ErrInvalid)
	}

	script, err := s.GetScript(resolved.String())
	if err != nil {
		return nil, err
	}

	maxVersion := 0
	for _, av := range script.AudioVersions {
		if av.Version > maxVersion {
			maxVersion = av.Version
		}
	}
	nextVersion := maxVersion + 1
	shortID := randomHex(3)
	storedFilename := fmt.Sprintf("music-v%d-%s.%s", nextVersion, shortID, ext)
	dst := filepath.Join(resolved.EpisodeDir, "assets", storedFilename)
	if err := copyFile(in.FilePath, dst); err != nil {
		return nil, err
	}

	label := strings.TrimSpace(in.Label)
	if label == "" {
		label = fmt.Sprintf("V%d", nextVersion)
		if strings.TrimSpace(in.Style) != "" {
			label = fmt.Sprintf("V%d · %s", nextVersion, strings.TrimSpace(in.Style))
		}
	}

	style := strings.TrimSpace(in.Style)
	bpm := in.BPM
	if script.MusicPrompt != nil {
		if style == "" {
			style = script.MusicPrompt.Style
		}
		if bpm == nil {
			bpm = script.MusicPrompt.BPM
		}
	}

	av := model.AudioVersion{
		ID:          fmt.Sprintf("v%d-%s", nextVersion, shortID),
		Version:     nextVersion,
		Label:       label,
		Src:         "assets/" + storedFilename,
		Filename:    filepath.Base(in.FilePath),
		Style:       style,
		BPM:         bpm,
		Note:        strings.TrimSpace(in.Note),
		DurationSec: in.DurationSec,
		CreatedAt:   nowISO(),
	}

	script.AudioVersions = append(script.AudioVersions, av)
	if in.Activate {
		script.ActiveAudioVersionID = av.ID
		script.Audio = av.Src
	}

	if err := writeJSONAtomic(resolved.ScriptPath, script); err != nil {
		_ = os.Remove(dst)
		return nil, err
	}
	return &av, nil
}

// UseAudio switches the active audio version, or clears it when versionID == "none".
func (s *Store) UseAudio(ref, versionID string) (*model.EpisodeScript, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	script, err := s.GetScript(resolved.String())
	if err != nil {
		return nil, err
	}

	if versionID == "none" || versionID == "" {
		script.ActiveAudioVersionID = ""
		script.Audio = ""
	} else {
		var matched *model.AudioVersion
		for i := range script.AudioVersions {
			if script.AudioVersions[i].ID == versionID {
				matched = &script.AudioVersions[i]
				break
			}
		}
		if matched == nil {
			return nil, fmt.Errorf("audio version %q: %w", versionID, ErrNotFound)
		}
		script.ActiveAudioVersionID = matched.ID
		script.Audio = matched.Src
	}

	if err := writeJSONAtomic(resolved.ScriptPath, script); err != nil {
		return nil, err
	}
	return script, nil
}

// DeleteAudio removes an AudioVersion from script.json and deletes its underlying file in assets/.
func (s *Store) DeleteAudio(ref, versionID string) (*model.AudioVersion, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	script, err := s.GetScript(resolved.String())
	if err != nil {
		return nil, err
	}

	idx := -1
	for i := range script.AudioVersions {
		if script.AudioVersions[i].ID == versionID {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil, fmt.Errorf("audio version %q: %w", versionID, ErrNotFound)
	}

	target := script.AudioVersions[idx]
	script.AudioVersions = append(script.AudioVersions[:idx], script.AudioVersions[idx+1:]...)

	if script.ActiveAudioVersionID == target.ID || script.Audio == target.Src {
		script.ActiveAudioVersionID = ""
		script.Audio = ""
	}

	// Safely delete file only if inside episode assets/ directory
	if target.Src != "" {
		assetsDir, _ := filepath.Abs(filepath.Join(resolved.EpisodeDir, "assets"))
		targetAbs, _ := filepath.Abs(filepath.Join(resolved.EpisodeDir, target.Src))
		if strings.HasPrefix(targetAbs, assetsDir+string(filepath.Separator)) {
			_ = os.Remove(targetAbs)
		}
	}

	if err := writeJSONAtomic(resolved.ScriptPath, script); err != nil {
		return nil, err
	}
	return &target, nil
}
