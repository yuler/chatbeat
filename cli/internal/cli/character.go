package cli

import (
	"fmt"
	"io"
	"strings"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/store"
)

func newCharacterCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:     "character",
		Aliases: []string{"characters", "char"},
		Short:   "Manage global ChatBeat characters",
	}

	cmd.AddCommand(
		newCharacterListCmd(a),
		newCharacterGetCmd(a),
		newCharacterCreateCmd(a),
		newCharacterUpdateCmd(a),
		newCharacterDeleteCmd(a),
		newCharacterAvatarCmd(a),
	)
	return cmd
}

func newCharacterListCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "list",
		Short: "List all global characters with usage counts",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			chars := st.ListCharacters()
			return a.Output(map[string]any{"characters": chars}, func(w io.Writer) {
				if len(chars) == 0 {
					fmt.Fprintln(w, "No characters found.")
					return
				}
				tw := newTabWriter(w)
				fmt.Fprintln(tw, "ID\tNICKNAME\tSELF\tPROJECTS\tEPISODES\tAVATAR")
				for _, c := range chars {
					fmt.Fprintf(tw, "%s\t%s\t%v\t%d\t%d\t%s\n",
						c.ID, c.Nickname, c.IsSelf, len(c.UsedInProjects), len(c.UsedInEpisodes), c.Avatar)
				}
				_ = tw.Flush()
			})
		},
	}
}

func newCharacterGetCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "get <id>",
		Short: "Get character details",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			ch, err := st.GetCharacter(args[0])
			if err != nil {
				return err
			}
			return a.Output(ch, func(w io.Writer) {
				fmt.Fprintf(w, "ID:       %s\n", ch.ID)
				fmt.Fprintf(w, "Nickname: %s\n", ch.Nickname)
				if ch.Bio != "" {
					fmt.Fprintf(w, "Bio:      %s\n", ch.Bio)
				}
				fmt.Fprintf(w, "Self:     %v\n", ch.IsSelf)
				fmt.Fprintf(w, "Avatar:   %s (color=%s, text=%s)\n", ch.Avatar, ch.AvatarColor, ch.AvatarText)
				fmt.Fprintf(w, "Projects: %s\n", strings.Join(ch.UsedInProjects, ", "))
				fmt.Fprintf(w, "Episodes: %s\n", strings.Join(ch.UsedInEpisodes, ", "))
			})
		},
	}
}

func newCharacterCreateCmd(a *App) *cobra.Command {
	var id, nickname, bio, avatarColor, avatarText, project string
	var isSelf bool
	cmd := &cobra.Command{
		Use:   "create",
		Short: "Create a new global character",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			ch, err := st.CreateCharacter(store.CreateCharacterInput{
				ID:                id,
				Nickname:          nickname,
				Bio:               bio,
				AvatarColor:       avatarColor,
				AvatarText:        avatarText,
				IsSelf:            isSelf,
				LinkToProjectSlug: project,
			})
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "character": ch}, func(w io.Writer) {
				fmt.Fprintf(w, "Created character %s (%s)\n", ch.ID, ch.Nickname)
			})
		},
	}
	cmd.Flags().StringVar(&nickname, "nickname", "", "Character nickname (required)")
	cmd.Flags().StringVar(&id, "id", "", "Optional character ID")
	cmd.Flags().StringVar(&bio, "bio", "", "Character bio")
	cmd.Flags().StringVar(&avatarColor, "avatar-color", "", "Fallback avatar background hex color")
	cmd.Flags().StringVar(&avatarText, "avatar-text", "", "Fallback avatar text/emoji")
	cmd.Flags().BoolVar(&isSelf, "self", false, "Treat character as local phone owner")
	cmd.Flags().StringVar(&project, "project", "", "Optionally link character to project slug")
	_ = cmd.MarkFlagRequired("nickname")
	return cmd
}

func newCharacterUpdateCmd(a *App) *cobra.Command {
	var nickname, bio, avatarColor, avatarText string
	var isSelf bool
	cmd := &cobra.Command{
		Use:   "update <id>",
		Short: "Update a global character",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			in := store.UpdateCharacterInput{}
			if cmd.Flags().Changed("nickname") {
				in.Nickname = &nickname
			}
			if cmd.Flags().Changed("bio") {
				in.Bio = &bio
			}
			if cmd.Flags().Changed("avatar-color") {
				in.AvatarColor = &avatarColor
			}
			if cmd.Flags().Changed("avatar-text") {
				in.AvatarText = &avatarText
			}
			if cmd.Flags().Changed("self") {
				in.IsSelf = &isSelf
			}
			ch, err := st.UpdateCharacter(args[0], in)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "character": ch}, func(w io.Writer) {
				fmt.Fprintf(w, "Updated character %s (%s)\n", ch.ID, ch.Nickname)
			})
		},
	}
	cmd.Flags().StringVar(&nickname, "nickname", "", "Character nickname")
	cmd.Flags().StringVar(&bio, "bio", "", "Character bio")
	cmd.Flags().StringVar(&avatarColor, "avatar-color", "", "Fallback avatar background hex color")
	cmd.Flags().StringVar(&avatarText, "avatar-text", "", "Fallback avatar text/emoji")
	cmd.Flags().BoolVar(&isSelf, "self", false, "Treat character as local phone owner")
	return cmd
}

func newCharacterDeleteCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "delete <id>",
		Short: "Delete a global character (detaches from projects and snapshots into episodes)",
		Args:  cobra.ExactArgs(1),
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}
			ch, err := st.GetCharacter(args[0])
			if err != nil {
				return err
			}
			summary := fmt.Sprintf("Delete character %q (%s); used in %d project(s) and %d episode(s)",
				ch.ID, ch.Nickname, len(ch.UsedInProjects), len(ch.UsedInEpisodes))
			if err := a.Confirm("character delete", ch.ID, summary); err != nil {
				return err
			}
			res, err := st.DeleteCharacter(ch.ID)
			if err != nil {
				return err
			}
			return a.Output(map[string]any{"ok": true, "result": res}, func(w io.Writer) {
				fmt.Fprintf(w, "Deleted character %s (detached from %d project(s), %d episode(s))\n",
					res.ID, len(res.DetachedProjects), len(res.DetachedEpisodes))
			})
		},
	}
}

func newCharacterAvatarCmd(a *App) *cobra.Command {
	cmd := &cobra.Command{
		Use:   "avatar",
		Short: "Manage a character's avatar image",
	}

	cmd.AddCommand(
		&cobra.Command{
			Use:   "set <id> <imageFile>",
			Short: "Set a character's avatar from a local PNG/JPG/WebP file",
			Args:  cobra.ExactArgs(2),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				ch, err := st.SetCharacterAvatar(args[0], args[1])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"ok": true, "character": ch}, func(w io.Writer) {
					fmt.Fprintf(w, "Set avatar for %s -> %s\n", ch.ID, ch.Avatar)
				})
			},
		},
		&cobra.Command{
			Use:   "clear <id>",
			Short: "Remove a character's avatar image",
			Args:  cobra.ExactArgs(1),
			RunE: func(cmd *cobra.Command, args []string) error {
				st, err := a.store()
				if err != nil {
					return err
				}
				ch, err := st.ClearCharacterAvatar(args[0])
				if err != nil {
					return err
				}
				return a.Output(map[string]any{"ok": true, "character": ch}, func(w io.Writer) {
					fmt.Fprintf(w, "Cleared avatar for %s\n", ch.ID)
				})
			},
		},
	)

	return cmd
}
