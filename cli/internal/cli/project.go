package cli

import (
	"fmt"
	"io"
	"strings"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/model"
	"chatbeat/cli/internal/store"
)

func newProjectCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "project",
		Aliases: []string{"projects"},
		Short:   "Manage Chatbeat projects and project cast",
	}

	cmd.AddCommand(
		newProjectListCmd(a),
		newProjectGetCmd(a),
		newProjectCreateCmd(a),
		newProjectUpdateCmd(a),
		newProjectDeleteCmd(a),
		newProjectCastCmd(a),
	)
	return cmd
}

func newProjectListCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "list",
		Short: "List all projects",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			projects, err := st.ListProjects()
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"projects": projects}, func(w io.Writer) {
				if len(projects) == 0 {
					fmt.Fprintln(w, "No projects found.")
					return
				}
				tw := newTabWriter(w)
				fmt.Fprintln(tw, "SLUG\tNAME\tTHEME\tEPISODES\tCAST")
				for _, p := range projects {
					fmt.Fprintf(tw, "%s\t%s\t%s\t%d\t%d\n", p.Slug, p.Name, p.WechatTheme, len(p.Episodes), p.CharacterCount)
				}
				_ = tw.Flush()
			})
		},
	}
}

func newProjectGetCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "get <slug>",
		Short: "Get project details and episodes",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			proj, err := st.GetProject(args[0])
			if err != nil {
				return err
			}
			return a.Output(proj, func(w io.Writer) {
				fmt.Fprintf(w, "Slug:        %s\n", proj.Slug)
				fmt.Fprintf(w, "Name:        %s\n", proj.Name)
				if proj.Description != "" {
					fmt.Fprintf(w, "Description: %s\n", proj.Description)
				}
				fmt.Fprintf(w, "Theme:       %s\n", proj.WechatTheme)
				fmt.Fprintf(w, "Cast (%d):    %s\n", proj.CharacterCount, strings.Join(proj.CharacterIDs, ", "))
				fmt.Fprintf(w, "Episodes (%d):\n", len(proj.Episodes))
				for _, ep := range proj.Episodes {
					fmt.Fprintf(w, "  - %s/%s (%s, %.1fs, %d scenes)\n", proj.Slug, ep.Slug, ep.Title, ep.DurationSec, ep.SceneCount)
				}
			})
		},
	}
}

func newProjectCreateCmd(a *App) *cobra.Command {
	var name, slug, description, theme string
	cmd := &cobra.Command{
		Use:   "create",
		Short: "Create a new project",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			proj, err := st.CreateProject(store.CreateProjectInput{
				Name:        name,
				Slug:        slug,
				Description: description,
				WechatTheme: model.ThemeMode(theme),
			})
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "project": proj}, func(w io.Writer) {
				fmt.Fprintf(w, "Created project %s (%s)\n", proj.Slug, proj.Name)
			})
		},
	}
	cmd.Flags().StringVar(&name, "name", "", "Project display name (required)")
	cmd.Flags().StringVar(&slug, "slug", "", "Optional project slug")
	cmd.Flags().StringVar(&description, "description", "", "Project description")
	cmd.Flags().StringVar(&theme, "theme", "light", "Default WeChat theme (light|dark)")
	_ = cmd.MarkFlagRequired("name")
	return cmd
}

func newProjectUpdateCmd(a *App) *cobra.Command {
	var name, description, theme string
	cmd := &cobra.Command{
		Use:   "update <slug>",
		Short: "Update project metadata",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			in := store.UpdateProjectInput{}
			if cmd.Flags().Changed("name") {
				in.Name = &name
			}
			if cmd.Flags().Changed("description") {
				in.Description = &description
			}
			if cmd.Flags().Changed("theme") {
				t := model.ThemeMode(theme)
				in.WechatTheme = &t
			}
			proj, err := st.UpdateProject(args[0], in)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "project": proj}, func(w io.Writer) {
				fmt.Fprintf(w, "Updated project %s (%s)\n", proj.Slug, proj.Name)
			})
		},
	}
	cmd.Flags().StringVar(&name, "name", "", "Project display name")
	cmd.Flags().StringVar(&description, "description", "", "Project description")
	cmd.Flags().StringVar(&theme, "theme", "", "Default WeChat theme (light|dark)")
	return cmd
}

func newProjectDeleteCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "delete <slug>",
		Short: "Delete a project and all its episodes",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			proj, err := st.GetProject(args[0])
			if err != nil {
				return err
			}
			summary := fmt.Sprintf("Delete project %q (%s) including %d episode(s)", proj.Slug, proj.Name, len(proj.Episodes))
			if err := a.Confirm("project delete", proj.Slug, summary); err != nil {
				return err
			}
			if err := st.DeleteProject(proj.Slug); err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "deleted": proj.Slug}, func(w io.Writer) {
				fmt.Fprintf(w, "Deleted project %s\n", proj.Slug)
			})
		},
	}
}

func newProjectCastCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "cast",
		Short: "Manage characters linked to a project",
	}

	cmd.AddCommand(
		&cobra.Command{
			Use:   "list <projectSlug>",
			Short: "List characters linked to a project",
			Args:  cobra.ExactArgs(1),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				chars, err := st.GetProjectCast(args[0])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"project": args[0], "characters": chars}, func(w io.Writer) {
					if len(chars) == 0 {
						fmt.Fprintf(w, "No characters linked to project %s.\n", args[0])
						return
					}
					tw := newTabWriter(w)
					fmt.Fprintln(tw, "ID\tNICKNAME\tSELF\tAVATAR")
					for _, c := range chars {
						fmt.Fprintf(tw, "%s\t%s\t%v\t%s\n", c.ID, c.Nickname, c.IsSelf, c.Avatar)
					}
					_ = tw.Flush()
				})
			},
		},
		&cobra.Command{
			Use:   "set <projectSlug> [characterId...]",
			Short: "Replace the list of linked character IDs for a project",
			Args:  cobra.MinimumNArgs(1),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				proj, err := st.SetProjectCast(args[0], args[1:])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"ok": true, "project": proj}, func(w io.Writer) {
					fmt.Fprintf(w, "Set cast for %s: [%s]\n", proj.Slug, strings.Join(proj.CharacterIDs, ", "))
				})
			},
		},
		&cobra.Command{
			Use:   "add <projectSlug> <characterId...>",
			Short: "Link one or more characters to a project",
			Args:  cobra.MinimumNArgs(2),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				proj, err := st.AddProjectCast(args[0], args[1:])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"ok": true, "project": proj}, func(w io.Writer) {
					fmt.Fprintf(w, "Updated cast for %s: [%s]\n", proj.Slug, strings.Join(proj.CharacterIDs, ", "))
				})
			},
		},
		&cobra.Command{
			Use:   "remove <projectSlug> <characterId...>",
			Short: "Unlink one or more characters from a project",
			Args:  cobra.MinimumNArgs(2),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				proj, err := st.RemoveProjectCast(args[0], args[1:])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"ok": true, "project": proj}, func(w io.Writer) {
					fmt.Fprintf(w, "Updated cast for %s: [%s]\n", proj.Slug, strings.Join(proj.CharacterIDs, ", "))
				})
			},
		},
	)

	return cmd
}
