package store

import (
	"encoding/json"
	"fmt"
	"os"
	"path/filepath"
	"strings"

	"chatbeat/cli/internal/model"
)

var defaultAvatarColors = []string{
	"#07C160",
	"#4A90E2",
	"#E5534B",
	"#D97706",
	"#7C3AED",
	"#0891B2",
	"#DB2777",
	"#27272A",
}

var allowedAvatarExts = map[string]string{
	".png":  "png",
	".jpg":  "jpg",
	".jpeg": "jpg",
	".webp": "webp",
}

const maxAvatarBytes = 8 * 1024 * 1024

func (s *Store) readGlobalCharacters() []model.Character {
	data, err := os.ReadFile(s.CharactersFile())
	if err != nil {
		return []model.Character{}
	}
	var chars []model.Character
	if err := json.Unmarshal(data, &chars); err != nil {
		return []model.Character{}
	}
	return chars
}

func (s *Store) writeGlobalCharacters(chars []model.Character) error {
	if chars == nil {
		chars = []model.Character{}
	}
	return writeJSONAtomic(s.CharactersFile(), chars)
}

func (s *Store) readProjectLinkedCharacters(projectSlug string) []model.Character {
	meta, err := s.readProjectMetaFile(projectSlug)
	if err != nil || len(meta.CharacterIDs) == 0 {
		return nil
	}
	all := s.readGlobalCharacters()
	byID := make(map[string]model.Character, len(all))
	for _, c := range all {
		byID[c.ID] = c
	}
	res := make([]model.Character, 0, len(meta.CharacterIDs))
	for _, id := range meta.CharacterIDs {
		if c, ok := byID[id]; ok {
			res = append(res, c)
		}
	}
	return res
}

func (s *Store) computeGlobalCharacterUsage() (projects map[string][]string, episodes map[string][]string) {
	projects = make(map[string][]string)
	episodes = make(map[string][]string)

	projEntries, err := os.ReadDir(s.ProjectsDir())
	if err != nil {
		return projects, episodes
	}

	for _, pe := range projEntries {
		if !pe.IsDir() {
			continue
		}
		projectSlug := pe.Name()
		if meta, err := s.readProjectMetaFile(projectSlug); err == nil {
			seen := make(map[string]bool)
			for _, cid := range meta.CharacterIDs {
				if !seen[cid] {
					seen[cid] = true
					projects[cid] = append(projects[cid], projectSlug)
				}
			}
		}

		epEntries, err := os.ReadDir(s.EpisodesDir(projectSlug))
		if err != nil {
			continue
		}
		for _, ee := range epEntries {
			if !ee.IsDir() {
				continue
			}
			scriptPath := s.ScriptPath(projectSlug, ee.Name())
			data, err := os.ReadFile(scriptPath)
			if err != nil {
				continue
			}
			var script model.EpisodeScript
			if json.Unmarshal(data, &script) != nil {
				continue
			}
			seenInEp := make(map[string]bool)
			for _, p := range script.Participants {
				if p.CharacterID != "" && !seenInEp[p.CharacterID] {
					seenInEp[p.CharacterID] = true
					episodes[p.CharacterID] = append(episodes[p.CharacterID], projectSlug+"/"+ee.Name())
				}
			}
		}
	}
	return projects, episodes
}

// ListCharacters returns all global characters annotated with usage in projects & episodes.
func (s *Store) ListCharacters() []model.CharacterWithUsage {
	chars := s.readGlobalCharacters()
	projUsage, epUsage := s.computeGlobalCharacterUsage()
	out := make([]model.CharacterWithUsage, 0, len(chars))
	for _, c := range chars {
		p := projUsage[c.ID]
		if p == nil {
			p = []string{}
		}
		e := epUsage[c.ID]
		if e == nil {
			e = []string{}
		}
		out = append(out, model.CharacterWithUsage{
			Character:      c,
			UsedInProjects: p,
			UsedInEpisodes: e,
		})
	}
	return out
}

