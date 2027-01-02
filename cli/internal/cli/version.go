package cli

import (
	"fmt"
	"io"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/version"
)

func (a *App) versionInfo() version.Info {
	if a.VersionInfo != nil {
		return *a.VersionInfo
	}
	if a.RootDir != "" {
		return version.Resolve(a.RootDir)
	}
	return version.Current()
}

func (a *App) outputVersion() error {
	info := a.versionInfo()
	return a.Output(info, func(w io.Writer) {
		fmt.Fprintln(w, info.Version)
	})
}

func newVersionCmd(a *App) *cobra.Command {
	return &cobra.Command{
		Use:   "version",
		Short: "Print Chatbeat CLI version information",
		Args:  cobra.NoArgs,
		RunE: func(cmd *cobra.Command, args []string) error {
			return a.outputVersion()
		},
	}
}
