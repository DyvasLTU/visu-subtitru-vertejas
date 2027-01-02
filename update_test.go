package main

import (
	"context"
	"crypto/sha256"
	"encoding/hex"
	"fmt"
	"net/http"
	"net/http/httptest"
	"os"
	"path/filepath"
	"runtime"
	"strings"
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

// TestPack installs a real package over an installed program. The workflow runs it on each system:
// PACK is the package, TARGET the installed program.
func TestPack(t *testing.T) {
	pack, target := os.Getenv("PACK"), os.Getenv("TARGET")
	if pack == "" {
		t.Skip("PACK is not set")
	}
	b, err := os.ReadFile(pack)
	if err != nil {
		t.Fatal(err)
	}
	before, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}
	os.SameFile(before, before) // Windows looks at the identity of the file only now
	place = func() (string, error) { return target, nil }
	if kind := packKind(); kind == "" || !strings.HasSuffix(strings.ToLower(pack), kind) {
		t.Fatalf("this installation looks for %q", kind)
	}
	if err := installPack(b, target); err != nil {
		t.Fatal(err)
	}
	after, err := os.Stat(target)
	if err != nil {
		t.Fatal(err)
	}
	if os.SameFile(before, after) {
		t.Error("the program was not replaced")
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
	dir := t.TempDir()
	target, kind := filepath.Join(dir, "x.exe"), "-Windows.exe"
	if runtime.GOOS == "darwin" {
		target, kind = filepath.Join(dir, "x.app"), "-macOS.dmg"
	}
	defer func(f func() (string, error)) { place = f }(place)
	place = func() (string, error) { return target, nil }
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
	asset := `{"tag_name":"v9.1","assets":[{"name":"Visu-subtitru-vertejas-9.1%s","size":5,%s"browser_download_url":"%s"}]}`
	body = fmt.Sprintf(asset, kind, `"digest":"sha256:ab",`, assetPrefix+"v9.1/x")
	// On Linux a program that was not installed by a package cannot update itself.
	if r, err := latest(context.Background()); err != nil || r.Version != "9.1" || r.Auto != (runtime.GOOS != "linux") {
		t.Error(r, err)
	}
	for _, x := range []string{fmt.Sprintf(asset, kind, `"digest":"sha256:ab",`, "https://example.com/x"), fmt.Sprintf(asset, kind, "", assetPrefix+"v9.1/x"), fmt.Sprintf(asset, "-Other.zip", `"digest":"sha256:ab",`, assetPrefix+"v9.1/x")} {
		body = x
		if r, _ := latest(context.Background()); r.Auto {
			t.Error("accepted:", x)
		}
	}
}