// GetCharacter finds a single global character by ID.
func (s *Store) GetCharacter(id string) (*model.CharacterWithUsage, error) {
	for _, c := range s.ListCharacters() {
		if c.ID == id {
			return &c, nil
		}
	}
	return nil, fmt.Errorf("character %q: %w", id, ErrNotFound)
}

func uniqueCharacterID(existing []model.Character, base string) string {
	taken := make(map[string]bool, len(existing))
	for _, c := range existing {
		taken[c.ID] = true
	}
	clean := Slugify(base, "char")
	if !taken[clean] {
		return clean
	}
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s-%d", clean, i)
		if !taken[candidate] {
			return candidate
		}
	}
}

func firstRune(s string) string {
	for _, r := range s {
		return string(r)
	}
	return ""
}

// CreateCharacterInput specifies parameters for CreateCharacter.
type CreateCharacterInput struct {
	ID                string
	Nickname          string
	Bio               string
	AvatarColor       string
	AvatarText        string
	IsSelf            bool
	LinkToProjectSlug string
}

// CreateCharacter creates a new global character and optionally links it to a project.
func (s *Store) CreateCharacter(in CreateCharacterInput) (*model.CharacterWithUsage, error) {
	nickname := strings.TrimSpace(in.Nickname)
	if nickname == "" {
		return nil, fmt.Errorf("character nickname must not be empty: %w", ErrInvalid)
	}

	existing := s.readGlobalCharacters()
	requestedID := strings.TrimSpace(in.ID)
	var charID string
	if requestedID != "" {
		charID = Slugify(requestedID, "char")
	} else {
		charID = uniqueCharacterID(existing, nickname)
	}
	if !SlugRegexp.MatchString(charID) {
		return nil, fmt.Errorf("invalid character id %q: %w", charID, ErrInvalid)
	}
	for _, c := range existing {
		if c.ID == charID {
			return nil, fmt.Errorf("character %q: %w", charID, ErrConflict)
		}
	}

	if in.LinkToProjectSlug != "" {
		if _, err := s.readProjectMetaFile(in.LinkToProjectSlug); err != nil {
			return nil, err
		}
	}

	now := nowISO()
	color := strings.TrimSpace(in.AvatarColor)
	if color == "" {
		color = defaultAvatarColors[len(existing)%len(defaultAvatarColors)]
	}
	avatarText := strings.TrimSpace(in.AvatarText)
	if avatarText == "" {
		avatarText = firstRune(nickname)
	}

	newChar := model.Character{
		ID:          charID,
		Nickname:    nickname,
		Bio:         strings.TrimSpace(in.Bio),
		AvatarColor: color,
		AvatarText:  avatarText,
		IsSelf:      in.IsSelf,
		CreatedAt:   now,
		UpdatedAt:   now,
	}

	if err := s.writeGlobalCharacters(append(existing, newChar)); err != nil {
		return nil, err
	}

	if in.LinkToProjectSlug != "" {
		if _, err := s.AddProjectCast(in.LinkToProjectSlug, []string{charID}); err != nil {
			return nil, err
		}
	}

	return s.GetCharacter(charID)
}

// UpdateCharacterInput specifies optional fields to update on a global character.
type UpdateCharacterInput struct {
	Nickname    *string
	Bio         *string
	AvatarColor *string
	AvatarText  *string
	IsSelf      *bool
	ClearAvatar bool
}

