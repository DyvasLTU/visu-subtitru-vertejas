// Visų subtitrų vertėjas. A small local server with the interface in web/, shown in a browser app window.
package main

import (
	"archive/zip"
	"bytes"
	"context"
	"crypto/rand"
	"crypto/subtle"
	"embed"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"errors"
	"flag"
	"fmt"
	"io/fs"
	"net"
	"net/http"
	"os"
	"os/exec"
	"path/filepath"
	"regexp"
	"runtime"
	"strings"
	"sync"
	"time"
)

// version is set by the build tool (tools/build) from the VERSION file.
var version = "dev"

//go:embed web
var web embed.FS

type Config struct {
	UILang string                       `json:"uiLang,omitempty"`
	Theme  string                       `json:"theme,omitempty"`
	Engine string                       `json:"engine,omitempty"`
	Mode   string                       `json:"mode,omitempty"`
	Creds  map[string]map[string]string `json:"creds"`
	UI     map[string]map[string]string `json:"ui"`
}

type App struct {
	dir     string
	token   string
	cfg     Config
	engines []Engine
	byID    map[string]*Engine
	files   []string
	mu      sync.Mutex
	open    int       // connected windows
	last    time.Time // when the last window closed
	seen    bool
	quit    chan struct{}
	once    sync.Once
	up      updater
}

// save writes the settings; the caller holds the lock.
func (a *App) save() {
	b, _ := json.MarshalIndent(a.cfg, "", " ")
	tmp := filepath.Join(a.dir, "config.tmp")
	if os.WriteFile(tmp, b, 0o600) == nil {
		os.Rename(tmp, filepath.Join(a.dir, "config.json"))
	}
}

func reply(w http.ResponseWriter, v any) {
	w.Header().Set("Content-Type", "application/json")
	json.NewEncoder(w).Encode(v)
}

func fail(w http.ResponseWriter, err error) {
	w.Header().Set("Content-Type", "application/json")
	w.WriteHeader(http.StatusBadGateway)
	json.NewEncoder(w).Encode(map[string]string{"error": err.Error()})
}

var errEngine = errors.New("unknown translator")

// job reads a request and adds the saved credentials.
func (a *App) job(r *http.Request) (*Job, error) {
	j := &Job{}
	if err := json.NewDecoder(r.Body).Decode(j); err != nil {
		return nil, err
	}
	e, ok := a.byID[j.Engine]
	if !ok {
		return nil, errEngine
	}
	j.eng = e
	given := j.Creds
	j.Creds = map[string]string{}
	for _, m := range e.Modes {
		if m.ID == j.Mode {
			for k, v := range m.Defaults {
				j.Creds[k] = v
			}
		}
	}
	a.mu.Lock()
	for k, v := range a.cfg.Creds[j.Engine+"/"+j.Mode] {
		if v != "" {
			j.Creds[k] = v
		}
	}
	a.mu.Unlock()
	for k, v := range given {
		if v = strings.TrimSpace(v); v != "" || !secret[k] {
			j.Creds[k] = v
		}
	}
	return j, nil
}

// publicCreds hides the keys.
func (a *App) publicCreds() map[string]map[string]string {
	out := map[string]map[string]string{}
	for id, c := range a.cfg.Creds {
		m := map[string]string{}
		for k, v := range c {
			if secret[k] && v != "" {
				if len(v) >= 12 {
					v = "•••• " + v[len(v)-4:]
				} else {
					v = "••••"
				}
			}
			m[k] = v
		}
		out[id] = m
	}
	return out
}

func (a *App) ok(t string) bool { return subtle.ConstantTimeCompare([]byte(t), []byte(a.token)) == 1 }

func (a *App) stop() { a.once.Do(func() { close(a.quit) }) }

