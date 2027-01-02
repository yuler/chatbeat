package cli

import (
	"fmt"
	"strings"
)

const brandSubtitle = "WeChat Music Video Studio"

// BrandBanner returns the compact 3-line monochrome Unicode Beat Note CLI mark.
func BrandBanner(ver string) string {
	title := "ChatBeat"
	if v := strings.TrimSpace(ver); v != "" {
		title = fmt.Sprintf("ChatBeat %s", v)
	}
	return strings.Join([]string{
		"     ╭──╮",
		fmt.Sprintf("╭────┤  ╰  %s", title),
		fmt.Sprintf("╰─┬──╯     %s", brandSubtitle),
	}, "\n")
}
