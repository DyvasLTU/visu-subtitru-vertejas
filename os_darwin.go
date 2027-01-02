package main

import (
	"errors"
	"fmt"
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

// packKind is the end of the name of the file that updates this installation.
func packKind() string {
	if p, err := place(); err != nil || !strings.HasSuffix(p, ".app") || !writable() {
		return ""
	}
	return "-macos.dmg"
}

// installPack puts the .app of the disk image in place of the present one, which stays as .old until the next start.
func installPack(pack []byte, target string) error {
	tmp, err := os.MkdirTemp(filepath.Dir(target), ".update-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	dmg, disk := filepath.Join(tmp, "update.dmg"), filepath.Join(tmp, "disk")
	if err := os.WriteFile(dmg, pack, 0o600); err != nil {
		return err
	}
	if out, err := exec.Command("hdiutil", "attach", "-nobrowse", "-readonly", "-noautoopen", "-mountpoint", disk, dmg).CombinedOutput(); err != nil {
		return fmt.Errorf("%w %s", err, strings.TrimSpace(string(out)))
	}
	defer exec.Command("hdiutil", "detach", "-force", disk).Run()
	apps, _ := filepath.Glob(filepath.Join(disk, "*.app"))
	if len(apps) != 1 {
		return errors.New("the package has no program for this computer")
	}
	fresh := filepath.Join(tmp, "fresh.app")
	if out, err := exec.Command("ditto", apps[0], fresh).CombinedOutput(); err != nil {
		return fmt.Errorf("%w %s", err, strings.TrimSpace(string(out)))
	}
	old := target + ".old"
	os.RemoveAll(old)
	if err := os.Rename(target, old); err != nil {
		return err
	}
	if err := os.Rename(fresh, target); err != nil {
		os.Rename(old, target)
		return err
	}
	return nil
}
