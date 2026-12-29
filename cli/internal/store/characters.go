package store

import (
	"database/sql"
	"encoding/json"
	"errors"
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
	rows, err := s.db.Query(`
		SELECT id, nickname, avatar, avatar_color, avatar_text, bio, is_self, created_at, updated_at
		FROM characters
		ORDER BY rowid ASC
	`)
	if err != nil {
		return []model.Character{}
	}
	defer rows.Close()

	chars := make([]model.Character, 0)
	for rows.Next() {
		var c model.Character
		var isSelf int
		if err := rows.Scan(
			&c.ID, &c.Nickname, &c.Avatar, &c.AvatarColor,
			&c.AvatarText, &c.Bio, &isSelf, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			continue
		}
		c.IsSelf = isSelf != 0
		chars = append(chars, c)
	}
	return chars
}

func (s *Store) readCharacterByID(id string) (*model.Character, error) {
	var c model.Character
	var isSelf int
	err := s.db.QueryRow(`
		SELECT id, nickname, avatar, avatar_color, avatar_text, bio, is_self, created_at, updated_at
		FROM characters
		WHERE id = ?
	`, id).Scan(
		&c.ID, &c.Nickname, &c.Avatar, &c.AvatarColor,
		&c.AvatarText, &c.Bio, &isSelf, &c.CreatedAt, &c.UpdatedAt,
	)
	if errors.Is(err, sql.ErrNoRows) {
		return nil, fmt.Errorf("character %q: %w", id, ErrNotFound)
	}
	if err != nil {
		return nil, err
	}
	c.IsSelf = isSelf != 0
	return &c, nil
}

func (s *Store) readProjectLinkedCharacters(projectSlug string) []model.Character {
	rows, err := s.db.Query(`
		SELECT c.id, c.nickname, c.avatar, c.avatar_color, c.avatar_text, c.bio, c.is_self, c.created_at, c.updated_at
		FROM project_characters pc
		JOIN characters c ON c.id = pc.character_id
		WHERE pc.project_slug = ?
		ORDER BY pc.position ASC, c.id ASC
	`, projectSlug)
	if err != nil {
		return nil
	}
	defer rows.Close()

	res := make([]model.Character, 0)
	for rows.Next() {
		var c model.Character
		var isSelf int
		if err := rows.Scan(
			&c.ID, &c.Nickname, &c.Avatar, &c.AvatarColor,
			&c.AvatarText, &c.Bio, &isSelf, &c.CreatedAt, &c.UpdatedAt,
		); err != nil {
			continue
		}
		c.IsSelf = isSelf != 0
		res = append(res, c)
	}
	return res
}

func (s *Store) computeGlobalCharacterUsage() (projects map[string][]string, episodes map[string][]string) {
	projects = make(map[string][]string)
	episodes = make(map[string][]string)

	if rows, err := s.db.Query(`
		SELECT character_id, project_slug
		FROM project_characters
		ORDER BY project_slug ASC
	`); err == nil {
		for rows.Next() {
			var cid, pslug string
			if rows.Scan(&cid, &pslug) == nil {
				projects[cid] = append(projects[cid], pslug)
			}
		}
		rows.Close()
	}

	if rows, err := s.db.Query(`
		SELECT character_id, project_slug, episode_slug
		FROM episode_characters
		ORDER BY project_slug ASC, episode_slug ASC
	`); err == nil {
		for rows.Next() {
			var cid, pslug, eslug string
			if rows.Scan(&cid, &pslug, &eslug) == nil {
				episodes[cid] = append(episodes[cid], pslug+"/"+eslug)
			}
		}
		rows.Close()
	}

	return projects, episodes
}

