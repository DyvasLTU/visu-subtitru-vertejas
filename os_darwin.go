package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"strings"
)

func systemLocale() (locale, region string) {
	b, _ := exec.Command("defaults", "read", "-g", "AppleLocale").Output()
	return strings.TrimSpace(string(b)), ""
}

func browsers() []string {
	home, _ := os.UserHomeDir()
	var out []string
	for _, n := range []string{"Google Chrome", "Microsoft Edge", "Brave Browser", "Chromium"} {
		for _, d := range []string{"/Applications", filepath.Join(home, "Applications")} {
			out = append(out, filepath.Join(d, n+".app", "Contents", "MacOS", n))
		}
	}
	return out
}

func openURL(u string) { exec.Command("open", u).Start() }
