package main

import (
	"os"

	"chatbeat/cli/internal/cli"
)

func main() {
	app := cli.NewDefaultApp()
	os.Exit(app.Execute(os.Args[1:]))
}
