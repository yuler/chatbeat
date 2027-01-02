package cli

import (
	"bufio"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"os"
	"strings"
	"text/tabwriter"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/server"
	"chatbeat/cli/internal/store"
	"chatbeat/cli/internal/version"
)

const (
	ExitOK              = 0
	ExitGeneralError    = 1
	ExitConfirmRequired = 3
)

// ExitError carries a specific process exit code and optional structured payload.
type ExitError struct {
	Code    int
	Message string
	Payload any
}

func (e *ExitError) Error() string {
	if e.Message != "" {
		return e.Message
	}
	return fmt.Sprintf("exit code %d", e.Code)
}

// RenderRunner executes an episode render (injectable for tests).
type RenderRunner func(st *store.Store, ref *store.EpisodeRef, opts server.RenderOptions, stdout, stderr io.Writer) error

// App encapsulates CLI IO, global flags, and dependencies.
type App struct {
	Stdin        io.Reader
	Stdout       io.Writer
	Stderr       io.Writer
	IsTTY        bool
	ForceJSON    bool
	Yes          bool
	RootDir      string
	StorageDir   string
	DBPath       string
	RenderRunner RenderRunner
	VersionInfo  *version.Info

	openedStore *store.Store
}

// NewDefaultApp constructs an App wired to standard OS streams.
func NewDefaultApp() *App {
	isTTY := false
	if fi, err := os.Stdout.Stat(); err == nil {
		isTTY = (fi.Mode() & os.ModeCharDevice) != 0
	}
	return &App{
		Stdin:        os.Stdin,
		Stdout:       os.Stdout,
		Stderr:       os.Stderr,
		IsTTY:        isTTY,
		RenderRunner: defaultRenderRunner,
	}
}

func defaultRenderRunner(st *store.Store, ref *store.EpisodeRef, opts server.RenderOptions, stdout, stderr io.Writer) error {
	return server.RenderEpisodeSync(st, ref, opts, stdout, stderr)
}

func (a *App) useJSON() bool {
	return a.ForceJSON || !a.IsTTY
}

func (a *App) store() (*store.Store, error) {
	if a.openedStore != nil {
		return a.openedStore, nil
	}
	st, err := store.Discover(a.RootDir, a.StorageDir, a.DBPath, "")
	if err != nil {
		return nil, err
	}
	a.openedStore = st
	return st, nil
}

func (a *App) closeStore() {
	if a.openedStore != nil {
		_ = a.openedStore.Close()
		a.openedStore = nil
	}
}

func (a *App) writeJSON(w io.Writer, v any) error {
	enc := json.NewEncoder(w)
	enc.SetIndent("", "  ")
	enc.SetEscapeHTML(false)
	return enc.Encode(v)
}

// Output writes JSON when in non-TTY or --json mode, or calls humanFn otherwise.
func (a *App) Output(payload any, humanFn func(w io.Writer)) error {
	if a.useJSON() {
		return a.writeJSON(a.Stdout, payload)
	}
	humanFn(a.Stdout)
	return nil
}

// Confirm guards destructive or overwrite operations.
func (a *App) Confirm(action, target, summary string) error {
	if a.Yes {
		return nil
	}
	if !a.IsTTY {
		return &ExitError{
			Code:    ExitConfirmRequired,
			Message: fmt.Sprintf("CONFIRMATION_REQUIRED: %s (%s) — %s", action, target, summary),
			Payload: map[string]any{
				"error":   "CONFIRMATION_REQUIRED",
				"action":  action,
				"target":  target,
				"summary": summary,
				"hint":    "Re-run with --yes (-y) after confirming.",
			},
		}
	}

	fmt.Fprintf(a.Stderr, "Confirm %s on %s: %s\nProceed? [y/N]: ", action, target, summary)
	reader := bufio.NewReader(a.Stdin)
	line, err := reader.ReadString('\n')
	if err != nil && !errors.Is(err, io.EOF) {
		return err
	}
	ans := strings.ToLower(strings.TrimSpace(line))
	if ans != "y" && ans != "yes" {
		return fmt.Errorf("aborted by user")
	}
	return nil
}

func newTabWriter(w io.Writer) *tabwriter.Writer {
	return tabwriter.NewWriter(w, 0, 0, 2, ' ', 0)
}

// NewRootCmd builds the Cobra command tree for chatbeat.
func NewRootCmd(a *App) *cobra.Command {
	var showVersion bool

	root := &cobra.Command{
		Use:           "chatbeat",
		Short:         "ChatBeat CLI for managing projects, characters, episodes, scripts, audio, and renders",
		SilenceUsage:  true,
		SilenceErrors: true,
		RunE: func(cmd *cobra.Command, args []string) error {
			if showVersion {
				return a.outputVersion()
			}
			return cmd.Help()
		},
	}

	root.SetOut(a.Stdout)
	root.SetErr(a.Stderr)
	root.SetIn(a.Stdin)

	defaultHelp := root.HelpFunc()
	root.SetHelpFunc(func(cmd *cobra.Command, args []string) {
		if cmd == root && !a.useJSON() {
			fmt.Fprintf(cmd.OutOrStdout(), "%s\n\n", BrandBanner(""))
		}
		defaultHelp(cmd, args)
	})

	root.Flags().BoolVarP(&showVersion, "version", "v", false, "Print version information")
	root.PersistentFlags().BoolVar(&a.ForceJSON, "json", false, "Output structured JSON (auto-enabled when stdout is not a TTY)")
	root.PersistentFlags().BoolVarP(&a.Yes, "yes", "y", false, "Confirm destructive or overwrite operations")
	root.PersistentFlags().StringVar(&a.RootDir, "root", "", "ChatBeat repository root directory (overrides CHATBEAT_ROOT)")
	root.PersistentFlags().StringVar(&a.StorageDir, "storage-dir", "", "ChatBeat storage directory (overrides CHATBEAT_STORAGE_DIR)")
	root.PersistentFlags().StringVar(&a.DBPath, "db", "", "SQLite database path (overrides CHATBEAT_DB, default: <storage>/chatbeat.db)")

	root.AddCommand(
		newProjectCmd(a),
		newCharacterCmd(a),
		newEpisodeCmd(a),
		newDBCmd(a),
		newServeCmd(a),
		newVersionCmd(a),
	)

	return root
}

// Execute runs the CLI with the provided arguments and returns the exit code.
func (a *App) Execute(args []string) int {
	defer a.closeStore()
	root := NewRootCmd(a)
	root.SetArgs(args)

	if err := root.Execute(); err != nil {
		var exitErr *ExitError
		if errors.As(err, &exitErr) {
			if a.useJSON() {
				if exitErr.Payload != nil {
					_ = a.writeJSON(a.Stdout, exitErr.Payload)
				} else {
					_ = a.writeJSON(a.Stdout, map[string]any{"error": exitErr.Error()})
				}
			} else {
				fmt.Fprintln(a.Stderr, exitErr.Error())
			}
			return exitErr.Code
		}

		if a.useJSON() {
			_ = a.writeJSON(a.Stdout, map[string]any{"error": err.Error()})
		} else {
			fmt.Fprintln(a.Stderr, "Error:", err.Error())
		}
		return ExitGeneralError
	}

	return ExitOK
}
