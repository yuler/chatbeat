package store

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"sort"

	"chatbeat/cli/internal/model"
)

// LegacyMigrationResult summarizes what was imported from legacy JSON files.
type LegacyMigrationResult struct {
	CharactersImported int      `json:"charactersImported"`
	ProjectsImported   int      `json:"projectsImported"`
	EpisodesImported   int      `json:"episodesImported"`
	RemovedFiles       []string `json:"removedFiles"`
}

func (s *Store) hasLegacyJSON() bool {
	if fileExists(s.CharactersFile()) {
		return true
	}
	entries, err := os.ReadDir(s.ProjectsDir())
	if err != nil {
		return false
	}
	for _, pe := range entries {
		if !pe.IsDir() {
			continue
		}
		if fileExists(filepath.Join(s.ProjectDir(pe.Name()), "project.json")) {
			return true
		}
		epEntries, err := os.ReadDir(s.EpisodesDir(pe.Name()))
		if err != nil {
			continue
		}
		for _, ee := range epEntries {
			if ee.IsDir() && fileExists(s.ScriptPath(pe.Name(), ee.Name())) {
				return true
			}
		}
	}
	return false
}

// MigrateFromLegacyJSON reads storage/characters/characters.json,
// storage/projects/<proj>/project.json, and storage/projects/<proj>/episodes/<ep>/script.json
// and imports them into SQLite in a single transaction. If deleteLegacy is true,
// the imported legacy JSON files are removed after the transaction commits.
func (s *Store) MigrateFromLegacyJSON(deleteLegacy bool) (*LegacyMigrationResult, error) {
	res := &LegacyMigrationResult{
		RemovedFiles: []string{},
	}
	var filesToRemove []string

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}

	// 1. Import global characters
	validChars := make(map[string]bool)
	if fileExists(s.CharactersFile()) {
		data, err := os.ReadFile(s.CharactersFile())
		if err != nil {
			_ = tx.Rollback()
			return nil, fmt.Errorf("read %s: %w", s.CharactersFile(), err)
		}
		var chars []model.Character
		if err := json.Unmarshal(data, &chars); err != nil {
			_ = tx.Rollback()
			return nil, fmt.Errorf("parse %s: %w", s.CharactersFile(), err)
		}
		now := nowISO()
		for _, c := range chars {
			if c.ID == "" {
				continue
			}
			created := c.CreatedAt
			if created == "" {
				created = now
			}
			updated := c.UpdatedAt
			if updated == "" {
				updated = created
			}
			if _, err := tx.Exec(`
				INSERT INTO characters (id, nickname, avatar, avatar_color, avatar_text, bio, is_self, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
				ON CONFLICT(id) DO UPDATE SET
					nickname = excluded.nickname,
					avatar = excluded.avatar,
					avatar_color = excluded.avatar_color,
					avatar_text = excluded.avatar_text,
					bio = excluded.bio,
					is_self = excluded.is_self,
					updated_at = excluded.updated_at
			`, c.ID, c.Nickname, c.Avatar, c.AvatarColor, c.AvatarText, c.Bio, boolToInt(c.IsSelf), created, updated); err != nil {
				_ = tx.Rollback()
				return nil, fmt.Errorf("insert character %s: %w", c.ID, err)
			}
			validChars[c.ID] = true
			res.CharactersImported++
		}
		filesToRemove = append(filesToRemove, s.CharactersFile())
	} else {
		// Load already-existing character IDs in case migrate is run incrementally
		if rows, err := tx.Query(`SELECT id FROM characters`); err == nil {
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					validChars[id] = true
				}
			}
			rows.Close()
		}
	}

	// 2. Import projects and episodes
	projEntries, err := os.ReadDir(s.ProjectsDir())
	if err == nil {
		for _, pe := range projEntries {
			if !pe.IsDir() {
				continue
			}
			projectSlug := pe.Name()
			projectDir := s.ProjectDir(projectSlug)
			metaPath := filepath.Join(projectDir, "project.json")

			info, _ := os.Stat(projectDir)
			mtime := nowISO()
			if info != nil {
				mtime = info.ModTime().UTC().Format("2006-01-02T15:04:05.000Z")
			}

			meta := model.ProjectMeta{
				Slug:        projectSlug,
				Name:        projectSlug,
				WechatTheme: model.ThemeLight,
				CreatedAt:   mtime,
				UpdatedAt:   mtime,
			}

			hasMeta := fileExists(metaPath)
			if hasMeta {
				data, err := os.ReadFile(metaPath)
				if err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("read %s: %w", metaPath, err)
				}
				var parsed model.ProjectMeta
				if err := json.Unmarshal(data, &parsed); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("parse %s: %w", metaPath, err)
				}
				if stat, err := os.Stat(metaPath); err == nil {
					mtime = stat.ModTime().UTC().Format("2006-01-02T15:04:05.000Z")
				}
				if parsed.Name != "" {
					meta.Name = parsed.Name
				}
				meta.Description = parsed.Description
				if parsed.WechatTheme == model.ThemeDark {
					meta.WechatTheme = model.ThemeDark
				}
				meta.CharacterIDs = parsed.CharacterIDs
				if parsed.CreatedAt != "" {
					meta.CreatedAt = parsed.CreatedAt
				} else {
					meta.CreatedAt = mtime
				}
				if parsed.UpdatedAt != "" {
					meta.UpdatedAt = parsed.UpdatedAt
				} else {
					meta.UpdatedAt = mtime
				}
				filesToRemove = append(filesToRemove, metaPath)
			}

			// Skip empty directories that have neither project.json nor any script.json
			epEntries, _ := os.ReadDir(s.EpisodesDir(projectSlug))
			var scriptFiles []struct {
				slug string
				path string
			}
			for _, ee := range epEntries {
				if !ee.IsDir() {
					continue
				}
				sp := s.ScriptPath(projectSlug, ee.Name())
				if fileExists(sp) {
					scriptFiles = append(scriptFiles, struct {
						slug string
						path string
					}{slug: ee.Name(), path: sp})
				}
			}
			if !hasMeta && len(scriptFiles) == 0 {
				continue
			}

			if _, err := tx.Exec(`
				INSERT INTO projects (slug, name, description, wechat_theme, created_at, updated_at)
				VALUES (?, ?, ?, ?, ?, ?)
				ON CONFLICT(slug) DO UPDATE SET
					name = excluded.name,
					description = excluded.description,
					wechat_theme = excluded.wechat_theme,
					updated_at = excluded.updated_at
			`, meta.Slug, meta.Name, meta.Description, string(meta.WechatTheme), meta.CreatedAt, meta.UpdatedAt); err != nil {
				_ = tx.Rollback()
				return nil, fmt.Errorf("insert project %s: %w", meta.Slug, err)
			}
			res.ProjectsImported++

			if _, err := tx.Exec(`DELETE FROM project_characters WHERE project_slug = ?`, meta.Slug); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
			seenCID := make(map[string]bool)
			pos := 0
			for _, cid := range meta.CharacterIDs {
				if validChars[cid] && !seenCID[cid] {
					seenCID[cid] = true
					if _, err := tx.Exec(`
						INSERT INTO project_characters (project_slug, character_id, position)
						VALUES (?, ?, ?)
					`, meta.Slug, cid, pos); err != nil {
						_ = tx.Rollback()
						return nil, err
					}
					pos++
				}
			}

			for _, sf := range scriptFiles {
				data, err := os.ReadFile(sf.path)
				if err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("read %s: %w", sf.path, err)
				}
				var script model.EpisodeScript
				if err := json.Unmarshal(data, &script); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("parse %s: %w", sf.path, err)
				}
				epTime := nowISO()
				if stat, err := os.Stat(sf.path); err == nil {
					epTime = stat.ModTime().UTC().Format("2006-01-02T15:04:05.000Z")
				}
				if err := upsertEpisodeTx(tx, projectSlug, sf.slug, &script, epTime, epTime); err != nil {
					_ = tx.Rollback()
					return nil, fmt.Errorf("insert episode %s/%s: %w", projectSlug, sf.slug, err)
				}
				res.EpisodesImported++
				filesToRemove = append(filesToRemove, sf.path)
			}
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	if deleteLegacy {
		for _, f := range filesToRemove {
			if err := os.Remove(f); err == nil {
				res.RemovedFiles = append(res.RemovedFiles, f)
			}
		}
	}

	return res, nil
}

