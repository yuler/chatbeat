package store

import (
	"fmt"
	"os"
	"path/filepath"
	"strings"
)

// FlatMediaMigrationResult reports files moved and DB rows rewritten when
// flattening storage/projects/ and storage/characters/ into storage/{avatars,audio,images,renders}/.
type FlatMediaMigrationResult struct {
	AvatarsMoved    int `json:"avatarsMoved"`
	AudioMoved      int `json:"audioMoved"`
	ImagesMoved     int `json:"imagesMoved"`
	RendersMoved    int `json:"rendersMoved"`
	EpisodesUpdated int `json:"episodesUpdated"`
}

func moveFile(src, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	if err := os.Rename(src, dst); err == nil {
		return nil
	}
	if err := copyFile(src, dst); err != nil {
		return err
	}
	return os.Remove(src)
}

// MigrateToFlatMedia moves legacy storage/characters/avatars/* and
// storage/projects/<p>/episodes/<e>/{assets/*,out.mp4} into the flat
// storage/{avatars,audio,images,renders}/ directories, rewrites relative paths
// inside SQLite, and removes the empty legacy directories.
func (s *Store) MigrateToFlatMedia() (*FlatMediaMigrationResult, error) {
	res := &FlatMediaMigrationResult{}

	// 1. Move storage/characters/avatars/* -> storage/avatars/*
	if entries, err := os.ReadDir(s.LegacyCharacterAvatarsDir()); err == nil {
		for _, e := range entries {
			if e.IsDir() {
				continue
			}
			src := filepath.Join(s.LegacyCharacterAvatarsDir(), e.Name())
			dst := filepath.Join(s.AvatarsDir(), e.Name())
			if err := moveFile(src, dst); err != nil {
				return nil, fmt.Errorf("move avatar %s: %w", e.Name(), err)
			}
			res.AvatarsMoved++
		}
	}

	// Track per-episode asset rewrites: "<proj>/<ep>" -> (old "assets/foo" -> new "audio/..." or "images/...")
	rewrites := make(map[string]map[string]string)

	// 2. Move storage/projects/<p>/episodes/<e>/{out.mp4, assets/*}
	if projEntries, err := os.ReadDir(s.ProjectsDir()); err == nil {
		for _, pe := range projEntries {
			if !pe.IsDir() {
				continue
			}
			projectSlug := pe.Name()
			epEntries, err := os.ReadDir(s.EpisodesDir(projectSlug))
			if err != nil {
				continue
			}
			for _, ee := range epEntries {
				if !ee.IsDir() {
					continue
				}
				episodeSlug := ee.Name()
				epDir := s.EpisodeDir(projectSlug, episodeSlug)
				epKey := projectSlug + "/" + episodeSlug
				prefix := episodeAssetPrefix(projectSlug, episodeSlug)

				// Move out.mp4 -> storage/renders/<proj>__<ep>.mp4
				oldMP4 := filepath.Join(epDir, "out.mp4")
				if fileExists(oldMP4) {
					if err := moveFile(oldMP4, s.RenderOutputPath(projectSlug, episodeSlug)); err != nil {
						return nil, fmt.Errorf("move render %s: %w", oldMP4, err)
					}
					res.RendersMoved++
				}

				// Move assets/* -> storage/audio/ or storage/images/ (or storage/avatars/ for detached avatars)
				assetsDir := filepath.Join(epDir, "assets")
				assetEntries, err := os.ReadDir(assetsDir)
				if err != nil {
					continue
				}
				epMap := make(map[string]string)
				for _, ae := range assetEntries {
					if ae.IsDir() {
						continue
					}
					name := ae.Name()
					ext := strings.TrimPrefix(strings.ToLower(filepath.Ext(name)), ".")
					oldRel := "assets/" + name
					srcAbs := filepath.Join(assetsDir, name)
					newName := prefix + name

					var newRel, dstAbs string
					switch {
					case allowedAudioExts[ext]:
						newRel = "audio/" + newName
						dstAbs = filepath.Join(s.AudioDir(), newName)
						res.AudioMoved++
					case strings.HasPrefix(name, "avatar-"):
						newRel = "avatars/" + newName
						dstAbs = filepath.Join(s.AvatarsDir(), newName)
						res.AvatarsMoved++
					default:
						newRel = "images/" + newName
						dstAbs = filepath.Join(s.ImagesDir(), newName)
						res.ImagesMoved++
					}

					if err := moveFile(srcAbs, dstAbs); err != nil {
						return nil, fmt.Errorf("move asset %s: %w", srcAbs, err)
					}
					epMap[oldRel] = newRel
				}
				if len(epMap) > 0 {
					rewrites[epKey] = epMap
				}
			}
		}
	}

	// 3. Rewrite episode asset paths in SQLite
	projects, err := s.ListProjects()
	if err != nil {
		return nil, err
	}
	for _, p := range projects {
		for _, ep := range p.Episodes {
			epKey := p.Slug + "/" + ep.Slug
			epMap := rewrites[epKey]
			script, err := s.getScriptByKeys(p.Slug, ep.Slug)
			if err != nil {
				continue
			}
			prefix := episodeAssetPrefix(p.Slug, ep.Slug)
			rewrite := func(oldPath string, isAudio, isAvatar bool) (string, bool) {
				if oldPath == "" || !strings.HasPrefix(oldPath, "assets/") {
					return oldPath, false
				}
				if epMap != nil {
					if mapped, ok := epMap[oldPath]; ok {
						return mapped, true
					}
				}
				base := strings.TrimPrefix(oldPath, "assets/")
				if isAudio {
					return "audio/" + prefix + base, true
				}
				if isAvatar {
					return "avatars/" + prefix + base, true
				}
				return "images/" + prefix + base, true
			}

			changed := false
			if next, ok := rewrite(script.Audio, true, false); ok {
				script.Audio = next
				changed = true
			}
			for i := range script.AudioVersions {
				if next, ok := rewrite(script.AudioVersions[i].Src, true, false); ok {
					script.AudioVersions[i].Src = next
					changed = true
				}
			}
			for i := range script.Scenes {
				for j := range script.Scenes[i].Messages {
					if next, ok := rewrite(script.Scenes[i].Messages[j].Src, false, false); ok {
						script.Scenes[i].Messages[j].Src = next
						changed = true
					}
				}
			}
			for k, part := range script.Participants {
				if next, ok := rewrite(part.Avatar, false, true); ok {
					part.Avatar = next
					script.Participants[k] = part
					changed = true
				}
			}

			if changed {
				if _, _, err := s.SetScript(epKey, script, false); err != nil {
					return nil, fmt.Errorf("rewrite script %s: %w", epKey, err)
				}
				res.EpisodesUpdated++
			}
		}
	}

	// 4. Clean up legacy storage/projects and storage/characters trees if now empty
	_ = removeEmptyTree(s.ProjectsDir())
	_ = removeEmptyTree(s.CharactersDir())

	return res, nil
}

func removeEmptyTree(root string) error {
	entries, err := os.ReadDir(root)
	if err != nil {
		return err
	}
	for _, e := range entries {
		p := filepath.Join(root, e.Name())
		if e.IsDir() {
			_ = removeEmptyTree(p)
		}
	}
	entries, err = os.ReadDir(root)
	if err == nil && len(entries) == 0 {
		return os.Remove(root)
	}
	return nil
}