func (a *App) routes() http.Handler {
	mux := http.NewServeMux()
	static, _ := fs.Sub(web, "web")
	files := http.FileServerFS(static)
	mux.HandleFunc("GET /{$}", func(w http.ResponseWriter, r *http.Request) {
		if !a.ok(r.URL.Query().Get("t")) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		b, _ := fs.ReadFile(static, "index.html")
		w.Header().Set("Content-Type", "text/html; charset=utf-8")
		w.Header().Set("Content-Security-Policy", "default-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; frame-ancestors 'none'")
		w.Header().Set("Referrer-Policy", "no-referrer")
		w.Write(b)
	})
	mux.Handle("GET /", files)

	post := func(name string, fn http.HandlerFunc) {
		mux.HandleFunc("POST /api/"+name, func(w http.ResponseWriter, r *http.Request) {
			if !a.ok(r.Header.Get("X-Token")) {
				http.Error(w, "forbidden", http.StatusForbidden)
				return
			}
			fn(w, r)
		})
	}

	mux.HandleFunc("GET /api/alive", func(w http.ResponseWriter, r *http.Request) {
		if !a.ok(r.URL.Query().Get("t")) {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		a.mu.Lock()
		a.open++
		a.seen = true
		a.mu.Unlock()
		defer func() { a.mu.Lock(); a.open--; a.last = time.Now(); a.mu.Unlock() }()
		w.Header().Set("Content-Type", "text/event-stream")
		for {
			if _, err := fmt.Fprint(w, ": ok\n\n"); err != nil {
				return
			}
			if f, ok := w.(http.Flusher); ok {
				f.Flush()
			}
			select {
			case <-time.After(5 * time.Second):
			case <-r.Context().Done():
				return
			}
		}
	})
	mux.HandleFunc("GET /tess/lang/{token}/{file}", a.ocrData)

	post("state", func(w http.ResponseWriter, r *http.Request) {
		a.mu.Lock()
		locale, region := systemLocale()
		out := map[string]any{"version": version, "os": runtime.GOOS, "locale": locale, "region": region,
			"uiLang": a.cfg.UILang, "theme": a.cfg.Theme, "engine": a.cfg.Engine, "mode": a.cfg.Mode,
			"creds": a.publicCreds(), "ui": a.cfg.UI}
		files := a.files
		a.files = nil
		b, _ := json.Marshal(out) // the maps belong to the settings
		a.mu.Unlock()
		if len(files) > 0 {
			var list []map[string]string
			for _, f := range companions(files) {
				if s, err := os.Stat(f); err != nil || s.Size() > 200<<20 {
					continue
				}
				if d, err := os.ReadFile(f); err == nil {
					list = append(list, map[string]string{"name": filepath.Base(f), "data": base64.StdEncoding.EncodeToString(d)})
				}
			}
			if list != nil {
				out = map[string]any{}
				json.Unmarshal(b, &out)
				out["files"] = list
				reply(w, out)
				return
			}
		}
		w.Header().Set("Content-Type", "application/json")
		w.Write(b)
	})

	post("settings", func(w http.ResponseWriter, r *http.Request) {
		var in struct {
			UILang       *string           `json:"uiLang"`
			UIName       string            `json:"uiName"`
			UIData       map[string]string `json:"uiData"`
			Theme        *string           `json:"theme"`
			Engine, Mode string
			Creds        map[string]string `json:"creds"`
			Forget       bool              `json:"forget"`
		}
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			fail(w, err)
			return
		}
		a.mu.Lock()
		defer a.mu.Unlock()
		if in.UILang != nil {
			a.cfg.UILang = *in.UILang
		}
		if in.UIName != "" && len(in.UIData) > 0 {
			a.cfg.UI[in.UIName] = in.UIData
		}
		if in.Theme != nil {
			a.cfg.Theme = *in.Theme
		}
		if in.Engine != "" && in.Mode != "" {
			id := in.Engine + "/" + in.Mode
			if in.Forget {
				delete(a.cfg.Creds, id)
			} else {
				a.cfg.Engine, a.cfg.Mode = in.Engine, in.Mode
				if len(in.Creds) > 0 {
					c := a.cfg.Creds[id]
					if c == nil {
						c = map[string]string{}
						a.cfg.Creds[id] = c
					}
					for k, v := range in.Creds {
						if v = strings.TrimSpace(v); v != "" || !secret[k] {
							c[k] = v
						}
					}
				}
			}
		}
		a.save()
		reply(w, map[string]any{"creds": a.publicCreds()})
	})

	post("translate", func(w http.ResponseWriter, r *http.Request) {
		j, err := a.job(r)
		if err != nil {
			fail(w, err)
			return
		}
		out, err := translate(r.Context(), j)
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, map[string]any{"texts": out})
	})
	post("prompt", func(w http.ResponseWriter, r *http.Request) {
		j, err := a.job(r)
		if err != nil {
			fail(w, err)
			return
		}
		sys, user := prompt(j.FromName, j.ToName, j.Texts)
		reply(w, map[string]any{"text": sys + "\n\n" + user})
	})
	post("models", func(w http.ResponseWriter, r *http.Request) {
		j, err := a.job(r)
		if err != nil {
			fail(w, err)
			return
		}
		out, err := models(r.Context(), j)
		if err != nil {
			fail(w, err)
			return
		}
		reply(w, map[string]any{"models": out})
	})
	post("langs", func(w http.ResponseWriter, r *http.Request) {
		j, err := a.job(r)
		if err != nil {
			fail(w, err)
			return
		}
		ctx, cancel := context.WithTimeout(r.Context(), 20*time.Second)
		defer cancel()
		has, err := targets(ctx, j)
		if err != nil {
			fail(w, err)
			return
		}
		if len(has) == 0 {
			reply(w, map[string]any{"langs": nil})
			return
		}
		out := []string{}
		for _, l := range j.Langs {
			if has[strings.ToUpper(code(j.eng.Kind, l))] {
				out = append(out, l)
			}
		}
		reply(w, map[string]any{"langs": out})
	})
	post("zip", func(w http.ResponseWriter, r *http.Request) {
		var in []struct{ Name, Text string }
		if err := json.NewDecoder(r.Body).Decode(&in); err != nil {
			fail(w, err)
			return
		}
		var b bytes.Buffer
		z := zip.NewWriter(&b)
		for _, f := range in {
			if e, err := z.CreateHeader(&zip.FileHeader{Name: f.Name, Method: zip.Deflate, Modified: time.Now()}); err == nil {
				e.Write([]byte(f.Text))
			}
		}
		z.Close()
		w.Header().Set("Content-Type", "application/zip")
		w.Write(b.Bytes())
	})
	post("open", func(w http.ResponseWriter, r *http.Request) {
		var in struct{ URL string }
		json.NewDecoder(r.Body).Decode(&in)
		known := in.URL == releasesPage
		for _, e := range a.byID {
			for _, m := range e.Modes {
				known = known || m.URL != "" && m.URL == in.URL
			}
		}
		if !known {
			fail(w, errors.New("unknown address"))
			return
		}
		openURL(in.URL)
		reply(w, true)
	})
	post("quit", func(w http.ResponseWriter, r *http.Request) {
		reply(w, true)
		time.AfterFunc(300*time.Millisecond, a.stop)
	})
	a.updateRoutes(post)

	return http.HandlerFunc(func(w http.ResponseWriter, r *http.Request) {
		if h, _, _ := net.SplitHostPort(r.Host); h != "127.0.0.1" {
			http.Error(w, "forbidden", http.StatusForbidden)
			return
		}
		w.Header().Set("Cache-Control", "no-store")
		mux.ServeHTTP(w, r)
	})
}

