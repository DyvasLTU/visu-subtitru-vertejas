package main

// Updates from GitHub releases. The program only looks for a new version by itself;
// it downloads and installs one after the user agrees in the window.

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"io"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"runtime"
	"strconv"
	"strings"
	"sync"
	"time"
)

const (
	repo         = "DyvasLTU/visu-subtitru-vertejas"
	releasesPage = "https://github.com/" + repo + "/releases"
)

// Changed only by the tests.
var (
	latestURL   = "https://api.github.com/repos/" + repo + "/releases/latest"
	assetPrefix = "https://github.com/" + repo + "/releases/download/"
)

type release struct {
	Version string `json:"version"`
	Notes   string `json:"notes"`
	Size    int64  `json:"size"`
	Auto    bool   `json:"auto"` // can be installed by the program itself
	url     string
	sum     string
}

type updater struct {
	mu   sync.Mutex
	rel  *release
	got  int64
	step string // "", "download", "install", "ready", "error"
	err  string
}

func (u *updater) busy() bool {
	u.mu.Lock()
	defer u.mu.Unlock()
	return u.step == "download" || u.step == "install"
}

func (u *updater) set(step, err string) { u.mu.Lock(); u.step, u.err = step, err; u.mu.Unlock() }

// newer compares versions such as 2.1 and 2.10.1.
func newer(a, b string) bool {
	x, y := strings.Split(strings.TrimPrefix(a, "v"), "."), strings.Split(strings.TrimPrefix(b, "v"), ".")
	for i := 0; i < max(len(x), len(y)); i++ {
		var p, q int
		var err error
		if i < len(x) {
			if p, err = strconv.Atoi(x[i]); err != nil {
				return false
			}
		}
		if i < len(y) {
			if q, err = strconv.Atoi(y[i]); err != nil {
				return false
			}
		}
		if p != q {
			return p > q
		}
	}
	return false
}

// latest asks GitHub for the newest published release. Drafts are not visible to users.
func latest(ctx context.Context) (*release, error) {
	b, err := callOnce(ctx, "GET", latestURL, map[string]string{"Accept": "application/vnd.github+json"}, nil)
	var e *apiError
	if errors.As(err, &e) && e.status == 404 {
		return nil, nil // nothing published yet
	}
	if err != nil {
		return nil, err
	}
	var v struct {
		Tag    string `json:"tag_name"`
		Body   string `json:"body"`
		Assets []struct {
			Name   string `json:"name"`
			Size   int64  `json:"size"`
			Digest string `json:"digest"`
			URL    string `json:"browser_download_url"`
		} `json:"assets"`
	}
	if err := json.Unmarshal(b, &v); err != nil {
		return nil, err
	}
	r := &release{Version: strings.TrimPrefix(v.Tag, "v"), Notes: v.Body}
	system := map[string]string{"windows": "windows", "linux": "linux", "darwin": "macos", "android": "android"}[runtime.GOOS]
	for _, a := range v.Assets {
		sum, ok := strings.CutPrefix(a.Digest, "sha256:")
		n := strings.ToLower(a.Name)
		if system != "" && strings.Contains(n, system) && strings.HasSuffix(n, ".zip") && ok && strings.HasPrefix(a.URL, assetPrefix) {
			r.url, r.sum, r.Size, r.Auto = a.URL, sum, a.Size, packKind() != ""
		}
	}
	return r, nil
}

// place gives what is replaced: the program file, or the whole .app on macOS.
// It is found once at the start, because the running file is later renamed.
var place = sync.OnceValues(func() (string, error) {
	p, err := os.Executable()
	if err != nil {
		return "", err
	}
	if p, err = filepath.EvalSymlinks(p); err != nil {
		return "", err
	}
	if runtime.GOOS == "darwin" {
		if d := filepath.Dir(filepath.Dir(filepath.Dir(p))); strings.HasSuffix(d, ".app") {
			return d, nil
		}
	}
	return p, nil
})

func writable() bool {
	p, err := place()
	if err != nil {
		return false
	}
	f, err := os.CreateTemp(filepath.Dir(p), ".update-*")
	if err != nil {
		return false
	}
	f.Close()
	return os.Remove(f.Name()) == nil
}

