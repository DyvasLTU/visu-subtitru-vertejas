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