func main() {
	noWindow := flag.Bool("no-window", false, "only print the address")
	flag.Parse()
	place()
	conf, err := os.UserConfigDir()
	if err != nil {
		if conf = os.Getenv("TMPDIR"); conf == "" {
			conf = os.TempDir()
		}
	}
	a, addr, err := serve(filepath.Join(conf, "SRT-Vertejas"), flag.Args())
	if err != nil {
		fmt.Fprintln(os.Stderr, err)
		os.Exit(1)
	}
	go cleanOld()
	fmt.Fprintln(os.Stdout, addr)
	if !*noWindow {
		openWindow(addr, filepath.Join(a.dir, "window"))
	}
	start := time.Now()
	for {
		select {
		case <-a.quit:
			return
		case <-time.After(time.Second):
		}
		a.mu.Lock()
		gone := a.seen && a.open == 0 && time.Since(a.last) > 10*time.Second && !a.up.busy()
		never := !a.seen && time.Since(start) > 5*time.Minute
		a.mu.Unlock()
		if !*noWindow && (gone || never) {
			return
		}
	}
}

// serve starts the program without a window and gives the address of its page.
func serve(dir string, files []string) (*App, string, error) {
	a := &App{dir: dir, files: files, quit: make(chan struct{}), last: time.Now(), byID: map[string]*Engine{}}
	os.MkdirAll(a.dir, 0o700)
	if b, err := os.ReadFile(filepath.Join(a.dir, "config.json")); err == nil {
		json.Unmarshal(b, &a.cfg)
	}
	if a.cfg.Creds == nil {
		a.cfg.Creds = map[string]map[string]string{}
	}
	if a.cfg.UI == nil {
		a.cfg.UI = map[string]map[string]string{}
	}
	b, _ := web.ReadFile("web/providers.json")
	if err := json.Unmarshal(b, &a.engines); err != nil {
		return nil, "", err
	}
	for i := range a.engines {
		a.byID[a.engines[i].ID] = &a.engines[i]
	}
	key := make([]byte, 24)
	rand.Read(key)
	a.token = hex.EncodeToString(key)
	l, err := net.Listen("tcp", "127.0.0.1:0")
	if err != nil {
		return nil, "", err
	}
	go (&http.Server{Handler: a.routes()}).Serve(l)
	return a, "http://" + l.Addr().String() + "/?t=" + a.token, nil
}

