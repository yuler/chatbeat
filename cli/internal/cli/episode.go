package cli

import (
	"encoding/json"
	"fmt"
	"io"
	"os"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/server"
	"chatbeat/cli/internal/store"
)

func newEpisodeCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "episode",
		Aliases: []string{"episodes", "ep"},
		Short:   "Manage episodes, scripts, audio versions, and rendering",
	}

	cmd.AddCommand(
		newEpisodeListCmd(a),
		newEpisodeGetCmd(a),
		newEpisodeCreateCmd(a),
		newEpisodeUpdateCmd(a),
		newEpisodeDeleteCmd(a),
		newEpisodeScriptCmd(a),
		newEpisodeAudioCmd(a),
		newEpisodeRenderCmd(a),
	)
	return cmd
}

func newEpisodeListCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "list [projectSlug]",
		Short: "List episodes (all projects or a single project)",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			projectSlug := ""
			if len(args) == 1 {
				projectSlug = args[0]
			}
			eps, err := st.ListEpisodes(projectSlug)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"episodes": eps}, func(w io.Writer) {
				if len(eps) == 0 {
					fmt.Fprintln(w, "No episodes found.")
					return
				}
				tw := newTabWriter(w)
				fmt.Fprintln(tw, "REF\tTITLE\tTHEME\tDURATION\tSCENES\tVIDEO")
				for _, ep := range eps {
					fmt.Fprintf(tw, "%s/%s\t%s\t%s\t%.1fs\t%d\t%v\n",
						ep.ProjectSlug, ep.Slug, ep.Title, ep.Theme, ep.DurationSec, ep.SceneCount, ep.HasVideo)
				}
				_ = tw.Flush()
			})
		},
	}
}

func newEpisodeGetCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "get <ref>",
		Short: "Get episode summary and metadata (<project>/<episode> or unique <episode>)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			ref, summary, script, err := st.GetEpisode(args[0])
			if err != nil {
				return err
			}
			payload := map[string]any{
				"ref":           ref.String(),
				"episode":       summary,
				"participants":  len(script.Participants),
				"audio":         script.Audio,
				"audioVersions": len(script.AudioVersions),
				"lyrics":        len(script.Lyrics),
				"effects":       len(script.Effects),
			}
			return a.Output(payload, func(w io.Writer) {
				fmt.Fprintf(w, "Ref:           %s\n", ref.String())
				fmt.Fprintf(w, "Title:         %s\n", summary.Title)
				fmt.Fprintf(w, "Theme:         %s\n", summary.Theme)
				fmt.Fprintf(w, "Resolution:    %dx%d @ %dfps\n", script.Width, script.Height, script.FPS)
				fmt.Fprintf(w, "Duration:      %.1fs\n", script.DurationSec)
				fmt.Fprintf(w, "Scenes:        %d\n", len(script.Scenes))
				fmt.Fprintf(w, "Participants:  %d\n", len(script.Participants))
				fmt.Fprintf(w, "Lyrics:        %d\n", len(script.Lyrics))
				fmt.Fprintf(w, "Audio:         %s (%d version(s))\n", script.Audio, len(script.AudioVersions))
				fmt.Fprintf(w, "Rendered MP4:  %v\n", summary.HasVideo)
			})
		},
	}
}

func newEpisodeCreateCmd(a *App) *cobra.Command {
	var title, slug, theme, cloneFrom string
	cmd := &cobra.Command{
		Use:   "create <projectSlug>",
		Short: "Create a new episode in a project",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			summary, script, err := st.CreateEpisode(store.CreateEpisodeInput{
				ProjectSlug: args[0],
				Title:       title,
				Slug:        slug,
				Theme:       model.ThemeMode(theme),
				CloneFrom:   cloneFrom,
			})
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "episode": summary, "script": script}, func(w io.Writer) {
				fmt.Fprintf(w, "Created episode %s/%s (%s)\n", summary.ProjectSlug, summary.Slug, summary.Title)
			})
		},
	}
	cmd.Flags().StringVar(&title, "title", "", "Episode title (required)")
	cmd.Flags().StringVar(&slug, "slug", "", "Optional episode slug")
	cmd.Flags().StringVar(&theme, "theme", "", "WeChat theme override (light|dark)")
	cmd.Flags().StringVar(&cloneFrom, "clone-from", "", "Clone script and assets from an existing episode (<project>/<episode>)")
	_ = cmd.MarkFlagRequired("title")
	return cmd
}

