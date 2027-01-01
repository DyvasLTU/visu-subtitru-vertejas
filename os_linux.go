package main

import (
	"os"
	"os/exec"
)

func systemLocale() (locale, region string) {
	for _, k := range []string{"LC_ALL", "LC_MESSAGES", "LANG"} {
		if v := os.Getenv(k); v != "" {
			return v, ""
		}
	}
	return "", ""
}

func browsers() []string {
	return []string{"google-chrome-stable", "google-chrome", "chromium", "chromium-browser", "microsoft-edge-stable", "microsoft-edge", "brave-browser"}
}

func openURL(u string) { exec.Command("xdg-open", u).Start() }
