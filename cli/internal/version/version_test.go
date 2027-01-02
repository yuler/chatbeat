package version

import (
	"encoding/json"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"testing"
)

func initTempGitRepo(t *testing.T) string {
	t.Helper()
	dir := t.TempDir()
	mustGit(t, dir, "init", "-b", "main")
	mustGit(t, dir, "config", "user.email", "test@example.com")
	mustGit(t, dir, "config", "user.name", "Test User")
	if err := os.WriteFile(filepath.Join(dir, "README.md"), []byte("hello\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	mustGit(t, dir, "add", "README.md")
	mustGit(t, dir, "commit", "-m", "initial commit")
	return dir
}

func mustGit(t *testing.T, dir string, args ...string) string {
	t.Helper()
	cmd := exec.Command("git", append([]string{"-C", dir}, args...)...)
	out, err := cmd.CombinedOutput()
	if err != nil {
		t.Fatalf("git %v failed: %v\n%s", args, err, string(out))
	}
	return strings.TrimSpace(string(out))
}

func TestResolveDev_BranchCommitDirtyAndOverride(t *testing.T) {
	t.Setenv("CHATBEAT_VERSION", "")
	repo := initTempGitRepo(t)
	sha := mustGit(t, repo, "rev-parse", "--short=7", "HEAD")

	// Clean repo with no tag
	info := ResolveDev(repo)
	if info.Version != "main@"+sha {
		t.Fatalf("expected main@%s, got %q", sha, info.Version)
	}
	if info.Mode != "dev" || info.Branch != "main" || info.Commit != sha || info.Dirty || info.Tag != "" {
		t.Fatalf("unexpected info: %+v", info)
	}

	// Add v* tag: dev mode still displays branch@sha, while exposing tag metadata
	mustGit(t, repo, "tag", "v0.2.0")
	info = ResolveDev(repo)
	if info.Version != "main@"+sha {
		t.Fatalf("dev mode should stay branch@sha even with tag, got %q", info.Version)
	}
	if info.Tag != "v0.2.0" {
		t.Fatalf("expected tag v0.2.0, got %q", info.Tag)
	}

	// Dirty working tree appends -dirty
	if err := os.WriteFile(filepath.Join(repo, "README.md"), []byte("changed\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	info = ResolveDev(repo)
	if info.Version != "main@"+sha+"-dirty" || !info.Dirty {
		t.Fatalf("expected dirty suffix, got %+v", info)
	}

	// CHATBEAT_VERSION override
	t.Setenv("CHATBEAT_VERSION", "v9.9.9-custom")
	info = ResolveDev(repo)
	if info.Version != "v9.9.9-custom" || info.Mode != "override" {
		t.Fatalf("expected override version, got %+v", info)
	}
}

func TestVersionScript_ModesTagsDirtyAndOverride(t *testing.T) {
	scriptPath, err := filepath.Abs(filepath.Join("..", "..", "..", "scripts", "version.sh"))
	if err != nil {
		t.Fatal(err)
	}
	if _, err := os.Stat(scriptPath); err != nil {
		t.Fatalf("version.sh not found at %s: %v", scriptPath, err)
	}

	runScript := func(dir, mode, override string) Info {
		t.Helper()
		cmd := exec.Command("bash", scriptPath, "--mode", mode, "--dir", dir, "--json")
		env := append(os.Environ(), "CHATBEAT_VERSION="+override)
		cmd.Env = env
		out, err := cmd.CombinedOutput()
		if err != nil {
			t.Fatalf("version.sh failed: %v\n%s", err, string(out))
		}
		var info Info
		if err := json.Unmarshal(out, &info); err != nil {
			t.Fatalf("invalid json from version.sh: %v\n%s", err, string(out))
		}
		return info
	}

	repo := initTempGitRepo(t)
	sha := mustGit(t, repo, "rev-parse", "--short=7", "HEAD")

	// No tag yet: both dev and build fall back to branch@sha
	if got := runScript(repo, "dev", ""); got.Version != "main@"+sha || got.Mode != "dev" {
		t.Fatalf("dev without tag: %+v", got)
	}
	if got := runScript(repo, "build", ""); got.Version != "main@"+sha || got.Mode != "build" {
		t.Fatalf("build without tag: %+v", got)
	}

	// Non-v tag is ignored
	mustGit(t, repo, "tag", "release-1")
	if got := runScript(repo, "build", ""); got.Version != "main@"+sha || got.Tag != "" {
		t.Fatalf("non-v tag should be ignored: %+v", got)
	}

	// v* tag used in build mode, while dev stays branch@sha
	mustGit(t, repo, "tag", "v0.3.1")
	if got := runScript(repo, "build", ""); got.Version != "v0.3.1" || got.Tag != "v0.3.1" || got.Dirty {
		t.Fatalf("build with v* tag: %+v", got)
	}
	if got := runScript(repo, "dev", ""); got.Version != "main@"+sha || got.Tag != "v0.3.1" {
		t.Fatalf("dev with v* tag: %+v", got)
	}

	// Subsequent commit still resolves nearest v* tag in build mode
	if err := os.WriteFile(filepath.Join(repo, "next.txt"), []byte("2\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	mustGit(t, repo, "add", "next.txt")
	mustGit(t, repo, "commit", "-m", "second commit")
	sha2 := mustGit(t, repo, "rev-parse", "--short=7", "HEAD")
	if got := runScript(repo, "build", ""); got.Version != "v0.3.1" || got.Commit != sha2 {
		t.Fatalf("build after tag should use nearest v* tag: %+v", got)
	}
	if got := runScript(repo, "dev", ""); got.Version != "main@"+sha2 {
		t.Fatalf("dev after tag should use branch@sha2: %+v", got)
	}

	// Dirty working tree appends -dirty even when tag is matched
	if err := os.WriteFile(filepath.Join(repo, "next.txt"), []byte("modified\n"), 0o644); err != nil {
		t.Fatal(err)
	}
	if got := runScript(repo, "build", ""); got.Version != "v0.3.1-dirty" || !got.Dirty {
		t.Fatalf("dirty build with tag should append -dirty: %+v", got)
	}
	if got := runScript(repo, "dev", ""); got.Version != "main@"+sha2+"-dirty" || !got.Dirty {
		t.Fatalf("dirty dev should append -dirty: %+v", got)
	}

	// Override env wins
	if got := runScript(repo, "build", "v1.0.0-rc.1"); got.Version != "v1.0.0-rc.1" || got.Mode != "override" {
		t.Fatalf("override failed: %+v", got)
	}
}
