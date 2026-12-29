package store

import (
	"database/sql"
	"errors"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"chatbeat/cli/internal/model"
)

func (s *Store) projectExists(projectSlug string) (bool, error) {
	var exists int
	err := s.db.QueryRow(`SELECT 1 FROM projects WHERE slug = ?`, projectSlug).Scan(&exists)
	if errors.Is(err, sql.ErrNoRows) {
		return false, nil
	}
	if err != nil {
		return false, err
	}
	return true, nil
}

func (s *Store) uniqueProjectSlug(base, fallback string) (string, error) {
	clean := Slugify(base, fallback)
	exists, err := s.projectExists(clean)
	if err != nil {
		return "", err
	}
	if !exists {
		return clean, nil
	}
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s-%d", clean, i)
		exists, err := s.projectExists(candidate)
		if err != nil {
			return "", err
		}
		if !exists {
			return candidate, nil
		}
	}
}

func (s *Store) readProjectMeta(projectSlug string) (*model.ProjectMeta, error) {
	var meta model.ProjectMeta
	var theme string
	err := s.db.QueryRow(`
		SELECT slug, name, description, wechat_theme, created_at, updated_at
		FROM projects
		WHERE slug = ?
	`, projectSlug).Scan(
		&meta.Slug,
		&meta.Name,
		&meta.Description,
		&theme,
		&meta.CreatedAt,
		&meta.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("project %q: %w", projectSlug, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}
	if theme == string(model.ThemeDark) {
		meta.WechatTheme = model.ThemeDark
	} else {
		meta.WechatTheme = model.ThemeLight
	}

	rows, err := s.db.Query(`
		SELECT character_id
		FROM project_characters
		WHERE project_slug = ?
		ORDER BY position ASC, character_id ASC
	`, projectSlug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	charIDs := make([]string, 0)
	for rows.Next() {
		var cid string
		if err := rows.Scan(&cid); err != nil {
			return nil, err
		}
		charIDs = append(charIDs, cid)
	}
	if err := rows.Err(); err != nil {
		return nil, err
	}
	meta.CharacterIDs = charIDs
	return &meta, nil
}

// GetProject returns a project with its episodes and linked character count.
func (s *Store) GetProject(projectSlug string) (*model.ProjectWithEpisodes, error) {
	meta, err := s.readProjectMeta(projectSlug)
	if err != nil {
		return nil, err
	}

	episodes, err := s.listEpisodesForProject(projectSlug)
	if err != nil {
		return nil, err
	}

	return &model.ProjectWithEpisodes{
		ProjectMeta:    *meta,
		Episodes:       episodes,
		CharacterCount: len(meta.CharacterIDs),
	}, nil
}

func (s *Store) listEpisodesForProject(projectSlug string) ([]model.EpisodeSummary, error) {
	rows, err := s.db.Query(`
		SELECT slug, title, theme, duration_sec, scene_count, updated_at
		FROM episodes
		WHERE project_slug = ?
		ORDER BY slug ASC
	`, projectSlug)
	if err != nil {
		return nil, err
	}
	defer rows.Close()

	episodes := make([]model.EpisodeSummary, 0)
	for rows.Next() {
		var sum model.EpisodeSummary
		var theme string
		if err := rows.Scan(&sum.Slug, &sum.Title, &theme, &sum.DurationSec, &sum.SceneCount, &sum.UpdatedAt); err != nil {
			return nil, err
		}
		sum.ProjectSlug = projectSlug
		if theme == string(model.ThemeDark) {
			sum.Theme = model.ThemeDark
		} else {
			sum.Theme = model.ThemeLight
		}
		sum.HasVideo = fileExists(filepath.Join(s.EpisodeDir(projectSlug, sum.Slug), "out.mp4"))
		episodes = append(episodes, sum)
	}
	return episodes, rows.Err()
}

// ListProjects returns all projects sorted by createdAt ascending.
func (s *Store) ListProjects() ([]model.ProjectWithEpisodes, error) {
	rows, err := s.db.Query(`
		SELECT slug
		FROM projects
		ORDER BY created_at ASC, slug ASC
	`)
	if err != nil {
		return nil, err
	}
	var slugs []string
	for rows.Next() {
		var slug string
		if err := rows.Scan(&slug); err != nil {
			rows.Close()
			return nil, err
		}
		slugs = append(slugs, slug)
	}
	if err := rows.Err(); err != nil {
		rows.Close()
		return nil, err
	}
	rows.Close()

	projects := make([]model.ProjectWithEpisodes, 0, len(slugs))
	for _, slug := range slugs {
		proj, err := s.GetProject(slug)
		if err != nil {
			return nil, err
		}
		projects = append(projects, *proj)
	}
	return projects, nil
}

// CreateProjectInput specifies parameters for CreateProject.
type CreateProjectInput struct {
	Name        string
	Slug        string
	Description string
	WechatTheme model.ThemeMode
}

// CreateProject creates a new project record in SQLite and prepares its episodes directory.
func (s *Store) CreateProject(in CreateProjectInput) (*model.ProjectWithEpisodes, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("project name must not be empty: %w", ErrInvalid)
	}

	requestedSlug := strings.TrimSpace(in.Slug)
	var projectSlug string
	var err error
	if requestedSlug != "" {
		projectSlug = Slugify(requestedSlug, "project")
	} else {
		projectSlug, err = s.uniqueProjectSlug(name, "project")
		if err != nil {
			return nil, err
		}
	}
	if !SlugRegexp.MatchString(projectSlug) {
		return nil, fmt.Errorf("invalid project slug %q: %w", projectSlug, ErrInvalid)
	}

	exists, err := s.projectExists(projectSlug)
	if err != nil {
		return nil, err
	}
	if exists {
		return nil, fmt.Errorf("project %q: %w", projectSlug, ErrConflict)
	}

	theme := model.ThemeLight
	if in.WechatTheme == model.ThemeDark {
		theme = model.ThemeDark
	} else if in.WechatTheme != "" && in.WechatTheme != model.ThemeLight {
		return nil, fmt.Errorf("invalid theme %q (expected light or dark): %w", in.WechatTheme, ErrInvalid)
	}

	now := nowISO()
	_, err = s.db.Exec(`
		INSERT INTO projects (slug, name, description, wechat_theme, created_at, updated_at)
		VALUES (?, ?, ?, ?, ?, ?)
	`, projectSlug, name, strings.TrimSpace(in.Description), string(theme), now, now)
	if err != nil {
		return nil, err
	}

	_ = os.MkdirAll(s.EpisodesDir(projectSlug), 0o755)
	return s.GetProject(projectSlug)
}

// UpdateProjectInput specifies optional fields to update on a project.
type UpdateProjectInput struct {
	Name        *string
	Description *string
	WechatTheme *model.ThemeMode
}

// UpdateProject modifies an existing project's metadata.
func (s *Store) UpdateProject(projectSlug string, in UpdateProjectInput) (*model.ProjectWithEpisodes, error) {
	existing, err := s.readProjectMeta(projectSlug)
	if err != nil {
		return nil, err
	}

	if in.Name != nil {
		trimmed := strings.TrimSpace(*in.Name)
		if trimmed == "" {
			return nil, fmt.Errorf("project name must not be empty: %w", ErrInvalid)
		}
		existing.Name = trimmed
	}
	if in.Description != nil {
		existing.Description = strings.TrimSpace(*in.Description)
	}
	if in.WechatTheme != nil {
		if *in.WechatTheme != model.ThemeLight && *in.WechatTheme != model.ThemeDark {
			return nil, fmt.Errorf("invalid theme %q (expected light or dark): %w", *in.WechatTheme, ErrInvalid)
		}
		existing.WechatTheme = *in.WechatTheme
	}
	existing.UpdatedAt = nowISO()

	_, err = s.db.Exec(`
		UPDATE projects
		SET name = ?, description = ?, wechat_theme = ?, updated_at = ?
		WHERE slug = ?
	`, existing.Name, existing.Description, string(existing.WechatTheme), existing.UpdatedAt, projectSlug)
	if err != nil {
		return nil, err
	}
	return s.GetProject(projectSlug)
}

// DeleteProject removes the project from SQLite (cascading episodes & links) and removes its media directory.
func (s *Store) DeleteProject(projectSlug string) error {
	res, err := s.db.Exec(`DELETE FROM projects WHERE slug = ?`, projectSlug)
	if err != nil {
		return err
	}
	affected, _ := res.RowsAffected()
	if affected == 0 {
		return fmt.Errorf("project %q: %w", projectSlug, ErrNotFound)
	}
	_ = os.RemoveAll(s.ProjectDir(projectSlug))
	return nil
}

// GetProjectCast returns global characters linked to the project in cast order.
func (s *Store) GetProjectCast(projectSlug string) ([]model.CharacterWithUsage, error) {
	meta, err := s.readProjectMeta(projectSlug)
	if err != nil {
		return nil, err
	}
	all := s.ListCharacters()
	byID := make(map[string]model.CharacterWithUsage, len(all))
	for _, c := range all {
		byID[c.ID] = c
	}
	linked := make([]model.CharacterWithUsage, 0, len(meta.CharacterIDs))
	for _, id := range meta.CharacterIDs {
		if c, ok := byID[id]; ok {
			linked = append(linked, c)
		}
	}
	return linked, nil
}

// SetProjectCast replaces the project's linked character IDs with validated global IDs.
func (s *Store) SetProjectCast(projectSlug string, characterIDs []string) (*model.ProjectWithEpisodes, error) {
	if _, err := s.readProjectMeta(projectSlug); err != nil {
		return nil, err
	}

	valid := make(map[string]bool)
	rows, err := s.db.Query(`SELECT id FROM characters`)
	if err != nil {
		return nil, err
	}
	for rows.Next() {
		var id string
		if err := rows.Scan(&id); err != nil {
			rows.Close()
			return nil, err
		}
		valid[id] = true
	}
	rows.Close()

	seen := make(map[string]bool)
	nextIDs := make([]string, 0, len(characterIDs))
	for _, id := range characterIDs {
		id = strings.TrimSpace(id)
		if id == "" {
			continue
		}
		if !valid[id] {
			return nil, fmt.Errorf("character %q: %w", id, ErrNotFound)
		}
		if !seen[id] {
			seen[id] = true
			nextIDs = append(nextIDs, id)
		}
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}
	if _, err := tx.Exec(`DELETE FROM project_characters WHERE project_slug = ?`, projectSlug); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	for pos, cid := range nextIDs {
		if _, err := tx.Exec(`
			INSERT INTO project_characters (project_slug, character_id, position)
			VALUES (?, ?, ?)
		`, projectSlug, cid, pos); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}
	if _, err := tx.Exec(`UPDATE projects SET updated_at = ? WHERE slug = ?`, nowISO(), projectSlug); err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	if err := tx.Commit(); err != nil {
		return nil, err
	}

	return s.GetProject(projectSlug)
}

// AddProjectCast links one or more character IDs to the project.
func (s *Store) AddProjectCast(projectSlug string, characterIDs []string) (*model.ProjectWithEpisodes, error) {
	meta, err := s.readProjectMeta(projectSlug)
	if err != nil {
		return nil, err
	}
	combined := append([]string{}, meta.CharacterIDs...)
	combined = append(combined, characterIDs...)
	return s.SetProjectCast(projectSlug, combined)
}

// RemoveProjectCast unlinks one or more character IDs from the project.
func (s *Store) RemoveProjectCast(projectSlug string, characterIDs []string) (*model.ProjectWithEpisodes, error) {
	meta, err := s.readProjectMeta(projectSlug)
	if err != nil {
		return nil, err
	}
	removeSet := make(map[string]bool, len(characterIDs))
	for _, id := range characterIDs {
		removeSet[strings.TrimSpace(id)] = true
	}
	nextIDs := make([]string, 0, len(meta.CharacterIDs))
	for _, id := range meta.CharacterIDs {
		if !removeSet[id] {
			nextIDs = append(nextIDs, id)
		}
	}
	return s.SetProjectCast(projectSlug, nextIDs)
}
