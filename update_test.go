package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"testing"
)

func TestNewer(t *testing.T) {
	for _, c := range []struct {
		a, b string
		want bool
	}{{"2.1", "2.0", true}, {"2.10", "2.9", true}, {"v2.1.1", "2.1", true}, {"2.1", "2.1.0", false}, {"2.0", "2.1", false}, {"x", "2.1", false}, {"3.0", "dev", false}} {
		if newer(c.a, c.b) != c.want {
			t.Errorf("newer(%q, %q) is not %v", c.a, c.b, c.want)
		}
	}
}

func testPack(t *testing.T, files map[string]string) []byte {
	var b bytes.Buffer
	z := zip.NewWriter(&b)
	for n, s := range files {
		h := &zip.FileHeader{Name: n, Method: zip.Deflate}
		h.SetMode(0o755)
		w, err := z.CreateHeader(h)
		if err != nil {
			t.Fatal(err)
		}
		w.Write([]byte(s))
	}
	z.Close()
	return b.Bytes()
}

func TestInstall(t *testing.T) {
	dir := t.TempDir()
	in := map[string]string{"linux": "Top/" + binary + "-" + runtime.GOARCH, "windows": "Top/" + binary + ".exe"}[runtime.GOOS]
	target := filepath.Join(dir, "renamed")
	if in == "" {
		in, target = "Top/New.app/Contents/MacOS/x", filepath.Join(dir, "My.app")
		os.MkdirAll(target, 0o755)
	} else {
		os.WriteFile(target, []byte("old"), 0o755)
	}
	os.WriteFile(filepath.Join(dir, "SKAITYK.txt"), []byte("old"), 0o644)
	if err := install(testPack(t, map[string]string{in: "new", "Top/SKAITYK.txt": "new", "Top/extra.txt": "x", "Top/../../evil": "x"}), target); err != nil {
		t.Fatal(err)
	}
	got := target
	if runtime.GOOS == "darwin" {
		got = filepath.Join(target, "Contents", "MacOS", "x")
	}
	if b, _ := os.ReadFile(got); string(b) != "new" {
		t.Errorf("program: %q", b)
	}
	if s, err := os.Stat(got); err != nil || runtime.GOOS != "windows" && s.Mode()&0o100 == 0 {
		t.Error("the program cannot be started")
	}
	if b, _ := os.ReadFile(filepath.Join(dir, "SKAITYK.txt")); runtime.GOOS != "darwin" && string(b) != "new" {
		t.Errorf("instructions: %q", b)
	}
	if _, err := os.Stat(filepath.Join(dir, "extra.txt")); err == nil {
		t.Error("a file that was not there before was added")
	}
	if _, err := os.Stat(filepath.Join(filepath.Dir(dir), "evil")); err == nil {
		t.Error("a file was written outside the folder")
	}
	// A package for another computer must leave everything as it was.
	if install(testPack(t, map[string]string{"Top/other": "x"}), target) == nil {
		t.Error("a wrong package was accepted")
	}
	if _, err := os.Stat(got); err != nil {
		t.Error("the program is gone")
	}
}

func TestDamagedDownload(t *testing.T) {
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) { fmt.Fprint(w, "data") }))
	defer s.Close()
	sum := sha256.Sum256([]byte("data"))
	var u updater
	if b, err := u.download(&release{url: s.URL, sum: hex.EncodeToString(sum[:])}); err != nil || string(b) != "data" {
		t.Error(err)
	}
	if _, err := u.download(&release{url: s.URL, sum: "00"}); err == nil {
		t.Error("a damaged file was accepted")
	}
}

func TestLatest(t *testing.T) {
	sys := map[string]string{"windows": "Windows", "linux": "Linux", "darwin": "macOS"}[runtime.GOOS]
	body := ""
	s := httptest.NewServer(http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if body == "" {
			http.NotFound(w, r)
			return
		}
		fmt.Fprint(w, body)
	}))
	defer s.Close()
	defer func(u string) { latestURL = u }(latestURL)
	latestURL = s.URL
	if r, err := latest(context.Background()); r != nil || err != nil {
		t.Error("no release:", r, err)
	}
	asset := `{"tag_name":"v9.1","assets":[{"name":"Visu.Subtitru.Vertejas.9.1.%s.zip","size":5,%s"browser_download_url":"%s"}]}`
	body = fmt.Sprintf(asset, sys, `"digest":"sha256:ab",`, assetPrefix+"v9.1/x.zip")
	if r, err := latest(context.Background()); err != nil || r.Version != "9.1" || r.url == "" || !r.Auto {
		t.Error(r, err)
	}
	for _, x := range []string{fmt.Sprintf(asset, sys, `"digest":"sha256:ab",`, "https://example.com/x.zip"), fmt.Sprintf(asset, sys, "", assetPrefix+"v9.1/x.zip")} {
		body = x
		if r, _ := latest(context.Background()); r.Auto {
			t.Error("accepted:", x)
		}
	}
}
