package version

import (
	"os"
	"os/exec"
	"strings"
	"sync"
)

// Build-time variables injected via Go -ldflags during `mise run cli:build`.
var (
	Version = ""
	Mode    = ""
	Tag     = ""
	Branch  = ""
	Commit  = ""
	Dirty   = ""
)

// Info describes the resolved Chatbeat version metadata.
type Info struct {
	Version string `json:"version"`
	Mode    string `json:"mode"`
	Tag     string `json:"tag"`
	Branch  string `json:"branch"`
	Commit  string `json:"commit"`
	Dirty   bool   `json:"dirty"`
}

var (
	currentOnce sync.Once
	currentInfo Info
)

// Current returns the process version info.
// Built binaries with ldflags return the injected metadata without invoking git.
// Uninjected dev runs (e.g. `go run`) resolve local git branch + commit dynamically.
func Current() Info {
	currentOnce.Do(func() {
		currentInfo = Resolve("")
	})
	return currentInfo
}

// Resolve computes version info using build-time ldflags if present,
// or falls back to local dev git probing in dir (defaulting to cwd).
func Resolve(dir string) Info {
	if Version != "" {
		mode := Mode
		if mode == "" {
			mode = "build"
		}
		return Info{
			Version: Version,
			Mode:    mode,
			Tag:     Tag,
			Branch:  Branch,
			Commit:  Commit,
			Dirty:   strings.EqualFold(Dirty, "true"),
		}
	}
	return ResolveDev(dir)
}

// ResolveDev resolves dev-mode version metadata directly from git in dir
// (matching scripts/version.sh --mode dev semantics).
func ResolveDev(dir string) Info {
	override := strings.TrimSpace(os.Getenv("CHATBEAT_VERSION"))

	var tag, branch, commit string
	var dirty bool

	if _, err := exec.LookPath("git"); err == nil {
		if _, err := runGit(dir, "rev-parse", "--is-inside-work-tree"); err == nil {
			commit, _ = runGit(dir, "rev-parse", "--short=7", "HEAD")
			branch, _ = runGit(dir, "symbolic-ref", "--quiet", "--short", "HEAD")
			if branch == "" {
				if ref := strings.TrimSpace(os.Getenv("GITHUB_HEAD_REF")); ref != "" {
					branch = ref
				} else if strings.TrimSpace(os.Getenv("GITHUB_REF_TYPE")) == "branch" {
					if ref := strings.TrimSpace(os.Getenv("GITHUB_REF_NAME")); ref != "" {
						branch = ref
					}
				}
				if branch == "" && commit != "" {
					branch = "detached"
				}
			}
			tag, _ = runGit(dir, "describe", "--tags", "--abbrev=0", "--match", "v*")
			if statusOut, err := runGit(dir, "status", "--porcelain"); err == nil && statusOut != "" {
				dirty = true
			}
		}
	}

	dirtySuffix := ""
	if dirty {
		dirtySuffix = "-dirty"
	}

	if override != "" {
		return Info{
			Version: override,
			Mode:    "override",
			Tag:     tag,
			Branch:  branch,
			Commit:  commit,
			Dirty:   dirty,
		}
	}

	if commit != "" {
		branchLabel := branch
		if branchLabel == "" {
			branchLabel = "detached"
		}
		return Info{
			Version: branchLabel + "@" + commit + dirtySuffix,
			Mode:    "dev",
			Tag:     tag,
			Branch:  branch,
			Commit:  commit,
			Dirty:   dirty,
		}
	}

	return Info{
		Version: "dev",
		Mode:    "dev",
		Tag:     tag,
		Branch:  branch,
		Commit:  commit,
		Dirty:   dirty,
	}
}

func runGit(dir string, args ...string) (string, error) {
	cmdArgs := make([]string, 0, len(args)+2)
	if dir != "" {
		cmdArgs = append(cmdArgs, "-C", dir)
	}
	cmdArgs = append(cmdArgs, args...)
	cmd := exec.Command("git", cmdArgs...)
	out, err := cmd.Output()
	if err != nil {
		return "", err
	}
	return strings.TrimSpace(string(out)), nil
}