// Snapshot is a portable JSON export of the entire SQLite database.
type Snapshot struct {
	Version    int               `json:"version"`
	ExportedAt string            `json:"exportedAt"`
	Characters []model.Character `json:"characters"`
	Projects   []ProjectSnapshot `json:"projects"`
}

// ProjectSnapshot bundles a project's metadata with all of its full EpisodeScripts.
type ProjectSnapshot struct {
	model.ProjectMeta
	Episodes []EpisodeSnapshot `json:"episodes"`
}

// EpisodeSnapshot stores one episode's timestamps and full script.
type EpisodeSnapshot struct {
	CreatedAt string              `json:"createdAt"`
	UpdatedAt string              `json:"updatedAt"`
	Script    model.EpisodeScript `json:"script"`
}

// ExportSnapshot exports all characters, projects, and episode scripts into a portable Snapshot.
func (s *Store) ExportSnapshot() (*Snapshot, error) {
	chars := s.readGlobalCharacters()
	projects, err := s.ListProjects()
	if err != nil {
		return nil, err
	}

	projSnaps := make([]ProjectSnapshot, 0, len(projects))
	for _, p := range projects {
		epSnaps := make([]EpisodeSnapshot, 0, len(p.Episodes))
		for _, ep := range p.Episodes {
			script, err := s.getScriptByKeys(p.Slug, ep.Slug)
			if err != nil {
				return nil, err
			}
			var createdAt, updatedAt string
			_ = s.db.QueryRow(`
				SELECT created_at, updated_at FROM episodes WHERE project_slug = ? AND slug = ?
			`, p.Slug, ep.Slug).Scan(&createdAt, &updatedAt)
			epSnaps = append(epSnaps, EpisodeSnapshot{
				CreatedAt: createdAt,
				UpdatedAt: updatedAt,
				Script:    *script,
			})
		}
		sort.Slice(epSnaps, func(i, j int) bool {
			return epSnaps[i].Script.Slug < epSnaps[j].Script.Slug
		})
		projSnaps = append(projSnaps, ProjectSnapshot{
			ProjectMeta: p.ProjectMeta,
			Episodes:    epSnaps,
		})
	}

	return &Snapshot{
		Version:    1,
		ExportedAt: nowISO(),
		Characters: chars,
		Projects:   projSnaps,
	}, nil
}

