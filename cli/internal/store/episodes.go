package store

import (
	"database/sql"
	"encoding/json"
	"errors"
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

// EpisodeRef identifies a resolved episode.
type EpisodeRef struct {
	ProjectSlug string `json:"projectSlug"`
	EpisodeSlug string `json:"episodeSlug"`
}

func (r EpisodeRef) String() string {
	return r.ProjectSlug + "/" + r.EpisodeSlug
}

func (s *Store) episodeExists(projectSlug, episodeSlug string) (bool, error) {
	var exists int
	err := s.db.QueryRow(`
		SELECT 1 FROM episodes WHERE project_slug = ? AND slug = ?
	`, projectSlug, episodeSlug).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (s *Store) uniqueEpisodeSlug(projectSlug, base, fallback string) (string, error) {
	clean := Slugify(base, fallback)
	exists, err := s.episodeExists(projectSlug, clean)
	if err != nil {
		return "", err
	}
	if !exists {
		return clean, nil
	}
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s-%d", clean, i)
		exists, err := s.episodeExists(projectSlug, candidate)
		if err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
	}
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
		exists, err := s.episodeExists(projectSlug, episodeSlug)
		if err != nil {
			return nil, err
		}
		if !exists {
			return nil, fmt.Errorf("episode %q: %w", target, ErrNotFound)
		}
		return &EpisodeRef{
			ProjectSlug: projectSlug,
			EpisodeSlug: episodeSlug,
		}, nil
	}

	rows, err := s.db.Query(`
		SELECT project_slug, slug
		FROM episodes
		WHERE slug = ?
		ORDER BY project_slug ASC
	`, target)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	matches := make([]EpisodeRef, 0)
	for rows.Next() {
		var pslug, eslug string
		if err := rows.Scan(&pslug, &eslug); err != nil {
			return nil, err
		}
		matches = append(matches, EpisodeRef{
			ProjectSlug: pslug,
			EpisodeSlug: eslug,
		})
	}
	if err := rows.Err(); err != nil {
		return nil, err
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
	var sum model.EpisodeSummary
	var theme string
	err := s.db.QueryRow(`
		SELECT slug, title, theme, duration_sec, scene_count, updated_at
		FROM episodes
		WHERE project_slug = ? AND slug = ?
	`, projectSlug, episodeSlug).Scan(
		&sum.Slug, &sum.Title, &theme, &sum.DurationSec, &sum.SceneCount, &sum.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}
	sum.ProjectSlug = projectSlug
	if theme == string(model.ThemeDark) {
		sum.Theme = model.ThemeDark
	} else {
		sum.Theme = model.ThemeLight
	}
	sum.HasVideo = fileExists(s.RenderOutputPath(projectSlug, episodeSlug))
	return &sum, nil
}

// ListEpisodes lists episodes for a specific project, or across all projects if projectSlug is empty.
func (s *Store) ListEpisodes(projectSlug string) ([]model.EpisodeSummary, error) {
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
	out := make([]model.EpisodeSummary, 0)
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
	script, err := s.GetScript(resolved.String())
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

// episodeExtras holds top-level EpisodeScript fields persisted in episodes.extras_json.
type episodeExtras struct {
	StageMode         string               `json:"stageMode,omitempty"`
	ShowLyricsInStrip *bool                `json:"showLyricsInStrip,omitempty"`
	StripWallpaper    string               `json:"stripWallpaper,omitempty"`
	StripWallpaperSrc string               `json:"stripWallpaperSrc,omitempty"`
	LyricPosition     *model.LyricPosition `json:"lyricPosition,omitempty"`
}

// upsertEpisodeTx writes an episode and syncs its episode_characters and audio_versions tables within tx.
func upsertEpisodeTx(tx *sql.Tx, projectSlug, episodeSlug string, script *model.EpisodeScript, createdAt, updatedAt string) error {
	script.Slug = episodeSlug
	theme := string(model.ThemeLight)
	if script.Theme == model.ThemeDark {
		theme = string(model.ThemeDark)
	}
	title := script.Title
	if title == "" {
		title = episodeSlug
	}

	var soundEffects sql.NullInt64
	if script.SoundEffects != nil {
		soundEffects = sql.NullInt64{Int64: int64(boolToInt(*script.SoundEffects)), Valid: true}
	}

	musicPromptJSON := ""
	if script.MusicPrompt != nil {
		b, err := json.Marshal(script.MusicPrompt)
		if err != nil {
			return err
		}
		musicPromptJSON = string(b)
	}

	participants := script.Participants
	if participants == nil {
		participants = map[string]model.Participant{}
	}
	participantsBytes, err := json.Marshal(participants)
	if err != nil {
		return err
	}

	scenes := script.Scenes
	if scenes == nil {
		scenes = []model.ChatScene{}
	}
	scenesBytes, err := json.Marshal(scenes)
	if err != nil {
		return err
	}

	effects := script.Effects
	if effects == nil {
		effects = []model.CameraEffect{}
	}
	effectsBytes, err := json.Marshal(effects)
	if err != nil {
		return err
	}

	lyrics := script.Lyrics
	if lyrics == nil {
		lyrics = []model.LyricLine{}
	}
	lyricsBytes, err := json.Marshal(lyrics)
	if err != nil {
		return err
	}

	if createdAt == "" {
		createdAt = updatedAt
	}

	extrasBytes, err := json.Marshal(episodeExtras{
		StageMode:         script.StageMode,
		ShowLyricsInStrip: script.ShowLyricsInStrip,
		StripWallpaper:    script.StripWallpaper,
		StripWallpaperSrc: script.StripWallpaperSrc,
		LyricPosition:     script.LyricPosition,
	})
	if err != nil {
		return err
	}
	extrasJSON := string(extrasBytes)
	if extrasJSON == "{}" {
		extrasJSON = ""
	}

	_, err = tx.Exec(`
		INSERT INTO episodes (
			project_slug, slug, title, theme, fps, width, height, duration_sec,
			audio, active_audio_version_id, sound_effects,
			music_prompt_json, participants_json, scenes_json, effects_json, lyrics_json,
			extras_json,
			scene_count, created_at, updated_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		ON CONFLICT(project_slug, slug) DO UPDATE SET
			title = excluded.title,
			theme = excluded.theme,
			fps = excluded.fps,
			width = excluded.width,
			height = excluded.height,
			duration_sec = excluded.duration_sec,
			audio = excluded.audio,
			active_audio_version_id = excluded.active_audio_version_id,
			sound_effects = excluded.sound_effects,
			music_prompt_json = excluded.music_prompt_json,
			participants_json = excluded.participants_json,
			scenes_json = excluded.scenes_json,
			effects_json = excluded.effects_json,
			lyrics_json = excluded.lyrics_json,
			extras_json = excluded.extras_json,
			scene_count = excluded.scene_count,
			updated_at = excluded.updated_at
	`,
		projectSlug, episodeSlug, title, theme, script.FPS, script.Width, script.Height, script.DurationSec,
		script.Audio, script.ActiveAudioVersionID, soundEffects,
		musicPromptJSON, string(participantsBytes), string(scenesBytes), string(effectsBytes), string(lyricsBytes),
		extrasJSON,
		len(scenes), createdAt, updatedAt,
	)
	if err != nil {
		return err
	}

	// Sync episode_characters index (only for character IDs that exist in characters table)
	if _, err := tx.Exec(`
		DELETE FROM episode_characters WHERE project_slug = ? AND episode_slug = ?
	`, projectSlug, episodeSlug); err != nil {
		return err
	}

	seenChar := make(map[string]bool)
	for _, p := range participants {
		if p.CharacterID == "" || seenChar[p.CharacterID] {
			continue
		}
		seenChar[p.CharacterID] = true
		var exists int
		if err := tx.QueryRow(`SELECT 1 FROM characters WHERE id = ?`, p.CharacterID).Scan(&exists); err == nil {
			if _, err := tx.Exec(`
				INSERT OR IGNORE INTO episode_characters (project_slug, episode_slug, character_id)
				VALUES (?, ?, ?)
			`, projectSlug, episodeSlug, p.CharacterID); err != nil {
				return err
			}
		}
	}

	// Sync audio_versions table
	if _, err := tx.Exec(`
		DELETE FROM audio_versions WHERE project_slug = ? AND episode_slug = ?
	`, projectSlug, episodeSlug); err != nil {
		return err
	}
	for _, av := range script.AudioVersions {
		var bpm sql.NullInt64
		if av.BPM != nil {
			bpm = sql.NullInt64{Int64: int64(*av.BPM), Valid: true}
		}
		var dur sql.NullFloat64
		if av.DurationSec != nil {
			dur = sql.NullFloat64{Float64: *av.DurationSec, Valid: true}
		}
		avCreated := av.CreatedAt
		if avCreated == "" {
			avCreated = updatedAt
		}
		if _, err := tx.Exec(`
			INSERT INTO audio_versions (
				project_slug, episode_slug, id, version, label, src,
				filename, style, bpm, note, duration_sec, created_at
			) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
		`,
			projectSlug, episodeSlug, av.ID, av.Version, av.Label, av.Src,
			av.Filename, av.Style, bpm, av.Note, dur, avCreated,
		); err != nil {
			return err
		}
	}

	return nil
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
	meta, err := s.readProjectMeta(in.ProjectSlug)
	if err != nil {
		return nil, nil, err
	}
	title := strings.TrimSpace(in.Title)
	if title == "" {
		return nil, nil, fmt.Errorf("episode title must not be empty: %w", ErrInvalid)
	}

	requestedSlug := strings.TrimSpace(in.Slug)
	var episodeSlug string
	if requestedSlug != "" {
		episodeSlug = Slugify(requestedSlug, "episode")
	} else {
		episodeSlug, err = s.uniqueEpisodeSlug(in.ProjectSlug, title, "episode")
		if err != nil {
			return nil, nil, err
		}
	}
	if !SlugRegexp.MatchString(episodeSlug) {
		return nil, nil, fmt.Errorf("invalid episode slug %q: %w", episodeSlug, ErrInvalid)
	}

	exists, err := s.episodeExists(in.ProjectSlug, episodeSlug)
	if err != nil {
		return nil, nil, err
	}
	if exists {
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
		cloned := s.cloneScriptWithAssets(srcScript, srcRef.ProjectSlug, srcRef.EpisodeSlug, in.ProjectSlug, episodeSlug, title, in.Theme)
		script = cloned
	} else {
		script = createStarterEpisodeScript(episodeSlug, title, theme, s.readProjectLinkedCharacters(in.ProjectSlug))
	}

	now := nowISO()
	tx, err := s.db.Begin()
	if err != nil {
		s.cleanupEpisodeMedia(in.ProjectSlug, episodeSlug)
		return nil, nil, err
	}
	if err := upsertEpisodeTx(tx, in.ProjectSlug, episodeSlug, script, now, now); err != nil {
		_ = tx.Rollback()
		s.cleanupEpisodeMedia(in.ProjectSlug, episodeSlug)
		return nil, nil, err
	}
	if err := tx.Commit(); err != nil {
		s.cleanupEpisodeMedia(in.ProjectSlug, episodeSlug)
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

// UpdateEpisode updates title and/or theme for an episode.
func (s *Store) UpdateEpisode(ref string, in UpdateEpisodeInput) (*model.EpisodeSummary, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	sum, err := s.readEpisodeSummary(resolved.ProjectSlug, resolved.EpisodeSlug)
	if err != nil {
		return nil, err
	}
	title := sum.Title
	theme := sum.Theme

	if in.Title != nil {
		trimmed := strings.TrimSpace(*in.Title)
		if trimmed == "" {
			return nil, fmt.Errorf("episode title must not be empty: %w", ErrInvalid)
		}
		title = trimmed
	}
	if in.Theme != nil {
		if *in.Theme != model.ThemeLight && *in.Theme != model.ThemeDark {
			return nil, fmt.Errorf("invalid theme %q (expected light or dark): %w", *in.Theme, ErrInvalid)
		}
		theme = *in.Theme
	}

	_, err = s.db.Exec(`
		UPDATE episodes
		SET title = ?, theme = ?, updated_at = ?
		WHERE project_slug = ? AND slug = ?
	`, title, string(theme), nowISO(), resolved.ProjectSlug, resolved.EpisodeSlug)
	if err != nil {
		return nil, err
	}
	return s.readEpisodeSummary(resolved.ProjectSlug, resolved.EpisodeSlug)
}

// DeleteEpisode removes the episode from SQLite and cleans up its flat media files.
func (s *Store) DeleteEpisode(ref string) (*EpisodeRef, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	if _, err := s.db.Exec(`
		DELETE FROM episodes WHERE project_slug = ? AND slug = ?
	`, resolved.ProjectSlug, resolved.EpisodeSlug); err != nil {
		return nil, err
	}
	s.cleanupEpisodeMedia(resolved.ProjectSlug, resolved.EpisodeSlug)
	return resolved, nil
}

func (s *Store) cleanupEpisodeMedia(projectSlug, episodeSlug string) {
	_ = os.Remove(s.RenderOutputPath(projectSlug, episodeSlug))
	prefix := episodeAssetPrefix(projectSlug, episodeSlug)
	for _, dir := range []string{s.AudioDir(), s.ImagesDir(), s.AvatarsDir()} {
		entries, err := os.ReadDir(dir)
		if err != nil {
			continue
		}
		for _, e := range entries {
			if !e.IsDir() && strings.HasPrefix(e.Name(), prefix) {
				_ = os.Remove(filepath.Join(dir, e.Name()))
			}
		}
	}
}

func (s *Store) cloneFlatAsset(oldRel, srcProj, srcEp, dstProj, dstEp string, copied map[string]string) string {
	if oldRel == "" || strings.HasPrefix(oldRel, "http") || strings.HasPrefix(oldRel, "/") || strings.HasPrefix(oldRel, "data:") {
		return oldRel
	}
	if mapped, ok := copied[oldRel]; ok {
		return mapped
	}

	parts := strings.SplitN(filepath.ToSlash(oldRel), "/", 2)
	if len(parts) != 2 {
		return oldRel
	}
	folder, baseName := parts[0], parts[1]
	srcPrefix := episodeAssetPrefix(srcProj, srcEp)
	dstPrefix := episodeAssetPrefix(dstProj, dstEp)

	// Only clone episode-owned assets (audio/, images/, or detached episode avatars)
	if folder == "avatars" && !strings.HasPrefix(baseName, srcPrefix) {
		return oldRel
	}
	if folder != "audio" && folder != "images" && folder != "avatars" {
		return oldRel
	}

	srcAbs := filepath.Join(s.StorageDir, filepath.FromSlash(oldRel))
	if !fileExists(srcAbs) {
		return oldRel
	}

	cleanTail := strings.TrimPrefix(baseName, srcPrefix)
	newName := dstPrefix + cleanTail
	newRel := folder + "/" + newName
	dstAbs := filepath.Join(s.StorageDir, filepath.FromSlash(newRel))
	if err := copyFile(srcAbs, dstAbs); err != nil {
		return oldRel
	}
	copied[oldRel] = newRel
	return newRel
}

func (s *Store) cloneScriptWithAssets(src *model.EpisodeScript, srcProj, srcEp, dstProj, dstEp, title string, themeOverride model.ThemeMode) *model.EpisodeScript {
	// Deep copy via JSON round-trip
	raw, _ := json.Marshal(src)
	var cloned model.EpisodeScript
	_ = json.Unmarshal(raw, &cloned)

	cloned.Slug = dstEp
	cloned.Title = title
	if themeOverride != "" {
		cloned.Theme = themeOverride
	}

	copied := make(map[string]string)
	if cloned.Audio != "" {
		cloned.Audio = s.cloneFlatAsset(cloned.Audio, srcProj, srcEp, dstProj, dstEp, copied)
	}
	for i := range cloned.AudioVersions {
		cloned.AudioVersions[i].Src = s.cloneFlatAsset(cloned.AudioVersions[i].Src, srcProj, srcEp, dstProj, dstEp, copied)
	}
	for i := range cloned.Scenes {
		for j := range cloned.Scenes[i].Messages {
			if cloned.Scenes[i].Messages[j].Src != "" {
				cloned.Scenes[i].Messages[j].Src = s.cloneFlatAsset(cloned.Scenes[i].Messages[j].Src, srcProj, srcEp, dstProj, dstEp, copied)
			}
		}
	}
	for k, p := range cloned.Participants {
		if p.Avatar != "" {
			p.Avatar = s.cloneFlatAsset(p.Avatar, srcProj, srcEp, dstProj, dstEp, copied)
			cloned.Participants[k] = p
		}
	}
	return &cloned
}

// GetScript reads the full EpisodeScript for an episode from SQLite.
func (s *Store) GetScript(ref string) (*model.EpisodeScript, error) {
	resolved, err := s.ResolveEpisode(ref)
	if err != nil {
		return nil, err
	}
	return s.getScriptByKeys(resolved.ProjectSlug, resolved.EpisodeSlug)
}

func (s *Store) getScriptByKeys(projectSlug, episodeSlug string) (*model.EpisodeScript, error) {
	var script model.EpisodeScript
	var theme string
	var soundEffects sql.NullInt64
	var musicPromptRaw, participantsRaw, scenesRaw, effectsRaw, lyricsRaw, extrasRaw string

	err := s.db.QueryRow(`
		SELECT slug, title, theme, fps, width, height, duration_sec,
		       audio, active_audio_version_id, sound_effects,
		       music_prompt_json, participants_json, scenes_json, effects_json, lyrics_json,
		       extras_json
		FROM episodes
		WHERE project_slug = ? AND slug = ?
	`, projectSlug, episodeSlug).Scan(
		&script.Slug, &script.Title, &theme, &script.FPS, &script.Width, &script.Height, &script.DurationSec,
		&script.Audio, &script.ActiveAudioVersionID, &soundEffects,
		&musicPromptRaw, &participantsRaw, &scenesRaw, &effectsRaw, &lyricsRaw,
		&extrasRaw,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}

	if theme == string(model.ThemeDark) {
		script.Theme = model.ThemeDark
	} else {
		script.Theme = model.ThemeLight
	}
	if soundEffects.Valid {
		v := soundEffects.Int64 != 0
		script.SoundEffects = &v
	}
	if strings.TrimSpace(extrasRaw) != "" {
		var ex episodeExtras
		if err := json.Unmarshal([]byte(extrasRaw), &ex); err != nil {
			return nil, fmt.Errorf("unmarshal extras_json: %w", err)
		}
		script.StageMode = ex.StageMode
		script.ShowLyricsInStrip = ex.ShowLyricsInStrip
		script.StripWallpaper = ex.StripWallpaper
		script.StripWallpaperSrc = ex.StripWallpaperSrc
		script.LyricPosition = ex.LyricPosition
	}

	if strings.TrimSpace(musicPromptRaw) != "" {
		var mp model.MusicPromptConfig
		if err := json.Unmarshal([]byte(musicPromptRaw), &mp); err != nil {
			return nil, fmt.Errorf("unmarshal music_prompt_json: %w", err)
		}
		script.MusicPrompt = &mp
	}
	if err := json.Unmarshal([]byte(participantsRaw), &script.Participants); err != nil {
		return nil, fmt.Errorf("unmarshal participants_json: %w", err)
	}
	if script.Participants == nil {
		script.Participants = map[string]model.Participant{}
	}
	if err := json.Unmarshal([]byte(scenesRaw), &script.Scenes); err != nil {
		return nil, fmt.Errorf("unmarshal scenes_json: %w", err)
	}
	if script.Scenes == nil {
		script.Scenes = []model.ChatScene{}
	}
	if strings.TrimSpace(effectsRaw) != "" && strings.TrimSpace(effectsRaw) != "[]" {
		if err := json.Unmarshal([]byte(effectsRaw), &script.Effects); err != nil {
			return nil, fmt.Errorf("unmarshal effects_json: %w", err)
		}
	}
	if err := json.Unmarshal([]byte(lyricsRaw), &script.Lyrics); err != nil {
		return nil, fmt.Errorf("unmarshal lyrics_json: %w", err)
	}
	if script.Lyrics == nil {
		script.Lyrics = []model.LyricLine{}
	}

	rows, err := s.db.Query(`
		SELECT id, version, label, src, filename, style, bpm, note, duration_sec, created_at
		FROM audio_versions
		WHERE project_slug = ? AND episode_slug = ?
		ORDER BY version ASC, created_at ASC
	`, projectSlug, episodeSlug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	var versions []model.AudioVersion
	for rows.Next() {
		var av model.AudioVersion
		var bpm sql.NullInt64
		var dur sql.NullFloat64
		if err := rows.Scan(
			&av.ID, &av.Version, &av.Label, &av.Src,
			&av.Filename, &av.Style, &bpm, &av.Note, &dur, &av.CreatedAt,
		); err != nil {
			return nil, err
		}
		if bpm.Valid {
			v := int(bpm.Int64)
			av.BPM = &v
		}
		if dur.Valid {
			v := dur.Float64
			av.DurationSec = &v
		}
		versions = append(versions, av)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	if len(versions) > 0 {
		script.AudioVersions = versions
	}

	return &script, nil
}

// SetScript writes an episode's full script to SQLite, preserving the canonical episode slug.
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

	now := nowISO()
	tx, err := s.db.Begin()
	if err != nil {
		return nil, nil, err
	}
	if err := upsertEpisodeTx(tx, resolved.ProjectSlug, resolved.EpisodeSlug, script, "", now); err != nil {
		_ = tx.Rollback()
		return nil, nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, nil, err
	}

	summary, err := s.readEpisodeSummary(resolved.ProjectSlug, resolved.EpisodeSlug)
	if err != nil {
		return nil, nil, err
	}
	return summary, nil, nil
}

// SaveEpisodeAudioBytes saves uploaded audio bytes to storage/audio/ and returns the storage-relative src path.
func (s *Store) SaveEpisodeAudioBytes(projectSlug, episodeSlug, ext string, version int, data []byte) (string, error) {
	exists, err := s.episodeExists(projectSlug, episodeSlug)
	if err != nil {
		return "", err
	}
	if !exists {
		return "", fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	ext = strings.TrimPrefix(strings.ToLower(ext), ".")
	if !allowedAudioExts[ext] {
		return "", fmt.Errorf("unsupported audio format %q: %w", ext, ErrInvalid)
	}
	if len(data) == 0 {
		return "", fmt.Errorf("audio file is empty: %w", ErrInvalid)
	}
	if len(data) > maxAudioBytes {
		return "", fmt.Errorf("audio file exceeds 100MB limit: %w", ErrInvalid)
	}
	if version <= 0 {
		version = 1
	}

	if err := os.MkdirAll(s.AudioDir(), 0o755); err != nil {
		return "", err
	}
	shortID := randomHex(3)
	storedFilename := fmt.Sprintf("%smusic-v%d-%s.%s", episodeAssetPrefix(projectSlug, episodeSlug), version, shortID, ext)
	if err := os.WriteFile(filepath.Join(s.AudioDir(), storedFilename), data, 0o644); err != nil {
		return "", err
	}
	return "audio/" + storedFilename, nil
}

// DeleteEpisodeAudioFile safely deletes an audio file under storage/audio/.
func (s *Store) DeleteEpisodeAudioFile(projectSlug, episodeSlug, src string) error {
	exists, err := s.episodeExists(projectSlug, episodeSlug)
	if err != nil {
		return err
	}
	if !exists {
		return fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	src = strings.TrimSpace(src)
	if src == "" {
		return fmt.Errorf("missing audio path: %w", ErrInvalid)
	}
	audioDirAbs, err := filepath.Abs(s.AudioDir())
	if err != nil {
		return err
	}
	targetAbs, err := filepath.Abs(filepath.Join(s.StorageDir, filepath.FromSlash(src)))
	if err != nil {
		return err
	}
	if !strings.HasPrefix(targetAbs, audioDirAbs+string(filepath.Separator)) {
		return fmt.Errorf("invalid audio file path %q: %w", src, ErrInvalid)
	}
	_ = os.Remove(targetAbs)
	return nil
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

// AddAudio copies an audio file into episode assets/ and appends an AudioVersion in SQLite.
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
	storedFilename := fmt.Sprintf("%smusic-v%d-%s.%s", episodeAssetPrefix(resolved.ProjectSlug, resolved.EpisodeSlug), nextVersion, shortID, ext)
	dst := filepath.Join(s.AudioDir(), storedFilename)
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
		Src:         "audio/" + storedFilename,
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

	if _, _, err := s.SetScript(resolved.String(), script, false); err != nil {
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

	if _, _, err := s.SetScript(resolved.String(), script, false); err != nil {
		return nil, err
	}
	return script, nil
}

// DeleteAudio removes an AudioVersion from SQLite and deletes its underlying file in assets/.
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

	if _, _, err := s.SetScript(resolved.String(), script, false); err != nil {
		return nil, err
	}

	if target.Src != "" {
		_ = s.DeleteEpisodeAudioFile(resolved.ProjectSlug, resolved.EpisodeSlug, target.Src)
	}
	return &target, nil
}

// AddAudioBytesInput specifies parameters for atomically saving uploaded audio bytes and appending an AudioVersion.
type AddAudioBytesInput struct {
	Data         []byte
	Ext          string
	Filename     string
	Label        string
	Style        string
	BPM          *int
	Note         string
	DurationSec  *float64
	ActivateMode string // "auto" (default: activate only when episode has no audio), "always", "never"
}

// EpisodeAudioState summarizes an episode's audio track selection and versions.
type EpisodeAudioState struct {
	Audio                string               `json:"audio"`
	ActiveAudioVersionID string               `json:"activeAudioVersionId"`
	AudioVersions        []model.AudioVersion `json:"audioVersions"`
}

// GetEpisodeAudioState returns only the audio selection and audio_versions for an episode.
func (s *Store) GetEpisodeAudioState(projectSlug, episodeSlug string) (*EpisodeAudioState, error) {
	var state EpisodeAudioState
	err := s.db.QueryRow(`
		SELECT audio, active_audio_version_id
		FROM episodes
		WHERE project_slug = ? AND slug = ?
	`, projectSlug, episodeSlug).Scan(&state.Audio, &state.ActiveAudioVersionID)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}

	rows, err := s.db.Query(`
		SELECT id, version, label, src, filename, style, bpm, note, duration_sec, created_at
		FROM audio_versions
		WHERE project_slug = ? AND episode_slug = ?
		ORDER BY version ASC, created_at ASC
	`, projectSlug, episodeSlug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	versions := make([]model.AudioVersion, 0)
	for rows.Next() {
		var av model.AudioVersion
		var bpm sql.NullInt64
		var dur sql.NullFloat64
		if err := rows.Scan(
			&av.ID, &av.Version, &av.Label, &av.Src,
			&av.Filename, &av.Style, &bpm, &av.Note, &dur, &av.CreatedAt,
		); err != nil {
			return nil, err
		}
		if bpm.Valid {
			v := int(bpm.Int64)
			av.BPM = &v
		}
		if dur.Valid {
			v := dur.Float64
			av.DurationSec = &v
		}
		versions = append(versions, av)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	state.AudioVersions = versions
	return &state, nil
}

// AddAudioBytes atomically saves uploaded audio bytes to storage/audio/ and appends a row to audio_versions
// without touching scenes_json, lyrics_json, or music_prompt_json.
func (s *Store) AddAudioBytes(projectSlug, episodeSlug string, in AddAudioBytesInput) (*model.AudioVersion, bool, *EpisodeAudioState, error) {
	ext := strings.TrimPrefix(strings.ToLower(strings.TrimSpace(in.Ext)), ".")
	if !allowedAudioExts[ext] {
		return nil, false, nil, fmt.Errorf("unsupported audio format %q: %w", ext, ErrInvalid)
	}
	if len(in.Data) == 0 {
		return nil, false, nil, fmt.Errorf("audio file is empty: %w", ErrInvalid)
	}
	if len(in.Data) > maxAudioBytes {
		return nil, false, nil, fmt.Errorf("audio file exceeds 100MB limit: %w", ErrInvalid)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, false, nil, err
	}

	var currentAudio, currentActiveID, musicPromptRaw string
	err = tx.QueryRow(`
		SELECT audio, active_audio_version_id, music_prompt_json
		FROM episodes
		WHERE project_slug = ? AND slug = ?
	`, projectSlug, episodeSlug).Scan(&currentAudio, &currentActiveID, &musicPromptRaw)
	if errors.Is(err, sql.ErrNoRows) {
		_ = tx.Rollback()
		return nil, false, nil, fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	if err != nil {
		_ = tx.Rollback()
		return nil, false, nil, err
	}

	var maxVersion int
	if err := tx.QueryRow(`
		SELECT COALESCE(MAX(version), 0)
		FROM audio_versions
		WHERE project_slug = ? AND episode_slug = ?
	`, projectSlug, episodeSlug).Scan(&maxVersion); err != nil {
		_ = tx.Rollback()
		return nil, false, nil, err
	}

	nextVersion := maxVersion + 1
	shortID := randomHex(3)
	storedFilename := fmt.Sprintf("%smusic-v%d-%s.%s", episodeAssetPrefix(projectSlug, episodeSlug), nextVersion, shortID, ext)
	if err := os.MkdirAll(s.AudioDir(), 0o755); err != nil {
		_ = tx.Rollback()
		return nil, false, nil, err
	}
	dst := filepath.Join(s.AudioDir(), storedFilename)
	if err := os.WriteFile(dst, in.Data, 0o644); err != nil {
		_ = tx.Rollback()
		return nil, false, nil, err
	}

	var mp *model.MusicPromptConfig
	if strings.TrimSpace(musicPromptRaw) != "" {
		var parsed model.MusicPromptConfig
		if err := json.Unmarshal([]byte(musicPromptRaw), &parsed); err == nil {
			mp = &parsed
		}
	}

	style := strings.TrimSpace(in.Style)
	bpm := in.BPM
	if mp != nil {
		if style == "" {
			style = mp.Style
		}
		if bpm == nil {
			bpm = mp.BPM
		}
	}

	label := strings.TrimSpace(in.Label)
	if label == "" {
		label = fmt.Sprintf("V%d", nextVersion)
		if style != "" {
			label = fmt.Sprintf("V%d · %s", nextVersion, style)
		}
	}

	filename := strings.TrimSpace(in.Filename)
	if filename == "" {
		filename = storedFilename
	}

	now := nowISO()
	av := model.AudioVersion{
		ID:          fmt.Sprintf("v%d-%s", nextVersion, shortID),
		Version:     nextVersion,
		Label:       label,
		Src:         "audio/" + storedFilename,
		Filename:    filename,
		Style:       style,
		BPM:         bpm,
		Note:        strings.TrimSpace(in.Note),
		DurationSec: in.DurationSec,
		CreatedAt:   now,
	}

	var bpmNull sql.NullInt64
	if av.BPM != nil {
		bpmNull = sql.NullInt64{Int64: int64(*av.BPM), Valid: true}
	}
	var durNull sql.NullFloat64
	if av.DurationSec != nil {
		durNull = sql.NullFloat64{Float64: *av.DurationSec, Valid: true}
	}

	if _, err := tx.Exec(`
		INSERT INTO audio_versions (
			project_slug, episode_slug, id, version, label, src,
			filename, style, bpm, note, duration_sec, created_at
		) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
	`,
		projectSlug, episodeSlug, av.ID, av.Version, av.Label, av.Src,
		av.Filename, av.Style, bpmNull, av.Note, durNull, av.CreatedAt,
	); err != nil {
		_ = tx.Rollback()
		_ = os.Remove(dst)
		return nil, false, nil, err
	}

	mode := strings.ToLower(strings.TrimSpace(in.ActivateMode))
	shouldActivate := false
	switch mode {
	case "always":
		shouldActivate = true
	case "never":
		shouldActivate = false
	default: // "auto"
		shouldActivate = strings.TrimSpace(currentAudio) == "" && strings.TrimSpace(currentActiveID) == ""
	}

	if shouldActivate {
		if _, err := tx.Exec(`
			UPDATE episodes
			SET audio = ?, active_audio_version_id = ?, updated_at = ?
			WHERE project_slug = ? AND slug = ?
		`, av.Src, av.ID, now, projectSlug, episodeSlug); err != nil {
			_ = tx.Rollback()
			_ = os.Remove(dst)
			return nil, false, nil, err
		}
	} else {
		if _, err := tx.Exec(`
			UPDATE episodes
			SET updated_at = ?
			WHERE project_slug = ? AND slug = ?
		`, now, projectSlug, episodeSlug); err != nil {
			_ = tx.Rollback()
			_ = os.Remove(dst)
			return nil, false, nil, err
		}
	}

	if err := tx.Commit(); err != nil {
		_ = os.Remove(dst)
		return nil, false, nil, err
	}

	state, err := s.GetEpisodeAudioState(projectSlug, episodeSlug)
	if err != nil {
		return &av, shouldActivate, nil, nil
	}
	return &av, shouldActivate, state, nil
}

// UpdateEpisodeMusicPrompt atomically updates only music_prompt_json for an episode.
func (s *Store) UpdateEpisodeMusicPrompt(projectSlug, episodeSlug string, mp *model.MusicPromptConfig) error {
	exists, err := s.episodeExists(projectSlug, episodeSlug)
	if err != nil {
		return err
	}
	if !exists {
		return fmt.Errorf("episode %s/%s: %w", projectSlug, episodeSlug, ErrNotFound)
	}
	raw := ""
	if mp != nil {
		b, err := json.Marshal(mp)
		if err != nil {
			return err
		}
		raw = string(b)
	}
	_, err = s.db.Exec(`
		UPDATE episodes
		SET music_prompt_json = ?, updated_at = ?
		WHERE project_slug = ? AND slug = ?
	`, raw, nowISO(), projectSlug, episodeSlug)
	return err
}
