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

func (s *Store) readProjectMetaFile(projectSlug string) (*model.ProjectMeta, error) {
	projectDir := s.ProjectDir(projectSlug)
	info, err := os.Stat(projectDir)
	if err != nil || !info.IsDir() {
		return nil, fmt.Errorf("project %q: %w", projectSlug, ErrNotFound)
	}

	metaPath := filepath.Join(projectDir, "project.json")
	if data, err := os.ReadFile(metaPath); err == nil {
		var parsed model.ProjectMeta
		if json.Unmarshal(data, &parsed) == nil {
			stat, _ := os.Stat(metaPath)
			mtime := info.ModTime().UTC().Format("2006-01-02T15:04:05.000Z")
			if stat != nil {
				mtime = stat.ModTime().UTC().Format("2006-01-02T15:04:05.000Z")
			}
			theme := model.ThemeLight
			if parsed.WechatTheme == model.ThemeDark {
				theme = model.ThemeDark
			}
			name := parsed.Name
			if name == "" {
				name = projectSlug
			}
			createdAt := parsed.CreatedAt
			if createdAt == "" {
				createdAt = mtime
			}
			updatedAt := parsed.UpdatedAt
			if updatedAt == "" {
				updatedAt = mtime
			}
			charIDs := parsed.CharacterIDs
			if charIDs == nil {
				charIDs = []string{}
			}
			return &model.ProjectMeta{
				Slug:         projectSlug,
				Name:         name,
				Description:  parsed.Description,
				WechatTheme:  theme,
				CharacterIDs: charIDs,
				CreatedAt:    createdAt,
				UpdatedAt:    updatedAt,
			}, nil
		}
	}

	mtime := info.ModTime().UTC().Format("2006-01-02T15:04:05.000Z")
	return &model.ProjectMeta{
		Slug:         projectSlug,
		Name:         projectSlug,
		Description:  "",
		WechatTheme:  model.ThemeLight,
		CharacterIDs: []string{},
		CreatedAt:    mtime,
		UpdatedAt:    mtime,
	}, nil
}

func (s *Store) writeProjectMetaFile(projectSlug string, meta *model.ProjectMeta) error {
	metaPath := filepath.Join(s.ProjectDir(projectSlug), "project.json")
	return writeJSONAtomic(metaPath, meta)
}

// GetProject returns a project with its episodes and valid linked character count.
func (s *Store) GetProject(projectSlug string) (*model.ProjectWithEpisodes, error) {
	meta, err := s.readProjectMetaFile(projectSlug)
	if err != nil {
		return nil, err
	}

	episodes := make([]model.EpisodeSummary, 0)
	episodesDir := s.EpisodesDir(projectSlug)
	if entries, err := os.ReadDir(episodesDir); err == nil {
		for _, entry := range entries {
			if !entry.IsDir() {
				continue
			}
			if sum, err := s.readEpisodeSummary(projectSlug, entry.Name()); err == nil {
				episodes = append(episodes, *sum)
			}
		}
	}
	sort.Slice(episodes, func(i, j int) bool {
		return episodes[i].Slug < episodes[j].Slug
	})

	allChars := s.readGlobalCharacters()
	validIDs := make(map[string]bool, len(allChars))
	for _, c := range allChars {
		validIDs[c.ID] = true
	}
	filteredIDs := make([]string, 0, len(meta.CharacterIDs))
	for _, id := range meta.CharacterIDs {
		if validIDs[id] {
			filteredIDs = append(filteredIDs, id)
		}
	}
	meta.CharacterIDs = filteredIDs

	return &model.ProjectWithEpisodes{
		ProjectMeta:    *meta,
		Episodes:       episodes,
		CharacterCount: len(filteredIDs),
	}, nil
}

// ListProjects returns all projects sorted by createdAt ascending.
func (s *Store) ListProjects() ([]model.ProjectWithEpisodes, error) {
	projects := make([]model.ProjectWithEpisodes, 0)
	entries, err := os.ReadDir(s.ProjectsDir())
	if err != nil {
		if os.IsNotExist(err) {
			return projects, nil
		}
		return nil, err
	}
	for _, entry := range entries {
		if !entry.IsDir() {
			continue
		}
		if proj, err := s.GetProject(entry.Name()); err == nil {
			projects = append(projects, *proj)
		}
	}
	sort.Slice(projects, func(i, j int) bool {
		if projects[i].CreatedAt != projects[j].CreatedAt {
			return projects[i].CreatedAt < projects[j].CreatedAt
		}
		return projects[i].Slug < projects[j].Slug
	})
	return projects, nil
}