// ImportSnapshot imports a Snapshot into SQLite. If replace is true, existing records are cleared first.
func (s *Store) ImportSnapshot(snap *Snapshot, replace bool) (*LegacyMigrationResult, error) {
	if snap == nil {
		return nil, fmt.Errorf("snapshot is nil: %w", ErrInvalid)
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}

	if replace {
		for _, tbl := range []string{"audio_versions", "episode_characters", "episodes", "project_characters", "projects", "characters"} {
			if _, err := tx.Exec(`DELETE FROM ` + tbl); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
		}
	}

	res := &LegacyMigrationResult{RemovedFiles: []string{}}
	now := nowISO()
	validChars := make(map[string]bool)

	for _, c := range snap.Characters {
		if c.ID == "" {
			continue
		}
		created := c.CreatedAt
		if created == "" {
			created = now
		}
		updated := c.UpdatedAt
		if updated == "" {
			updated = created
		}
		if _, err := tx.Exec(`
			INSERT INTO characters (id, nickname, avatar, avatar_color, avatar_text, bio, is_self, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
			ON CONFLICT(id) DO UPDATE SET
				nickname = excluded.nickname,
				avatar = excluded.avatar,
				avatar_color = excluded.avatar_color,
				avatar_text = excluded.avatar_text,
				bio = excluded.bio,
				is_self = excluded.is_self,
				updated_at = excluded.updated_at
		`, c.ID, c.Nickname, c.Avatar, c.AvatarColor, c.AvatarText, c.Bio, boolToInt(c.IsSelf), created, updated); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		validChars[c.ID] = true
		res.CharactersImported++
	}

	if !replace {
		if rows, err := tx.Query(`SELECT id FROM characters`); err == nil {
			for rows.Next() {
				var id string
				if rows.Scan(&id) == nil {
					validChars[id] = true
				}
			}
			rows.Close()
		}
	}

	for _, p := range snap.Projects {
		if p.Slug == "" {
			continue
		}
		created := p.CreatedAt
		if created == "" {
			created = now
		}
		updated := p.UpdatedAt
		if updated == "" {
			updated = created
		}
		theme := string(model.ThemeLight)
		if p.WechatTheme == model.ThemeDark {
			theme = string(model.ThemeDark)
		}
		if _, err := tx.Exec(`
			INSERT INTO projects (slug, name, description, wechat_theme, created_at, updated_at)
			VALUES (?, ?, ?, ?, ?, ?)
			ON CONFLICT(slug) DO UPDATE SET
				name = excluded.name,
				description = excluded.description,
				wechat_theme = excluded.wechat_theme,
				updated_at = excluded.updated_at
		`, p.Slug, p.Name, p.Description, theme, created, updated); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		res.ProjectsImported++

		if _, err := tx.Exec(`DELETE FROM project_characters WHERE project_slug = ?`, p.Slug); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
		pos := 0
		seen := make(map[string]bool)
		for _, cid := range p.CharacterIDs {
			if validChars[cid] && !seen[cid] {
				seen[cid] = true
				if _, err := tx.Exec(`
					INSERT INTO project_characters (project_slug, character_id, position)
					VALUES (?, ?, ?)
				`, p.Slug, cid, pos); err != nil {
					_ = tx.Rollback()
					return nil, err
				}
				pos++
			}
		}

		for _, ep := range p.Episodes {
			epSlug := ep.Script.Slug
			if epSlug == "" {
				continue
			}
			epCreated := ep.CreatedAt
			if epCreated == "" {
				epCreated = now
			}
			epUpdated := ep.UpdatedAt
			if epUpdated == "" {
				epUpdated = epCreated
			}
			scriptCopy := ep.Script
			if err := upsertEpisodeTx(tx, p.Slug, epSlug, &scriptCopy, epCreated, epUpdated); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
			res.EpisodesImported++
		}
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}
	return res, nil
}
