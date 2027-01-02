// Builds the packages for Windows, Linux and macOS into dist/:  go run ./tools/build
// Needs makensis; the macOS image needs a Mac.
package main

import (
	"archive/zip"
	"bytes"
	"encoding/binary"
	"fmt"
	"log"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strings"
	"time"
)

const (
	name   = "Visu-subtitru-vertejas"
	winres = "github.com/tc-hib/go-winres@v0.3.3"
	nfpm   = "github.com/goreleaser/nfpm/v2/cmd/nfpm@v2.49.2"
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

// pack puts a folder with the installers, the instructions and the licences into dist/.
func pack(work, system string) {
	dir := filepath.Join(work, "Visu Subtitru Vertejas "+version+" "+system)
	text := strings.ReplaceAll(string(read("packaging/SKAITYK-"+strings.ToLower(system)+".txt")), "{VERSION}", version)
	if system == "Windows" {
		text = strings.ReplaceAll(text, "\n", "\r\n")
	}
	write(filepath.Join(dir, "SKAITYK.txt"), []byte(text), 0o644)
	for _, l := range licences {
		write(filepath.Join(dir, "licencijos", l), read("packaging/licencijos/"+l), 0o644)
	}
	out := filepath.Join("dist", filepath.Base(dir)+".zip")
	f, err := os.Create(out)
	must(err)
	z := zip.NewWriter(f)
	must(filepath.Walk(dir, func(p string, s os.FileInfo, err error) error {
		must(err)
		if s.IsDir() {
			return nil
		}
		h, err := zip.FileInfoHeader(s)
		must(err)
		rel, _ := filepath.Rel(work, p)
		h.Name, h.Method, h.Modified = filepath.ToSlash(rel), zip.Deflate, time.Now()
		w, err := z.CreateHeader(h)
		must(err)
		_, err = w.Write(read(p))
		return err
	}))
	must(z.Close())
	must(f.Close())
	fmt.Println(out)
}

var licences = []string{"Commissioner.txt", "Tesseract.txt"}

func main() {
	version = strings.TrimSpace(string(read("VERSION")))
	work, err := os.MkdirTemp("", "build-")
	must(err)
	defer os.RemoveAll(work)
	must(os.MkdirAll("dist", 0o755))

	folder := func(system string) string {
		d := filepath.Join(work, "Visu Subtitru Vertejas "+version+" "+system)
		must(os.MkdirAll(d, 0o755))
		return d
	}
	fill := func(p string) string {
		return strings.ReplaceAll(string(read(p)), "{VERSION}", version)
	}

	// Windows: a setup program.
	run(nil, "go", "run", winres, "simply", "--arch", "amd64", "--icon", "web/icon.png", "--manifest", "gui", "--product-version", version, "--file-version", version,
		"--product-name", "Visų subtitrų vertėjas", "--file-description", "Visų subtitrų vertėjas", "--copyright", "Dovilis Malinauskas", "--original-filename", name+".exe")
	d := filepath.Join(work, "windows")
	compile("windows", "amd64", filepath.Join(d, name+".exe"))
	write(filepath.Join(d, "SKAITYK.txt"), []byte(strings.ReplaceAll(fill("packaging/SKAITYK-windows.txt"), "\n", "\r\n")), 0o644)
	for _, l := range licences {
		write(filepath.Join(d, "licencijos", l), read("packaging/licencijos/"+l), 0o644)
	}
	run(nil, "makensis", "-V2", "-INPUTCHARSET", "UTF8", "-DVERSION="+version, "-DSRC="+d, "-DOUT="+filepath.Join(folder("Windows"), name+".exe"), "packaging/windows.nsi")
	// The portable 2.1 and 2.2 put the .exe of the ZIP in their own place and start it: so they start the setup.
	pack(work, "Windows")

	// Linux: packages for the two common families.
	for _, arch := range []string{"amd64", "arm64"} {
		d := filepath.Join(work, "linux-"+arch)
		compile("linux", arch, filepath.Join(d, name))
		write(filepath.Join(d, "SKAITYK.txt"), []byte(fill("packaging/SKAITYK-linux.txt")), 0o644)
		conf := filepath.Join(d, "package.yaml")
		write(conf, []byte(strings.NewReplacer("{ARCH}", arch, "{SRC}", d).Replace(fill("packaging/linux.yaml"))), 0o644)
		for _, kind := range []string{"deb", "rpm"} {
			run(nil, "go", "run", nfpm, "package", "-f", conf, "-p", kind, "-t", filepath.Join(folder("Linux"), name+"-"+version+"-"+arch+"."+kind))
		}
	}
	pack(work, "Linux")

	// macOS: a disk image, from which the program is dragged to Applications.
	d = filepath.Join(work, "macos")
	app := filepath.Join(d, "Visu subtitru vertejas.app")
	a, b := filepath.Join(work, "intel"), filepath.Join(work, "apple")
	compile("darwin", "amd64", a)
	compile("darwin", "arm64", b)
	universal(filepath.Join(app, "Contents", "MacOS", name), a, b)
	write(filepath.Join(app, "Contents", "Resources", "icon.icns"), read("packaging/icon.icns"), 0o644)
	for _, l := range licences {
		write(filepath.Join(app, "Contents", "Resources", "licencijos", l), read("packaging/licencijos/"+l), 0o644)
	}
	write(filepath.Join(app, "Contents", "Info.plist"), []byte(fill("packaging/Info.plist")), 0o644)
	if runtime.GOOS != "darwin" {
		fmt.Println("The macOS disk image can be made only on a Mac.")
		return
	}
	run(nil, "codesign", "--force", "--deep", "--sign", "-", app)
	run(nil, "codesign", "--verify", "--deep", "--strict", app)
	write(filepath.Join(d, "SKAITYK.txt"), []byte(fill("packaging/SKAITYK-macos.txt")), 0o644)
	must(os.Symlink("/Applications", filepath.Join(d, "Applications")))
	run(nil, "hdiutil", "create", "-quiet", "-ov", "-volname", "Visų subtitrų vertėjas "+version, "-srcfolder", d, "-fs", "HFS+", "-format", "UDZO", filepath.Join(folder("macOS"), name+"-"+version+".dmg"))
	pack(work, "macOS")
}
