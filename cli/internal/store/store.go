package store

import (
	"crypto/rand"
	"database/sql"
	"encoding/hex"
	"errors"
	"fmt"
	"io"
	"os"
	"path/filepath"
	"regexp"
	"strings"
	"time"

	_ "modernc.org/sqlite"
)

var (
	SlugRegexp = regexp.MustCompile(`^[a-z0-9][a-z0-9_-]*$`)
	nonASCIIRe = regexp.MustCompile(`[^a-z0-9]+`)

	ErrNotFound = errors.New("not found")
	ErrConflict = errors.New("already exists")
	ErrInvalid  = errors.New("invalid input")
)

// Store provides SQLite + filesystem media access to Chatbeat's storage/ directory.
type Store struct {
	RepoRoot   string
	StorageDir string
	DBPath     string
	db         *sql.DB
}

// Open initializes a SQLite-backed Store at storageDir (and dbPath if non-empty,
// otherwise <storageDir>/chatbeat.db). It applies embedded schema migrations and
// automatically imports legacy JSON files if the database is empty.
func Open(repoRoot, storageDir, dbPath string) (*Store, error) {
	if dbPath == "" {
		dbPath = filepath.Join(storageDir, "chatbeat.db")
	}
	if err := os.MkdirAll(filepath.Dir(dbPath), 0o755); err != nil {
		return nil, fmt.Errorf("create db parent directory: %w", err)
	}

	db, err := sql.Open("sqlite", dbPath)
	if err != nil {
		return nil, fmt.Errorf("open sqlite %s: %w", dbPath, err)
	}

	// Single writer connection avoids SQLITE_BUSY under concurrent goroutines in Go.
	db.SetMaxOpenConns(1)

	pragmas := []string{
		`PRAGMA journal_mode = WAL`,
		`PRAGMA foreign_keys = ON`,
		`PRAGMA busy_timeout = 5000`,
		`PRAGMA synchronous = NORMAL`,
	}
	for _, p := range pragmas {
		if _, err := db.Exec(p); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("exec %s: %w", p, err)
		}
	}

	if err := runMigrations(db); err != nil {
		_ = db.Close()
		return nil, err
	}

	st := &Store{
		RepoRoot:   repoRoot,
		StorageDir: storageDir,
		DBPath:     dbPath,
		db:         db,
	}

	// Auto-migrate legacy JSON files once when the database is empty.
	if empty, err := st.isEmpty(); err == nil && empty && st.hasLegacyJSON() {
		if _, err := st.MigrateFromLegacyJSON(true); err != nil {
			_ = db.Close()
			return nil, fmt.Errorf("auto-migrate legacy json: %w", err)
		}
	}

	return st, nil
}

// Close closes the underlying SQLite database connection.
func (s *Store) Close() error {
	if s == nil || s.db == nil {
		return nil
	}
	return s.db.Close()
}

// DB exposes the underlying *sql.DB for diagnostics or tests.
func (s *Store) DB() *sql.DB {
	return s.db
}

func (s *Store) isEmpty() (bool, error) {
	var pCount, cCount int
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM projects`).Scan(&pCount); err != nil {
		return false, err
	}
	if err := s.db.QueryRow(`SELECT COUNT(*) FROM characters`).Scan(&cCount); err != nil {
		return false, err
	}
	return pCount == 0 && cCount == 0, nil
}

// Discover resolves the repository root, storage directory, and DB path from explicit flags,
// environment variables, or by walking upward from startDir, then opens the SQLite store.
func Discover(rootFlag, storageFlag, dbFlag, startDir string) (*Store, error) {
	if storageFlag == "" {
		storageFlag = strings.TrimSpace(os.Getenv("CHATBEAT_STORAGE_DIR"))
	}
	if rootFlag == "" {
		rootFlag = strings.TrimSpace(os.Getenv("CHATBEAT_ROOT"))
	}
	if dbFlag == "" {
		dbFlag = strings.TrimSpace(os.Getenv("CHATBEAT_DB"))
	}

	var repoRoot, storageDir string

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
		repoRoot, storageDir = absRoot, sd
	} else if storageFlag != "" {
		absStorage, err := filepath.Abs(storageFlag)
		if err != nil {
			return nil, fmt.Errorf("resolve storage dir: %w", err)
		}
		repoRoot, storageDir = filepath.Dir(absStorage), absStorage
	} else {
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
				repoRoot, storageDir = dir, storageCandidate
				break
			}
			if _, err := os.Stat(filepath.Join(dir, "mise.toml")); err == nil {
				if _, err2 := os.Stat(filepath.Join(dir, "website")); err2 == nil {
					repoRoot, storageDir = dir, storageCandidate
					break
				}
			}
			parent := filepath.Dir(dir)
			if parent == dir {
				break
			}
			dir = parent
		}

		if storageDir == "" {
			return nil, fmt.Errorf("could not locate chatbeat repository root from %s (pass --root or --storage-dir, or set CHATBEAT_ROOT)", startDir)
		}
	}

	if dbFlag != "" && !filepath.IsAbs(dbFlag) {
		absDB, err := filepath.Abs(dbFlag)
		if err != nil {
			return nil, fmt.Errorf("resolve db path: %w", err)
		}
		dbFlag = absDB
	}

	return Open(repoRoot, storageDir, dbFlag)
}

func (s *Store) AvatarsDir() string {
	return filepath.Join(s.StorageDir, "avatars")
}

func (s *Store) AudioDir() string {
	return filepath.Join(s.StorageDir, "audio")
}

func (s *Store) ImagesDir() string {
	return filepath.Join(s.StorageDir, "images")
}

func (s *Store) RendersDir() string {
	return filepath.Join(s.StorageDir, "renders")
}

func (s *Store) RenderOutputPath(projectSlug, episodeSlug string) string {
	return filepath.Join(s.RendersDir(), fmt.Sprintf("%s__%s.mp4", projectSlug, episodeSlug))
}

func (s *Store) RenderOutputRelPath(projectSlug, episodeSlug string) string {
	return fmt.Sprintf("storage/renders/%s__%s.mp4", projectSlug, episodeSlug)
}

func episodeAssetPrefix(projectSlug, episodeSlug string) string {
	return fmt.Sprintf("%s__%s__", projectSlug, episodeSlug)
}

// Legacy path helpers retained for migrating old storage/ layouts.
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

func (s *Store) LegacyCharacterAvatarsDir() string {
	return filepath.Join(s.CharactersDir(), "avatars")
}

// Slugify mirrors the canonical slug generation rules.
func Slugify(input, fallback string) string {
	s := strings.ToLower(strings.TrimSpace(input))
	s = nonASCIIRe.ReplaceAllString(s, "-")
	s = strings.Trim(s, "-")
	if s == "" {
		return fallback
	}
	return s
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
