package cli

import (
	"bytes"
	"encoding/json"
	"io"
	"os"
	"path/filepath"
	"strings"
	"testing"

	"chatbeat/cli/internal/server"
	"chatbeat/cli/internal/store"
	"chatbeat/cli/internal/version"
)

func runCLI(t *testing.T, rootDir string, stdin string, isTTY bool, renderFn RenderRunner, args ...string) (int, string, string) {
	t.Helper()
	var stdout, stderr bytes.Buffer
	app := &App{
		Stdin:        strings.NewReader(stdin),
		Stdout:       &stdout,
		Stderr:       &stderr,
		IsTTY:        isTTY,
		RenderRunner: renderFn,
	}
	fullArgs := append([]string{"--root", rootDir}, args...)
	code := app.Execute(fullArgs)
	return code, stdout.String(), stderr.String()
}

func TestCLI_EndToEndAndConfirmationGuard(t *testing.T) {
	root := t.TempDir()

	// 1. Create project (non-TTY auto JSON)
	code, out, _ := runCLI(t, root, "", false, nil, "project", "create", "--name", "职场反杀", "--slug", "office")
	if code != ExitOK {
		t.Fatalf("project create failed (%d): %s", code, out)
	}
	var createProjResp map[string]any
	if err := json.Unmarshal([]byte(out), &createProjResp); err != nil {
		t.Fatalf("expected JSON output in non-TTY mode, got: %s", out)
	}
	if createProjResp["ok"] != true {
		t.Fatalf("expected ok=true, got %+v", createProjResp)
	}

	// 2. Create character and episode
	code, out, _ = runCLI(t, root, "", false, nil, "character", "create", "--nickname", "老板", "--id", "boss", "--project", "office")
	if code != ExitOK {
		t.Fatalf("character create failed (%d): %s", code, out)
	}
	code, out, _ = runCLI(t, root, "", false, nil, "episode", "create", "office", "--title", "第1集", "--slug", "ep-1")
	if code != ExitOK {
		t.Fatalf("episode create failed (%d): %s", code, out)
	}

	// 3. Validate existing episode script
	code, out, _ = runCLI(t, root, "", false, nil, "episode", "script", "validate", "office/ep-1")
	if code != ExitOK {
		t.Fatalf("script validate failed (%d): %s", code, out)
	}

	// 4. script set rejects invalid script BEFORE confirmation
	invalidScript := `{"slug":"ep-1","title":"","theme":"bad","fps":0,"width":0,"height":0,"durationSec":0,"participants":{},"scenes":[],"lyrics":[]}`
	code, out, _ = runCLI(t, root, invalidScript, false, nil, "episode", "script", "set", "office/ep-1", "-f", "-")
	if code != ExitGeneralError {
		t.Fatalf("expected exit code 1 for invalid script, got %d: %s", code, out)
	}
	if !strings.Contains(out, "VALIDATION_FAILED") {
		t.Fatalf("expected VALIDATION_FAILED in output, got: %s", out)
	}

	// 5. script set with valid script requires --yes in non-TTY (exit code 3)
	code, scriptJSON, _ := runCLI(t, root, "", false, nil, "episode", "script", "get", "office/ep-1")
	if code != ExitOK {
		t.Fatalf("script get failed (%d): %s", code, scriptJSON)
	}
	code, out, _ = runCLI(t, root, scriptJSON, false, nil, "episode", "script", "set", "office/ep-1", "-f", "-")
	if code != ExitConfirmRequired {
		t.Fatalf("expected exit code 3 (CONFIRMATION_REQUIRED), got %d: %s", code, out)
	}
	if !strings.Contains(out, "CONFIRMATION_REQUIRED") {
		t.Fatalf("expected CONFIRMATION_REQUIRED payload, got: %s", out)
	}

	// 6. script set succeeds with --yes
	code, out, _ = runCLI(t, root, scriptJSON, false, nil, "episode", "script", "set", "office/ep-1", "-f", "-", "--yes")
	if code != ExitOK {
		t.Fatalf("script set --yes failed (%d): %s", code, out)
	}

	// 7. episode render invokes injected runner with normalized options
	var renderedRef string
	var renderedOpts server.RenderOptions
	mockRender := func(st *store.Store, ref *store.EpisodeRef, opts server.RenderOptions, stdout, stderr io.Writer) error {
		renderedRef = ref.String()
		renderedOpts = opts
		return nil
	}
	code, out, _ = runCLI(t, root, "", false, mockRender, "episode", "render", "ep-1", "--fps", "60", "--concurrency", "8", "--encoder", "x264", "--no-cache")
	if code != ExitOK {
		t.Fatalf("episode render failed (%d): %s", code, out)
	}
	if renderedRef != "office/ep-1" || renderedOpts.FPS != 60 || renderedOpts.Concurrency != 8 || renderedOpts.Encoder != "x264" || !renderedOpts.NoCache {
		t.Fatalf("unexpected render call: ref=%s opts=%+v", renderedRef, renderedOpts)
	}

	// Invalid encoder rejected cleanly
	code, _, _ = runCLI(t, root, "", false, mockRender, "episode", "render", "ep-1", "--encoder", "bogus")
	if code != ExitGeneralError {
		t.Fatalf("expected error for invalid encoder, got code=%d", code)
	}

	// 8. episode audio add + delete guard
	audioFile := filepath.Join(t.TempDir(), "bgm.mp3")
	if err := os.WriteFile(audioFile, []byte("mp3data"), 0o644); err != nil {
		t.Fatal(err)
	}
	code, out, _ = runCLI(t, root, "", false, nil, "episode", "audio", "add", "office/ep-1", audioFile, "--activate")
	if code != ExitOK {
		t.Fatalf("audio add failed (%d): %s", code, out)
	}
	var addAudioResp struct {
		AudioVersion struct {
			ID string `json:"id"`
		} `json:"audioVersion"`
	}
	if err := json.Unmarshal([]byte(out), &addAudioResp); err != nil {
		t.Fatalf("parse audio add output: %v", err)
	}
	code, _, _ = runCLI(t, root, "", false, nil, "episode", "audio", "delete", "office/ep-1", addAudioResp.AudioVersion.ID)
	if code != ExitConfirmRequired {
		t.Fatalf("expected exit 3 for audio delete without --yes, got %d", code)
	}
	code, out, _ = runCLI(t, root, "", false, nil, "episode", "audio", "delete", "office/ep-1", addAudioResp.AudioVersion.ID, "--yes")
	if code != ExitOK {
		t.Fatalf("audio delete --yes failed (%d): %s", code, out)
	}

	// 9. project delete guard (exit 3 without --yes, exit 0 with --yes)
	code, _, _ = runCLI(t, root, "", false, nil, "project", "delete", "office")
	if code != ExitConfirmRequired {
		t.Fatalf("expected exit 3 for project delete without --yes, got %d", code)
	}
	code, out, _ = runCLI(t, root, "", false, nil, "project", "delete", "office", "-y")
	if code != ExitOK {
		t.Fatalf("project delete -y failed (%d): %s", code, out)
	}
}