func newEpisodeUpdateCmd(a *App) *cobra.Command {
	var title, theme string
	cmd := &cobra.Command{
		Use:   "update <ref>",
		Short: "Update episode title or theme",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			in := store.UpdateEpisodeInput{}
			if cmd.Flags().Changed("title") {
				in.Title = &title
			}
			if cmd.Flags().Changed("theme") {
				t := model.ThemeMode(theme)
				in.Theme = &t
			}
			summary, err := st.UpdateEpisode(args[0], in)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "episode": summary}, func(w io.Writer) {
				fmt.Fprintf(w, "Updated episode %s/%s (%s)\n", summary.ProjectSlug, summary.Slug, summary.Title)
			})
		},
	}
	cmd.Flags().StringVar(&title, "title", "", "Episode title")
	cmd.Flags().StringVar(&theme, "theme", "", "WeChat theme (light|dark)")
	return cmd
}

func newEpisodeDeleteCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "delete <ref>",
		Short: "Delete an episode and all its assets",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			ref, summary, _, err := st.GetEpisode(args[0])
			if err != nil {
				return err
			}
			desc := fmt.Sprintf("Delete episode %q (%s) with %d scene(s)", ref.String(), summary.Title, summary.SceneCount)
			if err := a.Confirm("episode delete", ref.String(), desc); err != nil {
				return err
			}
			if _, err := st.DeleteEpisode(ref.String()); err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "deleted": ref.String()}, func(w io.Writer) {
				fmt.Fprintf(w, "Deleted episode %s\n", ref.String())
			})
		},
	}
}

func newEpisodeScriptCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "script",
		Short: "Read, write, and validate episode script.json",
	}

	cmd.AddCommand(
		&cobra.Command{
			Use:   "get <ref>",
			Short: "Print episode script.json",
			Args:  cobra.ExactArgs(1),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				script, err := st.GetScript(args[0])
				if err != nil {
					return err
				}
				// Always print canonical JSON for script get
				return a.writeJSON(a.Stdout, script)
			},
		},
		newEpisodeScriptSetCmd(a),
		newEpisodeScriptValidateCmd(a),
	)
	return cmd
}

func readFileOrStdin(path string, stdin io.Reader) ([]byte, error) {
	if path == "-" {
		return io.ReadAll(stdin)
	}
	return os.ReadFile(path)
}

func newEpisodeScriptSetCmd(a *App) *cobra.Command {
	var filePath string
	var noValidate bool
	cmd := &cobra.Command{
		Use:   "set <ref>",
		Short: "Overwrite episode script.json from a file or stdin (-f -)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			ref, summary, _, err := st.GetEpisode(args[0])
			if err != nil {
				return err
			}

			raw, err := readFileOrStdin(filePath, a.Stdin)
			if err != nil {
				return fmt.Errorf("read script input: %w", err)
			}
			var incoming model.EpisodeScript
			if err := json.Unmarshal(raw, &incoming); err != nil {
				return fmt.Errorf("invalid JSON: %w", err)
			}

			if !noValidate {
				incoming.Slug = ref.EpisodeSlug
				valRes := model.ValidateScript(&incoming)
				if !valRes.Valid {
					return &ExitError{
						Code:    ExitGeneralError,
						Message: fmt.Sprintf("script validation failed with %d issue(s)", len(valRes.Issues)),
						Payload: map[string]any{
							"error":      "VALIDATION_FAILED",
							"validation": valRes,
						},
					}
				}
			}

			desc := fmt.Sprintf("Overwrite script.json for %q (%s, currently %d scene(s))",
				ref.String(), summary.Title, summary.SceneCount)
			if err := a.Confirm("episode script set", ref.String(), desc); err != nil {
				return err
			}

			updated, _, err := st.SetScript(ref.String(), &incoming, !noValidate)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "episode": updated}, func(w io.Writer) {
				fmt.Fprintf(w, "Updated script for %s (%d scenes, %.1fs)\n", ref.String(), updated.SceneCount, updated.DurationSec)
			})
		},
	}
	cmd.Flags().StringVarP(&filePath, "file", "f", "-", "Path to script JSON file, or '-' for stdin")
	cmd.Flags().BoolVar(&noValidate, "no-validate", false, "Skip strict schema validation before writing")
	return cmd
}