// UpdateCharacter modifies an existing global character.
func (s *Store) UpdateCharacter(id string, in UpdateCharacterInput) (*model.CharacterWithUsage, error) {
	existing := s.readGlobalCharacters()
	idx := -1
	for i, c := range existing {
		if c.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil, fmt.Errorf("character %q: %w", id, ErrNotFound)
	}

	cur := existing[idx]
	if in.Nickname != nil {
		trimmed := strings.TrimSpace(*in.Nickname)
		if trimmed == "" {
			return nil, fmt.Errorf("character nickname must not be empty: %w", ErrInvalid)
		}
		cur.Nickname = trimmed
	}
	if in.Bio != nil {
		cur.Bio = strings.TrimSpace(*in.Bio)
	}
	if in.AvatarColor != nil {
		if trimmed := strings.TrimSpace(*in.AvatarColor); trimmed != "" {
			cur.AvatarColor = trimmed
		}
	}
	if in.AvatarText != nil {
		if trimmed := strings.TrimSpace(*in.AvatarText); trimmed != "" {
			cur.AvatarText = trimmed
		} else {
			cur.AvatarText = firstRune(cur.Nickname)
		}
	}
	if in.IsSelf != nil {
		cur.IsSelf = *in.IsSelf
	}
	if in.ClearAvatar {
		s.removeGlobalCharacterAvatarFiles(id)
		cur.Avatar = ""
	}
	cur.UpdatedAt = nowISO()

	existing[idx] = cur
	if err := s.writeGlobalCharacters(existing); err != nil {
		return nil, err
	}
	return s.GetCharacter(id)
}

func (s *Store) removeGlobalCharacterAvatarFiles(characterID string) {
	entries, err := os.ReadDir(s.CharacterAvatarsDir())
	if err != nil {
		return
	}
	prefix := characterID + "."
	for _, entry := range entries {
		if strings.HasPrefix(entry.Name(), prefix) {
			_ = os.Remove(filepath.Join(s.CharacterAvatarsDir(), entry.Name()))
		}
	}
}

// SetCharacterAvatar copies a local PNG/JPG/WebP file into storage/characters/avatars/ and updates characters.json.
func (s *Store) SetCharacterAvatar(id, srcFile string) (*model.CharacterWithUsage, error) {
	existing := s.readGlobalCharacters()
	idx := -1
	for i, c := range existing {
		if c.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil, fmt.Errorf("character %q: %w", id, ErrNotFound)
	}

	info, err := os.Stat(srcFile)
	if err != nil {
		return nil, fmt.Errorf("stat avatar file: %w", err)
	}
	if info.IsDir() {
		return nil, fmt.Errorf("avatar path is a directory: %w", ErrInvalid)
	}
	if info.Size() == 0 {
		return nil, fmt.Errorf("avatar file is empty: %w", ErrInvalid)
	}
	if info.Size() > maxAvatarBytes {
		return nil, fmt.Errorf("avatar image exceeds 8MB limit: %w", ErrInvalid)
	}

	ext, ok := allowedAvatarExts[strings.ToLower(filepath.Ext(srcFile))]
	if !ok {
		return nil, fmt.Errorf("unsupported avatar format %q (supported: png, jpg, jpeg, webp): %w", filepath.Ext(srcFile), ErrInvalid)
	}

	if err := os.MkdirAll(s.CharacterAvatarsDir(), 0o755); err != nil {
		return nil, err
	}
	s.removeGlobalCharacterAvatarFiles(id)

	filename := fmt.Sprintf("%s.%s", id, ext)
	dst := filepath.Join(s.CharacterAvatarsDir(), filename)
	if err := copyFile(srcFile, dst); err != nil {
		return nil, err
	}

	existing[idx].Avatar = "avatars/" + filename
	existing[idx].UpdatedAt = nowISO()
	if err := s.writeGlobalCharacters(existing); err != nil {
		return nil, err
	}
	return s.GetCharacter(id)
}

// ClearCharacterAvatar removes a character's avatar file and clears the avatar field.
func (s *Store) ClearCharacterAvatar(id string) (*model.CharacterWithUsage, error) {
	return s.UpdateCharacter(id, UpdateCharacterInput{ClearAvatar: true})
}

// DeleteCharacterResult reports which projects and episodes were detached when deleting a character.
type DeleteCharacterResult struct {
	ID               string   `json:"id"`
	DetachedProjects []string `json:"detachedProjects"`
	DetachedEpisodes []string `json:"detachedEpisodes"`
}

