package cli

import (
	"context"
	"fmt"
	"net/http"
	"os"
	"os/signal"
	"path/filepath"
	"syscall"
	"time"

	"github.com/spf13/cobra"

	"chatbeat/cli/internal/server"
)

func newServeCmd(a *App) *cobra.Command {
	var addr string
	var staticDir string

	cmd := &cobra.Command{
		Use:   "serve",
		Short: "Start the local ChatBeat HTTP API server (and optional static frontend host)",
		RunE: func(cmd *cobra.Command, args []string) error {
			st, err := a.store()
			if err != nil {
				return err
			}

			resolvedStatic := staticDir
			if resolvedStatic == "" {
				candidate := filepath.Join(st.RepoRoot, "website", "dist")
				if info, err := os.Stat(candidate); err == nil && info.IsDir() {
					resolvedStatic = candidate
				}
			}

			ver := a.versionInfo()
			handler := server.New(server.Options{
				Store:     st,
				StaticDir: resolvedStatic,
				Version:   ver,
			})
			defer handler.Close()

			httpServer := &http.Server{
				Addr:              addr,
				Handler:           handler,
				ReadHeaderTimeout: 10 * time.Second,
			}

			ctx, stop := signal.NotifyContext(context.Background(), os.Interrupt, syscall.SIGTERM)
			defer stop()

			errCh := make(chan error, 1)
			go func() {
				if !a.useJSON() {
					fmt.Fprintf(a.Stderr, "%s\n\n", BrandBanner(ver.Version))
				}
				fmt.Fprintf(a.Stderr, "ChatBeat API server %s listening on http://%s (db: %s)\n", ver.Version, addr, st.DBPath)
				if resolvedStatic != "" {
					fmt.Fprintf(a.Stderr, "Serving static frontend from %s\n", resolvedStatic)
				}
				if err := httpServer.ListenAndServe(); err != nil && err != http.ErrServerClosed {
					errCh <- err
				}
				close(errCh)
			}()

			select {
			case err := <-errCh:
				return err
			case <-ctx.Done():
				shutdownCtx, cancel := context.WithTimeout(context.Background(), 5*time.Second)
				defer cancel()
				_ = httpServer.Shutdown(shutdownCtx)
				return nil
			}
		},
	}

	defaultAddr := os.Getenv("CHATBEAT_API_ADDR")
	if defaultAddr == "" {
		defaultAddr = "127.0.0.1:4310"
	}
	cmd.Flags().StringVar(&addr, "addr", defaultAddr, "Listen address (host:port)")
	cmd.Flags().StringVar(&staticDir, "static-dir", "", "Optional directory of built frontend assets (defaults to website/dist if present)")
	return cmd
}