func newEpisodeScriptValidateCmd(a *App) *cobra.Command {
	var filePath string
	cmd := &cobra.Command{
		Use:   "validate [ref]",
		Short: "Validate an episode's script.json or a local JSON file (-f <path|->)",
		Args:  cobra.MaximumNArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			var script *model.EpisodeScript
			var target string

			if cmd.Flags().Changed("file") {
				raw, err := readFileOrStdin(filePath, a.Stdin)
				if err != nil {
					return fmt.Errorf("read script input: %w", err)
				}
				var parsed model.EpisodeScript
				if err := json.Unmarshal(raw, &parsed); err != nil {
					return fmt.Errorf("invalid JSON: %w", err)
				}
				script = &parsed
				target = filePath
			} else {
				if len(args) == 0 {
					return fmt.Errorf("provide an episode <ref> or --file <path|->")
				}
				st, err := a.store()
				if err != nil {
					return err
				}
				ref, err := st.ResolveEpisode(args[0])
				if err != nil {
					return err
				}
				s, err := st.GetScript(ref.String())
				if err != nil {
					return err
				}
				script = s
				target = ref.String()
			}

			res := model.ValidateScript(script)
			payload := map[string]any{
				"target": target,
				"valid":  res.Valid,
				"issues": res.Issues,
			}
			if !res.Valid {
				return &ExitError{
					Code:    ExitGeneralError,
					Message: formatValidationIssues(target, res.Issues),
					Payload: payload,
				}
			}
			return a.Output(payload, func(w io.Writer) {
				fmt.Fprintf(w, "Script %s is valid.\n", target)
			})
		},
	}
	cmd.Flags().StringVarP(&filePath, "file", "f", "", "Validate a local script JSON file (or '-' for stdin)")
	return cmd
}

func formatValidationIssues(target string, issues []model.ValidationIssue) string {
	msg := fmt.Sprintf("Script %s has %d validation issue(s):", target, len(issues))
	for _, iss := range issues {
		msg += "\n  - " + iss.String()
	}
	return msg
}

func newEpisodeAudioCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "audio",
		Short: "Manage episode audio track versions",
	}

	cmd.AddCommand(
		&cobra.Command{
			Use:   "list <ref>",
			Short: "List audio versions for an episode",
			Args:  cobra.ExactArgs(1),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				script, err := st.GetScript(args[0])
				if err != nil {
					return err
				}
				versions := script.AudioVersions
				if versions == nil {
					versions = []model.AudioVersion{}
				}
				payload := map[string]any{
					"activeAudioVersionId": script.ActiveAudioVersionID,
					"audio":                script.Audio,
					"audioVersions":        versions,
				}
				return a.Output(payload, func(w io.Writer) {
					if len(versions) == 0 {
						fmt.Fprintln(w, "No audio versions found.")
						return
					}
					tw := newTabWriter(w)
					fmt.Fprintln(tw, "ACTIVE\tID\tVERSION\tLABEL\tSRC")
					for _, av := range versions {
						active := ""
						if av.ID == script.ActiveAudioVersionID {
							active = "*"
						}
						fmt.Fprintf(tw, "%s\t%s\tV%d\t%s\t%s\n", active, av.ID, av.Version, av.Label, av.Src)
					}
					_ = tw.Flush()
				})
			},
		},
		newEpisodeAudioAddCmd(a),
		&cobra.Command{
			Use:   "use <ref> <versionId|none>",
			Short: "Switch the active audio version (or 'none' to disable BGM)",
			Args:  cobra.ExactArgs(2),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				script, err := st.UseAudio(args[0], args[1])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{
					"ok":                   true,
					"activeAudioVersionId": script.ActiveAudioVersionID,
					"audio":                script.Audio,
				}, func(w io.Writer) {
					if script.ActiveAudioVersionID == "" {
						fmt.Fprintf(w, "Disabled audio for %s\n", args[0])
					} else {
						fmt.Fprintf(w, "Activated audio version %s (%s)\n", script.ActiveAudioVersionID, script.Audio)
					}
				})
			},
		},
		&cobra.Command{
			Use:   "delete <ref> <versionId>",
			Short: "Delete an audio version and its asset file",
			Args:  cobra.ExactArgs(2),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				ref, err := st.ResolveEpisode(args[0])
				if err != nil {
					return err
				}
				desc := fmt.Sprintf("Delete audio version %q from %s and remove its file", args[1], ref.String())
				if err := a.Confirm("episode audio delete", ref.String()+":"+args[1], desc); err != nil {
					return err
				}
				deleted, err := st.DeleteAudio(ref.String(), args[1])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"ok": true, "deleted": deleted}, func(w io.Writer) {
					fmt.Fprintf(w, "Deleted audio version %s (%s)\n", deleted.ID, deleted.Src)
				})
			},
		},
	)

	return cmd
}