func (u *updater) download(r *release) ([]byte, error) {
	ctx, cancel := context.WithTimeout(context.Background(), 30*time.Minute)
	defer cancel()
	req, err := http.NewRequestWithContext(ctx, "GET", r.url, nil)
	if err != nil {
		return nil, err
	}
	res, err := (&http.Client{}).Do(req)
	if err != nil {
		return nil, err
	}
	defer res.Body.Close()
	if res.StatusCode != 200 {
		return nil, fmt.Errorf("HTTP %d", res.StatusCode)
	}
	var b bytes.Buffer
	h := sha256.New()
	src := io.TeeReader(io.LimitReader(res.Body, 500<<20), h)
	for {
		n, err := io.CopyN(&b, src, 256<<10)
		u.mu.Lock()
		u.got += n
		u.mu.Unlock()
		if err == io.EOF {
			break
		}
		if err != nil {
			return nil, err
		}
	}
	if hex.EncodeToString(h.Sum(nil)) != r.sum {
		return nil, errors.New("the downloaded file is damaged")
	}
	return b.Bytes(), nil
}

// fromZip takes the installer, known by the end of its name, out of the downloaded ZIP.
func fromZip(pack []byte, end string) ([]byte, error) {
	z, err := zip.NewReader(bytes.NewReader(pack), int64(len(pack)))
	if err != nil {
		return nil, err
	}
	for _, f := range z.File {
		if end != "" && strings.HasSuffix(strings.ToLower(f.Name), end) {
			r, err := f.Open()
			if err != nil {
				return nil, err
			}
			defer r.Close()
			return io.ReadAll(io.LimitReader(r, 500<<20))
		}
	}
	return nil, errors.New("the package has no program for this computer")
}

// cleanOld removes the version that the last update replaced.
func cleanOld() {
	p, err := place()
	if err != nil {
		return
	}
	for range 20 {
		if _, err := os.Lstat(p + ".old"); err != nil || os.RemoveAll(p+".old") == nil {
			return
		}
		time.Sleep(time.Second) // the previous program is still closing
	}
}

func (a *App) updateRoutes(post func(string, http.HandlerFunc)) {
	u := &a.up
	post("update/check", func(w http.ResponseWriter, r *http.Request) {
		ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		rel, err := latest(ctx)
		if err != nil {
			fail(w, err)
			return
		}
		if rel == nil || !newer(rel.Version, version) {
			reply(w, map[string]any{"version": ""})
			return
		}
		u.mu.Lock()
		if u.step != "download" && u.step != "install" {
			u.rel = rel
		}
		u.mu.Unlock()
		reply(w, rel)
	})
	post("update/start", func(w http.ResponseWriter, r *http.Request) {
		u.mu.Lock()
		rel := u.rel
		if rel == nil || !rel.Auto || u.step == "download" || u.step == "install" || u.step == "ready" {
			u.mu.Unlock()
			fail(w, errors.New("nothing to install"))
			return
		}
		u.step, u.got, u.err = "download", 0, ""
		u.mu.Unlock()
		go func() {
			b, err := u.download(rel)
			if err == nil {
				u.set("install", "")
				var p string
				if p, err = place(); err == nil {
					if b, err = fromZip(b, packKind()); err == nil {
						err = installPack(b, p)
					}
				}
			}
			if err != nil {
				u.set("error", err.Error())
				return
			}
			u.set("ready", "")
		}()
		reply(w, true)
	})
	post("update/state", func(w http.ResponseWriter, r *http.Request) {
		u.mu.Lock()
		defer u.mu.Unlock()
		out := map[string]any{"step": u.step, "error": u.err, "got": u.got}
		if u.rel != nil {
			out["size"] = u.rel.Size
		}
		reply(w, out)
	})
	post("update/restart", func(w http.ResponseWriter, r *http.Request) {
		p, err := place()
		if err == nil {
			c := exec.Command(p)
			if strings.HasSuffix(p, ".app") {
				c = exec.Command("open", "-n", p)
			}
			err = c.Start()
		}
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, true)
		time.AfterFunc(500*time.Millisecond, a.stop)
	})
}