func TestCLI_VersionCommandAndFlags(t *testing.T) {
	injected := &version.Info{
		Version: "v0.4.2",
		Mode:    "build",
		Tag:     "v0.4.2",
		Branch:  "main",
		Commit:  "abc1234",
		Dirty:   false,
	}

	run := func(isTTY bool, args ...string) (int, string, string) {
		var stdout, stderr bytes.Buffer
		app := &App{
			Stdin:       strings.NewReader(""),
			Stdout:      &stdout,
			Stderr:      &stderr,
			IsTTY:       isTTY,
			VersionInfo: injected,
		}
		return app.Execute(args), stdout.String(), stderr.String()
	}

	// TTY plain text via version subcommand and -v / --version flags
	for _, args := range [][]string{{"version"}, {"--version"}, {"-v"}} {
		code, out, _ := run(true, args...)
		if code != ExitOK {
			t.Fatalf("args %v failed (%d): %s", args, code, out)
		}
		if strings.TrimSpace(out) != "v0.4.2" {
			t.Fatalf("args %v expected v0.4.2, got %q", args, out)
		}
	}

	// JSON output via --json (TTY) and non-TTY auto JSON
	for _, tc := range []struct {
		isTTY bool
		args  []string
	}{
		{true, []string{"version", "--json"}},
		{true, []string{"--version", "--json"}},
		{false, []string{"version"}},
		{false, []string{"-v"}},
	} {
		code, out, _ := run(tc.isTTY, tc.args...)
		if code != ExitOK {
			t.Fatalf("args %v (tty=%v) failed (%d): %s", tc.args, tc.isTTY, code, out)
		}
		var got version.Info
		if err := json.Unmarshal([]byte(out), &got); err != nil {
			t.Fatalf("args %v invalid JSON: %v\n%s", tc.args, err, out)
		}
		if got != *injected {
			t.Fatalf("args %v mismatch: got %+v want %+v", tc.args, got, *injected)
		}
	}
}

func TestCLI_BrandBannerInHelp(t *testing.T) {
	run := func(isTTY bool, args ...string) (int, string) {
		var stdout, stderr bytes.Buffer
		app := &App{
			Stdin:  strings.NewReader(""),
			Stdout: &stdout,
			Stderr: &stderr,
			IsTTY:  isTTY,
		}
		return app.Execute(args), stdout.String()
	}

	// Root help & bare invocation show the compact Beat Note mark in TTY mode
	for _, args := range [][]string{{}, {"--help"}} {
		code, out := run(true, args...)
		if code != ExitOK {
			t.Fatalf("args %v failed (%d): %s", args, code, out)
		}
		if !strings.Contains(out, "╭────┤  ╰  ChatBeat") || !strings.Contains(out, "╰─┬──╯") {
			t.Fatalf("args %v expected Beat Note banner in TTY help, got:\n%s", args, out)
		}
	}

	// Hidden in non-TTY and --json modes
	for _, tc := range []struct {
		isTTY bool
		args  []string
	}{
		{false, []string{"--help"}},
		{false, []string{}},
		{true, []string{"--json", "--help"}},
	} {
		code, out := run(tc.isTTY, tc.args...)
		if code != ExitOK {
			t.Fatalf("args %v (tty=%v) failed (%d): %s", tc.args, tc.isTTY, code, out)
		}
		if strings.Contains(out, "╭────┤") {
			t.Fatalf("args %v (tty=%v) expected banner hidden, got:\n%s", tc.args, tc.isTTY, out)
		}
	}
}
