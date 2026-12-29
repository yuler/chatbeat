package cli

import (
	"encoding/json"
	"fmt"
	"io"
	"os"
	"path/filepath"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/store"
)

func newDBCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "db",
		Short: "Database migration, export, and import commands",
	}

	cmd.AddCommand(
		newDBMigrateJSONCmd(a),
		newDBMigrateMediaCmd(a),
		newDBExportCmd(a),
		newDBImportCmd(a),
	)
	return cmd
}

func newDBMigrateJSONCmd(a *App) *cobra.Command {
	var keepLegacy bool
	cmd := &cobra.Command{
		Use:   "migrate-json",
		Short: "Import legacy storage/ JSON files (characters.json, project.json, script.json) into SQLite",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			res, err := st.MigrateFromLegacyJSON(!keepLegacy)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "db": st.DBPath, "migration": res}, func(w io.Writer) {
				fmt.Fprintf(w, "Migrated to %s: %d character(s), %d project(s), %d episode(s), %d legacy JSON file(s) removed.\n",
					st.DBPath, res.CharactersImported, res.ProjectsImported, res.EpisodesImported, len(res.RemovedFiles))
			})
		},
	}
	cmd.Flags().BoolVar(&keepLegacy, "keep-legacy", false, "Keep legacy JSON files on disk after importing")
	return cmd
}

func newDBMigrateMediaCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "migrate-media",
		Short: "Flatten legacy storage/projects/ and storage/characters/ media into storage/{avatars,audio,images,renders}/",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			res, err := st.MigrateToFlatMedia()
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "migration": res}, func(w io.Writer) {
				fmt.Fprintf(w, "Flattened storage media: %d avatar(s), %d audio, %d image(s), %d render(s) moved; %d episode(s) updated.\n",
					res.AvatarsMoved, res.AudioMoved, res.ImagesMoved, res.RendersMoved, res.EpisodesUpdated)
			})
		},
	}
}

func newDBExportCmd(a *App) *cobra.Command {
	var outputPath string
	cmd := &cobra.Command{
		Use:   "export",
		Short: "Export the SQLite database to a portable JSON snapshot",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			snap, err := st.ExportSnapshot()
			if err != nil {
				return err
			}
			if outputPath == "" || outputPath == "-" {
				return a.writeJSON(a.Stdout, snap)
			}
			data, err := json.MarshalIndent(snap, "", "  ")
			if err != nil {
				return err
			}
			data = append(data, '\n')
			if err := os.MkdirAll(filepath.Dir(outputPath), 0o755); err != nil {
				return err
			}
			if err := os.WriteFile(outputPath, data, 0o644); err != nil {
				return err
			}
			return a.Output(map[string]any{
				"ok":         true,
				"output":     outputPath,
				"characters": len(snap.Characters),
				"projects":   len(snap.Projects),
			}, func(w io.Writer) {
				fmt.Fprintf(w, "Exported %d character(s) and %d project(s) to %s\n",
					len(snap.Characters), len(snap.Projects), outputPath)
			})
		},
	}
	cmd.Flags().StringVarP(&outputPath, "output", "o", "-", "Output JSON file path, or '-' for stdout")
	return cmd
}

func newDBImportCmd(a *App) *cobra.Command {
	var filePath string
	var replace bool
	cmd := &cobra.Command{
		Use:   "import",
		Short: "Import a JSON snapshot into SQLite",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			raw, err := readFileOrStdin(filePath, a.Stdin)
			if err != nil {
				return fmt.Errorf("read snapshot: %w", err)
			}
			var snap store.Snapshot
			if err := json.Unmarshal(raw, &snap); err != nil {
				return fmt.Errorf("invalid snapshot JSON: %w", err)
			}
			if replace {
				desc := fmt.Sprintf("Replace all SQLite records in %s with snapshot (%d characters, %d projects)",
					st.DBPath, len(snap.Characters), len(snap.Projects))
				if err := a.Confirm("db import --replace", st.DBPath, desc); err != nil {
					return err
				}
			}
			res, err := st.ImportSnapshot(&snap, replace)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "imported": res}, func(w io.Writer) {
				fmt.Fprintf(w, "Imported %d character(s), %d project(s), %d episode(s) into %s\n",
					res.CharactersImported, res.ProjectsImported, res.EpisodesImported, st.DBPath)
			})
		},
	}
	cmd.Flags().StringVarP(&filePath, "file", "f", "-", "Snapshot JSON file path, or '-' for stdin")
	cmd.Flags().BoolVar(&replace, "replace", false, "Clear existing DB records before importing")
	return cmd
}