func newEpisodeAudioAddCmd(a *App) *cobra.Command {
	var label, style, note string
	var bpm int
	var durationSec float64
	var activate bool

	cmd := &cobra.Command{
		Use:   "add <ref> <audioFile>",
		Short: "Copy a local audio file into episode assets/ and register a new AudioVersion",
		Args:  cobra.ExactArgs(2),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			in := store.AddAudioInput{
				FilePath: args[1],
				Label:    label,
				Style:    style,
				Note:     note,
				Activate: activate,
			}
			if cmd.Flags().Changed("bpm") {
				in.BPM = &bpm
			}
			if cmd.Flags().Changed("duration") {
				in.DurationSec = &durationSec
			}
			av, err := st.AddAudio(args[0], in)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "audioVersion": av, "activated": activate}, func(w io.Writer) {
				fmt.Fprintf(w, "Added audio version %s (%s) -> %s\n", av.ID, av.Label, av.Src)
			})
		},
	}
	cmd.Flags().StringVar(&label, "label", "", "Display label (defaults to V<N>)")
	cmd.Flags().StringVar(&style, "style", "", "Music style label")
	cmd.Flags().IntVar(&bpm, "bpm", 0, "Tempo in BPM")
	cmd.Flags().StringVar(&note, "note", "", "Optional creator note")
	cmd.Flags().Float64Var(&durationSec, "duration", 0, "Audio duration in seconds")
	cmd.Flags().BoolVar(&activate, "activate", false, "Set this version as the episode's active audio")
	return cmd
}

func newEpisodeRenderCmd(a *App) *cobra.Command {
	var fps int
	var concurrency int
	var encoder string
	var noCache bool
	cmd := &cobra.Command{
		Use:   "render <ref>",
		Short: "Render an episode to MP4 via cached Remotion renderer + FFmpeg mux",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			opts, err := (server.RenderOptions{
				FPS:         fps,
				Concurrency: concurrency,
				Encoder:     encoder,
				NoCache:     noCache,
			}).Normalize()
			if err != nil {
				return err
			}
			st, err := a.store()
			if err != nil {
				return err
			}
			ref, err := st.ResolveEpisode(args[0])
			if err != nil {
				return err
			}
			runner := a.RenderRunner
			if runner == nil {
				runner = defaultRenderRunner
			}
			// Send render logs to stderr when JSON mode is active so stdout stays pure JSON
			renderOut := a.Stdout
			if a.useJSON() {
				renderOut = a.Stderr
			}
			if err := runner(st, ref, opts, renderOut, a.Stderr); err != nil {
				return fmt.Errorf("render %s failed: %w", ref.String(), err)
			}
			outPath := st.RenderOutputPath(ref.ProjectSlug, ref.EpisodeSlug)
			return a.Output(map[string]any{
				"ok":     true,
				"ref":    ref.String(),
				"output": outPath,
			}, func(w io.Writer) {
				fmt.Fprintf(w, "Rendered %s -> %s\n", ref.String(), outPath)
			})
		},
	}
	cmd.Flags().IntVar(&fps, "fps", 0, "Optional FPS override")
	cmd.Flags().IntVar(&concurrency, "concurrency", 0, "Optional Remotion browser tab concurrency (default: auto)")
	cmd.Flags().StringVar(&encoder, "encoder", "auto", "Video encoder: auto, videotoolbox, or x264")
	cmd.Flags().BoolVar(&noCache, "no-cache", false, "Bypass Remotion bundle disk cache and rebuild")
	return cmd
}