// companions adds the second DVD file when only one of .idx and .sub was given.
func companions(files []string) []string {
	if len(files) != 1 {
		return files
	}
	ext := filepath.Ext(files[0])
	if o := map[string]string{".idx": ".sub", ".sub": ".idx", ".IDX": ".SUB", ".SUB": ".IDX"}[ext]; o != "" {
		return []string{files[0], strings.TrimSuffix(files[0], ext) + o}
	}
	return files
}

var ocrName = regexp.MustCompile(`^([a-z]{3}(?:_[a-z]+)?)\.traineddata\.gz$`)

// ocrData gives the letter shapes of a language: built in, saved earlier, or downloaded once.
func (a *App) ocrData(w http.ResponseWriter, r *http.Request) {
	name := r.PathValue("file")
	m := ocrName.FindStringSubmatch(name)
	if m == nil || !a.ok(r.PathValue("token")) {
		http.Error(w, "forbidden", http.StatusForbidden)
		return
	}
	w.Header().Set("Content-Type", "application/octet-stream")
	if b, err := web.ReadFile("web/tess/lang/" + name); err == nil {
		w.Write(b)
		return
	}
	dir := filepath.Join(a.dir, "ocr")
	file := filepath.Join(dir, name)
	b, err := os.ReadFile(file)
	if err != nil {
		b, err = call(r.Context(), "GET", "https://cdn.jsdelivr.net/npm/@tesseract.js-data/"+m[1]+"@1/4.0.0_best_int/"+name, nil, nil)
		if err != nil || len(b) < 1000 || b[0] != 0x1f || b[1] != 0x8b {
			http.Error(w, "not available", http.StatusBadGateway)
			return
		}
		os.MkdirAll(dir, 0o700)
		if os.WriteFile(file+".tmp", b, 0o600) == nil {
			os.Rename(file+".tmp", file)
		}
	}
	w.Write(b)
}

func openWindow(addr, profile string) {
	args := []string{"--app=" + addr, "--user-data-dir=" + profile, "--window-size=1240,820", "--no-first-run", "--no-default-browser-check", "--disable-features=Translate"}
	for _, b := range browsers() {
		p, err := exec.LookPath(b)
		if err != nil {
			continue
		}
		c := exec.Command(p, args...)
		if c.Start() == nil {
			go c.Wait()
			return
		}
	}
	openURL(addr)
}
