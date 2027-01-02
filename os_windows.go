package main

import (
	"os"
	"os/exec"
	"path/filepath"
	"syscall"
	"unsafe"
)

func kstr(name string) string {
	p := syscall.NewLazyDLL("kernel32.dll").NewProc(name)
	if p.Find() != nil {
		return ""
	}
	var b [90]uint16
	p.Call(uintptr(unsafe.Pointer(&b[0])), uintptr(len(b)))
	return syscall.UTF16ToString(b[:])
}

func systemLocale() (locale, region string) {
	return kstr("GetUserDefaultLocaleName"), kstr("GetUserDefaultGeoName")
}

func browsers() []string {
	var out []string
	for _, p := range []string{`Microsoft\Edge\Application\msedge.exe`, `Google\Chrome\Application\chrome.exe`, `BraveSoftware\Brave-Browser\Application\brave.exe`, `Chromium\Application\chrome.exe`} {
		for _, e := range []string{"ProgramFiles(x86)", "ProgramFiles", "LocalAppData"} {
			if d := os.Getenv(e); d != "" {
				out = append(out, filepath.Join(d, p))
			}
		}
	}
	return out
}

func openURL(u string) { exec.Command("rundll32", "url.dll,FileProtocolHandler", u).Start() }

// packKind is the end of the name of the file that updates this installation.
func packKind() string {
	if !writable() {
		return ""
	}
	return "-windows.exe"
}

// installPack runs the new setup without questions. It renames the running program to .old.
func installPack(pack []byte, target string) error {
	tmp, err := os.MkdirTemp("", "update-")
	if err != nil {
		return err
	}
	defer os.RemoveAll(tmp)
	setup := filepath.Join(tmp, "setup.exe")
	if err := os.WriteFile(setup, pack, 0o700); err != nil {
		return err
	}
	c := exec.Command(setup)
	// The setup wants the folder last and without quotes, also when it has spaces.
	c.SysProcAttr = &syscall.SysProcAttr{CmdLine: `"` + setup + `" /S /D=` + filepath.Dir(target)}
	return c.Run()
}