// CreateProjectInput specifies parameters for CreateProject.
type CreateProjectInput struct {
	Name        string
	Slug        string
	Description string
	WechatTheme model.ThemeMode
}

// CreateProject creates a new project folder and project.json.
func (s *Store) CreateProject(in CreateProjectInput) (*model.ProjectWithEpisodes, error) {
	name := strings.TrimSpace(in.Name)
	if name == "" {
		return nil, fmt.Errorf("project name must not be empty: %w", ErrInvalid)
	}

	if err := os.MkdirAll(s.ProjectsDir(), 0o755); err != nil {
		return nil, err
	}

	requestedSlug := strings.TrimSpace(in.Slug)
	var projectSlug string
	if requestedSlug != "" {
		projectSlug = Slugify(requestedSlug, "project")
	} else {
		projectSlug = uniqueDirSlug(s.ProjectsDir(), name, "project")
	}
	if !SlugRegexp.MatchString(projectSlug) {
		return nil, fmt.Errorf("invalid project slug %q: %w", projectSlug, ErrInvalid)
	}

	projectDir := s.ProjectDir(projectSlug)
	if _, err := os.Stat(projectDir); err == nil {
		return nil, fmt.Errorf("project %q: %w", projectSlug, ErrConflict)
	}

	theme := model.ThemeLight
	if in.WechatTheme == model.ThemeDark {
		theme = model.ThemeDark
	} else if in.WechatTheme != "" && in.WechatTheme != model.ThemeLight {
		return nil, fmt.Errorf("invalid theme %q (expected light or dark): %w", in.WechatTheme, ErrInvalid)
	}

	now := nowISO()
	meta := &model.ProjectMeta{
		Slug:         projectSlug,
		Name:         name,
		Description:  strings.TrimSpace(in.Description),
		WechatTheme:  theme,
		CharacterIDs: []string{},
		CreatedAt:    now,
		UpdatedAt:    now,
	}

	if err := os.MkdirAll(s.EpisodesDir(projectSlug), 0o755); err != nil {
		return nil, err
	}
	if err := s.writeProjectMetaFile(projectSlug, meta); err != nil {
		return nil, err
	}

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
	existing, err := s.readProjectMetaFile(projectSlug)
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

	if err := s.writeProjectMetaFile(projectSlug, existing); err != nil {
		return nil, err
	}
	return s.GetProject(projectSlug)
}

// DeleteProject removes the entire project directory.
func (s *Store) DeleteProject(projectSlug string) error {
	projectDir := s.ProjectDir(projectSlug)
	if !dirExists(projectDir) {
		return fmt.Errorf("project %q: %w", projectSlug, ErrNotFound)
	}
	return os.RemoveAll(projectDir)
}

// GetProjectCast returns global characters linked to the project.
func (s *Store) GetProjectCast(projectSlug string) ([]model.CharacterWithUsage, error) {
	meta, err := s.readProjectMetaFile(projectSlug)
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
	meta, err := s.readProjectMetaFile(projectSlug)
	if err != nil {
		return nil, err
	}
	all := s.readGlobalCharacters()
	valid := make(map[string]bool, len(all))
	for _, c := range all {
		valid[c.ID] = true
	}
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
	meta.CharacterIDs = nextIDs
	meta.UpdatedAt = nowISO()
	if err := s.writeProjectMetaFile(projectSlug, meta); err != nil {
		return nil, err
	}
	return s.GetProject(projectSlug)
}

// AddProjectCast links one or more character IDs to the project.
func (s *Store) AddProjectCast(projectSlug string, characterIDs []string) (*model.ProjectWithEpisodes, error) {
	meta, err := s.readProjectMetaFile(projectSlug)
	if err != nil {
		return nil, err
	}
	combined := append([]string{}, meta.CharacterIDs...)
	combined = append(combined, characterIDs...)
	return s.SetProjectCast(projectSlug, combined)
}

// RemoveProjectCast unlinks one or more character IDs from the project.
func (s *Store) RemoveProjectCast(projectSlug string, characterIDs []string) (*model.ProjectWithEpisodes, error) {
	meta, err := s.readProjectMetaFile(projectSlug)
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
	meta.CharacterIDs = nextIDs
	meta.UpdatedAt = nowISO()
	if err := s.writeProjectMetaFile(projectSlug, meta); err != nil {
		return nil, err
	}
	return s.GetProject(projectSlug)
}
