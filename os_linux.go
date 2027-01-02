//go:build !android

package main

import (
	"fmt"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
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

// packKind is the end of the name of the file that updates this installation.
func packKind() string {
	p, err := place()
	if err != nil {
		return ""
	}
	if _, err := exec.LookPath("pkexec"); err != nil && os.Geteuid() != 0 {
		return "" // nothing can ask for the password
	}
	if exec.Command("dpkg-query", "-S", p).Run() == nil {
		return "-linux-" + runtime.GOARCH + ".deb"
	}
	if exec.Command("rpm", "-qf", p).Run() == nil {
		return "-linux-" + runtime.GOARCH + ".rpm"
	}
	return ""
}

// installPack gives the package to the system, which asks the user for the password.
func installPack(pack []byte, target string) error {
	tmp, err := os.MkdirTemp("", "update-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	f := filepath.Join(tmp, "update"+filepath.Ext(packKind()))
	if err := os.WriteFile(f, pack, 0o600); err != nil {
		return err
	}
	args := []string{"dpkg", "-i", f}
	if strings.HasSuffix(f, ".rpm") {
		// The download was already checked against GitHub; the package itself has no signature.
		args = []string{"rpm", "-U", "--replacepkgs", "--nosignature", f}
	}
	if os.Geteuid() != 0 {
		args = append([]string{"pkexec"}, args...)
	}
	if out, err := exec.Command(args[0], args[1:]...).CombinedOutput(); err != nil {
		return fmt.Errorf("%w %s", err, strings.TrimSpace(string(out)))
	}
	return nil
}