// ListRawCharacters returns all global characters without usage annotations (useful for render props).
func (s *Store) ListRawCharacters() []model.Character {
	return s.readGlobalCharacters()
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
	ch, err := s.readCharacterByID(id)
	if err != nil {
		return nil, err
	}
	projUsage, epUsage := s.computeGlobalCharacterUsage()
	p := projUsage[ch.ID]
	if p == nil {
		p = []string{}
	}
	e := epUsage[ch.ID]
	if e == nil {
		e = []string{}
	}
	return &model.CharacterWithUsage{
		Character:      *ch,
		UsedInProjects: p,
		UsedInEpisodes: e,
	}, nil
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

func boolToInt(b bool) int {
	if b {
		return 1
	}
	return 0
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
		if _, err := s.readProjectMeta(in.LinkToProjectSlug); err != nil {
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

	_, err := s.db.Exec(`
		INSERT INTO characters (id, nickname, avatar, avatar_color, avatar_text, bio, is_self, created_at, updated_at)
		VALUES (?, ?, '', ?, ?, ?, ?, ?, ?)
	`, charID, nickname, color, avatarText, strings.TrimSpace(in.Bio), boolToInt(in.IsSelf), now, now)
	if err != nil {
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
	cur, err := s.readCharacterByID(id)
	if err != nil {
		return nil, err
	}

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

	_, err = s.db.Exec(`
		UPDATE characters
		SET nickname = ?, avatar = ?, avatar_color = ?, avatar_text = ?, bio = ?, is_self = ?, updated_at = ?
		WHERE id = ?
	`, cur.Nickname, cur.Avatar, cur.AvatarColor, cur.AvatarText, cur.Bio, boolToInt(cur.IsSelf), cur.UpdatedAt, id)
	if err != nil {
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

// SetCharacterAvatar copies a local PNG/JPG/WebP file into storage/characters/avatars/ and updates SQLite.
func (s *Store) SetCharacterAvatar(id, srcFile string) (*model.CharacterWithUsage, error) {
	if _, err := s.readCharacterByID(id); err != nil {
		return nil, err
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

	data, err := os.ReadFile(srcFile)
	if err != nil {
		return nil, err
	}
	return s.SetCharacterAvatarBytes(id, ext, data)
}

// SetCharacterAvatarBytes writes avatar bytes (ext: "png"|"jpg"|"webp") to storage/characters/avatars/ and updates SQLite.
func (s *Store) SetCharacterAvatarBytes(id, ext string, data []byte) (*model.CharacterWithUsage, error) {
	if _, err := s.readCharacterByID(id); err != nil {
		return nil, err
	}
	if len(data) == 0 {
		return nil, fmt.Errorf("avatar image is empty: %w", ErrInvalid)
	}
	if len(data) > maxAvatarBytes {
		return nil, fmt.Errorf("avatar image exceeds 8MB limit: %w", ErrInvalid)
	}
	normExt, ok := allowedAvatarExts["."+strings.TrimPrefix(strings.ToLower(ext), ".")]
	if !ok {
		return nil, fmt.Errorf("unsupported avatar format %q: %w", ext, ErrInvalid)
	}

	if err := os.MkdirAll(s.CharacterAvatarsDir(), 0o755); err != nil {
		return nil, err
	}
	s.removeGlobalCharacterAvatarFiles(id)

	filename := fmt.Sprintf("%s.%s", id, normExt)
	dst := filepath.Join(s.CharacterAvatarsDir(), filename)
	if err := os.WriteFile(dst, data, 0o644); err != nil {
		return nil, err
	}

	_, err := s.db.Exec(`
		UPDATE characters
		SET avatar = ?, updated_at = ?
		WHERE id = ?
	`, "avatars/"+filename, nowISO(), id)
	if err != nil {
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
// deletes the character from SQLite (cascading join tables), and removes its global avatar files.
func (s *Store) DeleteCharacter(id string) (*DeleteCharacterResult, error) {
	target, err := s.readCharacterByID(id)
	if err != nil {
		return nil, err
	}

	var globalAvatarAbs string
	if target.Avatar != "" {
		candidate := filepath.Join(s.CharactersDir(), target.Avatar)
		if fileExists(candidate) {
			globalAvatarAbs = candidate
		}
	}

	tx, err := s.db.Begin()
	if err != nil {
		return nil, err
	}

	detachedProjects := []string{}
	pRows, err := tx.Query(`
		SELECT project_slug
		FROM project_characters
		WHERE character_id = ?
		ORDER BY project_slug ASC
	`, id)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	for pRows.Next() {
		var pslug string
		if pRows.Scan(&pslug) == nil {
			detachedProjects = append(detachedProjects, pslug)
		}
	}
	pRows.Close()

	now := nowISO()
	for _, pslug := range detachedProjects {
		if _, err := tx.Exec(`UPDATE projects SET updated_at = ? WHERE slug = ?`, now, pslug); err != nil {
			_ = tx.Rollback()
			return nil, err
		}
	}

	type epKey struct {
		projectSlug string
		episodeSlug string
	}
	var affectedEps []epKey
	eRows, err := tx.Query(`
		SELECT project_slug, episode_slug
		FROM episode_characters
		WHERE character_id = ?
		ORDER BY project_slug ASC, episode_slug ASC
	`, id)
	if err != nil {
		_ = tx.Rollback()
		return nil, err
	}
	for eRows.Next() {
		var k epKey
		if eRows.Scan(&k.projectSlug, &k.episodeSlug) == nil {
			affectedEps = append(affectedEps, k)
		}
	}
	eRows.Close()

	detachedEpisodes := []string{}
	for _, ep := range affectedEps {
		var participantsRaw string
		err := tx.QueryRow(`
			SELECT participants_json
			FROM episodes
			WHERE project_slug = ? AND slug = ?
		`, ep.projectSlug, ep.episodeSlug).Scan(&participantsRaw)
		if err != nil {
			continue
		}
		var participants map[string]model.Participant
		if json.Unmarshal([]byte(participantsRaw), &participants) != nil {
			continue
		}

		modified := false
		epDir := s.EpisodeDir(ep.projectSlug, ep.episodeSlug)
		for key, p := range participants {
			if p.CharacterID != target.ID {
				continue
			}
			modified = true
			effectiveName := strings.TrimSpace(p.NameOverride)
			if effectiveName == "" {
				effectiveName = target.Nickname
			}
			if effectiveName == "" {
				effectiveName = p.Name
			}
			p.Name = effectiveName
			p.CharacterID = ""
			p.NameOverride = ""
			if target.AvatarColor != "" {
				p.AvatarColor = target.AvatarColor
			}
			if target.AvatarText != "" {
				p.AvatarText = target.AvatarText
			}
			if p.IsSelf == nil && target.IsSelf {
				v := true
				p.IsSelf = &v
			}
			if p.Avatar == "" && globalAvatarAbs != "" {
				ext := filepath.Ext(globalAvatarAbs)
				if ext == "" {
					ext = ".png"
				}
				destName := fmt.Sprintf("avatar-%s%s", target.ID, ext)
				if copyFile(globalAvatarAbs, filepath.Join(epDir, "assets", destName)) == nil {
					p.Avatar = "assets/" + destName
				}
			}
			participants[key] = p
		}

		if modified {
			nextBytes, err := json.Marshal(participants)
			if err != nil {
				_ = tx.Rollback()
				return nil, err
			}
			if _, err := tx.Exec(`
				UPDATE episodes
				SET participants_json = ?, updated_at = ?
				WHERE project_slug = ? AND slug = ?
			`, string(nextBytes), now, ep.projectSlug, ep.episodeSlug); err != nil {
				_ = tx.Rollback()
				return nil, err
			}
			detachedEpisodes = append(detachedEpisodes, ep.projectSlug+"/"+ep.episodeSlug)
		}
	}

	if _, err := tx.Exec(`DELETE FROM characters WHERE id = ?`, id); err != nil {
		_ = tx.Rollback()
		return nil, err
	}

	if err := tx.Commit(); err != nil {
		return nil, err
	}

	s.removeGlobalCharacterAvatarFiles(id)

	return &DeleteCharacterResult{
		ID:               id,
		DetachedProjects: detachedProjects,
		DetachedEpisodes: detachedEpisodes,
	}, nil
}
