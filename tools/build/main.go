// Builds the packages for Windows, Linux and macOS into dist/:  go run ./tools/build
package main

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"fmt"
	"io"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"strings"
	"time"
)

const (
	name   = "Visu-subtitru-vertejas"
	winres = "github.com/tc-hib/go-winres@v0.3.3"
)

var version string

func must(err error) {
	if err != nil {
		log.Fatal(err)
	}
}

func run(env []string, cmd string, args ...string) {
	c := exec.Command(cmd, args...)
	c.Env, c.Stdout, c.Stderr = append(os.Environ(), env...), os.Stdout, os.Stderr
	if err := c.Run(); err != nil {
		log.Fatalf("%s: %v", cmd, err)
	}
}

func compile(goos, arch, out string) {
	flags := "-s -w -X main.version=" + version
	if goos == "windows" {
		flags += " -H windowsgui"
	}
	run([]string{"GOOS=" + goos, "GOARCH=" + arch, "CGO_ENABLED=0"}, "go", "build", "-trimpath", "-ldflags", flags, "-o", out, ".")
}

func read(p string) []byte { b, err := os.ReadFile(p); must(err); return b }

func write(p string, b []byte, mode os.FileMode) {
	must(os.MkdirAll(filepath.Dir(p), 0o755))
	must(os.WriteFile(p, b, mode))
}

// universal joins the Intel and Apple programs into one file.
func universal(out string, parts ...string) {
	const align = 1 << 14
	head, body := new(bytes.Buffer), new(bytes.Buffer)
	binary.Write(head, binary.BigEndian, []uint32{0xcafebabe, uint32(len(parts))})
	for _, p := range parts {
		b := read(p)
		cpu, sub := binary.LittleEndian.Uint32(b[4:]), binary.LittleEndian.Uint32(b[8:])
		body.Write(make([]byte, (align-body.Len()%align)%align))
		binary.Write(head, binary.BigEndian, []uint32{cpu, sub, uint32(align + body.Len()), uint32(len(b)), 14})
		body.Write(b)
	}
	head.Write(make([]byte, align-head.Len()))
	write(out, append(head.Bytes(), body.Bytes()...), 0o755)
}

func sign(app string) {
	if p, err := exec.LookPath("codesign"); err == nil {
		run(nil, p, "--force", "--deep", "--sign", "-", app)
	} else {
		run(nil, "rcodesign", "sign", app)
	}
}

func pack(dir, out string) {
	f, err := os.Create(out)
	must(err)
	z := zip.NewWriter(f)
	base := filepath.Dir(dir)
	must(filepath.Walk(dir, func(p string, s os.FileInfo, err error) error {
		must(err)
		h, err := zip.FileInfoHeader(s)
		must(err)
		rel, _ := filepath.Rel(base, p)
		h.Name, h.Method, h.Modified = filepath.ToSlash(rel), zip.Deflate, time.Now()
		if s.IsDir() {
			h.Name += "/"
			h.Method = zip.Store
		}
		w, err := z.CreateHeader(h)
		if err == nil && !s.IsDir() {
			_, err = io.Copy(w, bytes.NewReader(read(p)))
		}
		return err
	}))
	must(z.Close())
	must(f.Close())
	fmt.Println(out)
}

func main() {
	version = strings.TrimSpace(string(read("VERSION")))
	work, err := os.MkdirTemp("", "build-")
	must(err)
	defer os.RemoveAll(work)
	must(os.MkdirAll("dist", 0o755))

	folder := func(system string) string {
		d := filepath.Join(work, "Visu Subtitru Vertejas "+version+" "+system)
		text := strings.ReplaceAll(string(read("packaging/SKAITYK-"+strings.ToLower(system)+".txt")), "{VERSION}", version)
		if system == "Windows" {
			text = strings.ReplaceAll(text, "\n", "\r\n")
		}
		write(filepath.Join(d, "SKAITYK.txt"), []byte(text), 0o644)
		for _, l := range []string{"Commissioner.txt", "Tesseract.txt"} {
			write(filepath.Join(d, "licencijos", l), read("packaging/licencijos/"+l), 0o644)
		}
		return d
	}
	done := func(d string) { pack(d, filepath.Join("dist", filepath.Base(d)+".zip")) }

	// Windows
	run(nil, "go", "run", winres, "simply", "--arch", "amd64", "--icon", "web/icon.png", "--manifest", "gui", "--product-version", version, "--file-version", version,
		"--product-name", "Visų subtitrų vertėjas", "--file-description", "Visų subtitrų vertėjas", "--copyright", "Dovilis Malinauskas", "--original-filename", name+".exe")
	d := folder("Windows")
	compile("windows", "amd64", filepath.Join(d, name+".exe"))
	done(d)

	// Linux
	d = folder("Linux")
	compile("linux", "amd64", filepath.Join(d, name+"-amd64"))
	compile("linux", "arm64", filepath.Join(d, name+"-arm64"))
	write(filepath.Join(d, name+".sh"), read("packaging/"+name+".sh"), 0o755)
	write(filepath.Join(d, "icon.png"), read("web/icon.png"), 0o644)
	done(d)

	// macOS
	d = folder("macOS")
	app := filepath.Join(d, "Visu subtitru vertejas.app")
	a, b := filepath.Join(work, "intel"), filepath.Join(work, "apple")
	compile("darwin", "amd64", a)
	compile("darwin", "arm64", b)
	universal(filepath.Join(app, "Contents", "MacOS", name), a, b)
	write(filepath.Join(app, "Contents", "Resources", "icon.icns"), read("packaging/icon.icns"), 0o644)
	write(filepath.Join(app, "Contents", "Info.plist"), []byte(strings.ReplaceAll(string(read("packaging/Info.plist")), "{VERSION}", version)), 0o644)
	sign(app)
	done(d)
}