// DeleteCharacter detaches the character from all projects and episodes (snapshotting name/avatar),
// removes its global avatar files, and deletes it from characters.json.
func (s *Store) DeleteCharacter(id string) (*DeleteCharacterResult, error) {
	existing := s.readGlobalCharacters()
	idx := -1
	for i, c := range existing {
		if c.ID == id {
			idx = i
			break
		}
	}
	if idx < 0 {
		return nil, fmt.Errorf("character %q: %w", id, ErrNotFound)
	}

	target := existing[idx]
	detachedProjects, detachedEpisodes := s.detachCharacterGlobally(target)
	s.removeGlobalCharacterAvatarFiles(id)

	next := make([]model.Character, 0, len(existing)-1)
	next = append(next, existing[:idx]...)
	next = append(next, existing[idx+1:]...)
	if err := s.writeGlobalCharacters(next); err != nil {
		return nil, err
	}

	return &DeleteCharacterResult{
		ID:               id,
		DetachedProjects: detachedProjects,
		DetachedEpisodes: detachedEpisodes,
	}, nil
}

func (s *Store) detachCharacterGlobally(ch model.Character) (detachedProjects []string, detachedEpisodes []string) {
	detachedProjects = []string{}
	detachedEpisodes = []string{}

	projEntries, err := os.ReadDir(s.ProjectsDir())
	if err != nil {
		return detachedProjects, detachedEpisodes
	}

	var globalAvatarAbs string
	if ch.Avatar != "" {
		candidate := filepath.Join(s.CharactersDir(), ch.Avatar)
		if fileExists(candidate) {
			globalAvatarAbs = candidate
		}
	}

	for _, pe := range projEntries {
		if !pe.IsDir() {
			continue
		}
		projectSlug := pe.Name()

		if meta, err := s.readProjectMetaFile(projectSlug); err == nil {
			filtered := make([]string, 0, len(meta.CharacterIDs))
			removed := false
			for _, cid := range meta.CharacterIDs {
				if cid == ch.ID {
					removed = true
				} else {
					filtered = append(filtered, cid)
				}
			}
			if removed {
				meta.CharacterIDs = filtered
				meta.UpdatedAt = nowISO()
				_ = s.writeProjectMetaFile(projectSlug, meta)
				detachedProjects = append(detachedProjects, projectSlug)
			}
		}

		epEntries, err := os.ReadDir(s.EpisodesDir(projectSlug))
		if err != nil {
			continue
		}
		for _, ee := range epEntries {
			if !ee.IsDir() {
				continue
			}
			epDir := s.EpisodeDir(projectSlug, ee.Name())
			scriptPath := s.ScriptPath(projectSlug, ee.Name())
			data, err := os.ReadFile(scriptPath)
			if err != nil {
				continue
			}
			var script model.EpisodeScript
			if json.Unmarshal(data, &script) != nil {
				continue
			}

			modified := false
			for key, p := range script.Participants {
				if p.CharacterID != ch.ID {
					continue
				}
				modified = true
				effectiveName := strings.TrimSpace(p.NameOverride)
				if effectiveName == "" {
					effectiveName = ch.Nickname
				}
				if effectiveName == "" {
					effectiveName = p.Name
				}
				p.Name = effectiveName
				p.CharacterID = ""
				p.NameOverride = ""
				if ch.AvatarColor != "" {
					p.AvatarColor = ch.AvatarColor
				}
				if ch.AvatarText != "" {
					p.AvatarText = ch.AvatarText
				}
				if p.IsSelf == nil && ch.IsSelf {
					v := true
					p.IsSelf = &v
				}
				if p.Avatar == "" && globalAvatarAbs != "" {
					ext := filepath.Ext(globalAvatarAbs)
					if ext == "" {
						ext = ".png"
					}
					destName := fmt.Sprintf("avatar-%s%s", ch.ID, ext)
					if copyFile(globalAvatarAbs, filepath.Join(epDir, "assets", destName)) == nil {
						p.Avatar = "assets/" + destName
					}
				}
				script.Participants[key] = p
			}

			if modified {
				if writeJSONAtomic(scriptPath, &script) == nil {
					detachedEpisodes = append(detachedEpisodes, projectSlug+"/"+ee.Name())
				}
			}
		}
	}

	return detachedProjects, detachedEpisodes
}
