package store

import (
	"crypto/rand"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"
)

var (
	SlugRegexp = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]*$`)
	nonASCIIRe = regexp.MustCompile(`[^a-z0-9]+`)

	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("already exists")
	ErrInvalid  = errors.New("invalid input")
)

// Store provides filesystem access to Chatbeat's storage/ directory.
type Store struct {
	RepoRoot   string
	StorageDir string
}

// New constructs a Store rooted at storageDir (and optional repoRoot).
func New(repoRoot, storageDir string) *Store {
	return &Store{
		RepoRoot:   repoRoot,
		StorageDir: storageDir,
	}
}

// Discover resolves the repository root and storage directory from explicit flags,
// environment variables, or by walking upward from startDir.
func Discover(rootFlag, storageFlag, startDir string) (*Store, error) {
	if storageFlag == "" {
		storageFlag = strings.TrimSpace(os.Getenv("CHATBEAT_STORAGE_DIR"))
	}
	if rootFlag == "" {
		rootFlag = strings.TrimSpace(os.Getenv("CHATBEAT_ROOT"))
	}

	if rootFlag != "" {
		absRoot, err := filepath.Abs(rootFlag)
		if err != nil {
			return nil, fmt.Errorf("resolve root: %w", err)
		}
		sd := storageFlag
		if sd == "" {
			sd = filepath.Join(absRoot, "storage")
		} else if !filepath.IsAbs(sd) {
			sd = filepath.Join(absRoot, sd)
		}
		return New(absRoot, sd), nil
	}

	if storageFlag != "" {
		absStorage, err := filepath.Abs(storageFlag)
		if err != nil {
			return nil, fmt.Errorf("resolve storage dir: %w", err)
		}
		return New(filepath.Dir(absStorage), absStorage), nil
	}

	if startDir == "" {
		var err error
		startDir, err = os.Getwd()
		if err != nil {
			return nil, fmt.Errorf("get working directory: %w", err)
		}
	}

	dir, err := filepath.Abs(startDir)
	if err != nil {
		return nil, err
	}

	for {
		storageCandidate := filepath.Join(dir, "storage")
		if info, err := os.Stat(storageCandidate); err == nil && info.IsDir() {
			return New(dir, storageCandidate), nil
		}
		if _, err := os.Stat(filepath.Join(dir, "mise.toml")); err == nil {
			if _, err2 := os.Stat(filepath.Join(dir, "website")); err2 == nil {
				return New(dir, storageCandidate), nil
			}
		}
		parent := filepath.Dir(dir)
		if parent == dir {
			break
		}
		dir = parent
	}

	return nil, fmt.Errorf("could not locate chatbeat repository root from %s (pass --root or --storage-dir, or set CHATBEAT_ROOT)", startDir)
}

func (s *Store) ProjectsDir() string {
	return filepath.Join(s.StorageDir, "projects")
}

func (s *Store) ProjectDir(projectSlug string) string {
	return filepath.Join(s.ProjectsDir(), projectSlug)
}

func (s *Store) EpisodesDir(projectSlug string) string {
	return filepath.Join(s.ProjectDir(projectSlug), "episodes")
}

func (s *Store) EpisodeDir(projectSlug, episodeSlug string) string {
	return filepath.Join(s.EpisodesDir(projectSlug), episodeSlug)
}

func (s *Store) ScriptPath(projectSlug, episodeSlug string) string {
	return filepath.Join(s.EpisodeDir(projectSlug, episodeSlug), "script.json")
}

func (s *Store) CharactersDir() string {
	return filepath.Join(s.StorageDir, "characters")
}

func (s *Store) CharactersFile() string {
	return filepath.Join(s.CharactersDir(), "characters.json")
}

func (s *Store) CharacterAvatarsDir() string {
	return filepath.Join(s.CharactersDir(), "avatars")
}

// Slugify mirrors website/vite.config.ts slugify().
func Slugify(input, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	s = nonASCIIRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if s == "" {
		return fallback
	}
	return s
}

func uniqueDirSlug(parentDir, base, fallback string) string {
	clean := Slugify(base, fallback)
	if _, err := os.Stat(filepath.Join(parentDir, clean)); os.IsNotExist(err) {
		return clean
	}
	for i := 2; ; i++ {
		candidate := fmt.Sprintf("%s-%d", clean, i)
		if _, err := os.Stat(filepath.Join(parentDir, candidate)); os.IsNotExist(err) {
			return candidate
		}
	}
}

func nowISO() string {
	return time.Now().UTC().Format("2006-01-02T15:04:05.000Z")
}

func randomHex(nBytes int) string {
	b := make([]byte, nBytes)
	if _, err := rand.Read(b); err != nil {
		return fmt.Sprintf("%x", time.Now().UnixNano())
	}
	return hex.EncodeToString(b)
}

// writeJSONAtomic writes pretty-printed JSON with trailing newline atomically via temp file + rename.
func writeJSONAtomic(path string, v any) error {
	if err := os.MkdirAll(filepath.Dir(path), 0o755); err != nil {
		return err
	}
	data, err := json.MarshalIndent(v, "", "  ")
	if err != nil {
		return err
	}
	data = append(data, '\n')

	tmp, err := os.CreateTemp(filepath.Dir(path), ".tmp-*")
	if err != nil {
		return err
	}
	tmpName := tmp.Name()
	if _, err := tmp.Write(data); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return err
	}
	if err := tmp.Sync(); err != nil {
		_ = tmp.Close()
		_ = os.Remove(tmpName)
		return err
	}
	if err := tmp.Close(); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	if err := os.Chmod(tmpName, 0o644); err != nil {
		_ = os.Remove(tmpName)
		return err
	}
	return os.Rename(tmpName, path)
}

func copyFile(src, dst string) error {
	if err := os.MkdirAll(filepath.Dir(dst), 0o755); err != nil {
		return err
	}
	in, err := os.Open(src)
	if err != nil {
		return err
	}
	defer in.Close()

	out, err := os.Create(dst)
	if err != nil {
		return err
	}
	defer out.Close()

	if _, err := io.Copy(out, in); err != nil {
		return err
	}
	return out.Sync()
}

func copyDir(src, dst string) error {
	entries, err := os.ReadDir(src)
	if err != nil {
		return err
	}
	if err := os.MkdirAll(dst, 0o755); err != nil {
		return err
	}
	for _, entry := range entries {
		srcPath := filepath.Join(src, entry.Name())
		dstPath := filepath.Join(dst, entry.Name())
		if entry.IsDir() {
			if err := copyDir(srcPath, dstPath); err != nil {
				return err
			}
		} else {
			if err := copyFile(srcPath, dstPath); err != nil {
				return err
			}
		}
	}
	return nil
}

func fileExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && !info.IsDir()
}

func dirExists(path string) bool {
	info, err := os.Stat(path)
	return err == nil && info.IsDir()
}
