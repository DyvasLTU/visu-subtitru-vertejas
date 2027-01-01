package main

// The translation services. Each one gets a list of lines and returns the same number of lines.

import (
	"bytes"
	"context"
	"crypto/hmac"
	"crypto/md5"
	"crypto/sha256"
	"encoding/hex"
	"encoding/json"
	"errors"
	"fmt"
	"html"
	"io"
	"math/rand"
	"net/http"
	"net/url"
	"regexp"
	"strconv"
	"strings"
	"time"
)

type Mode struct {
	ID       string            `json:"id"`
	URL      string            `json:"url"`
	Defaults map[string]string `json:"defaults"`
}

type Engine struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Kind   string `json:"kind"`
	Base   string `json:"base"`
	Models string `json:"models"`
	Modes  []Mode `json:"modes"`
}

type Job struct {
	Engine   string            `json:"engine"`
	Mode     string            `json:"mode"`
	Creds    map[string]string `json:"creds"`
	From     string            `json:"from"`
	To       string            `json:"to"`
	FromName string            `json:"fromName"`
	ToName   string            `json:"toName"`
	Texts    []string          `json:"texts"`
	Langs    []string          `json:"langs"`
	eng      *Engine
}

// secret lists the credentials that never go back to the window.
var secret = map[string]bool{"key": true}

var client = &http.Client{Timeout: 5 * time.Minute}

type apiError struct {
	status int
	msg    string
	wait   time.Duration
}

func (e *apiError) Error() string { return e.msg }

// call sends a request and repeats it when the service is busy.
func call(ctx context.Context, method, url string, head map[string]string, body []byte) ([]byte, error) {
	wait := 2 * time.Second
	for try := 0; ; try++ {
		b, err := callOnce(ctx, method, url, head, body)
		var e *apiError
		if err == nil || try >= 3 || !errors.As(err, &e) || (e.status != 429 && e.status != 503 && e.status != 529) {
			return b, err
		}
		if e.wait > time.Minute {
			return nil, err
		}
		pause := max(wait, e.wait)
		select {
		case <-time.After(pause):
		case <-ctx.Done():
			return nil, ctx.Err()
		}
		wait *= 2
	}
}

func callOnce(ctx context.Context, method, url string, head map[string]string, body []byte) ([]byte, error) {
	req, err := http.NewRequestWithContext(ctx, method, url, bytes.NewReader(body))
	if err != nil {
		return nil, err
	}
	if body != nil {
		req.Header.Set("Content-Type", "application/json")
	}
	for k, v := range head {
		req.Header.Set(k, v)
	}
	res, err := client.Do(req)
	if err != nil {
		// The address can contain a key, so only the reason is shown.
		var u interface{ Unwrap() error }
		if errors.As(err, &u) && u.Unwrap() != nil {
			return nil, u.Unwrap()
		}
		return nil, err
	}
	defer res.Body.Close()
	b, err := io.ReadAll(io.LimitReader(res.Body, 32<<20))
	if err != nil {
		return nil, err
	}
	if res.StatusCode >= 300 {
		sec, _ := strconv.Atoi(res.Header.Get("Retry-After"))
		return nil, &apiError{res.StatusCode, fmt.Sprintf("HTTP %d: %s", res.StatusCode, errText(b)), time.Duration(sec) * time.Second}
	}
	return b, nil
}

var tags = regexp.MustCompile(`(?s)<style.*?</style>|<script.*?</script>|<[^>]+>`)

// errText finds the readable part of an error answer.
func errText(b []byte) string {
	var v any
	s := ""
	if json.Unmarshal(b, &v) == nil {
		s = findMsg(v)
	}
	if s == "" {
		s = strings.Join(strings.Fields(tags.ReplaceAllString(string(b), " ")), " ")
	}
	if r := []rune(s); len(r) > 300 {
		s = string(r[:300]) + "…"
	}
	return s
}

func findMsg(v any) string {
	switch x := v.(type) {
	case string:
		return x
	case []any:
		for _, e := range x {
			if s := findMsg(e); s != "" {
				return s
			}
		}
	case map[string]any:
		for _, k := range []string{"message", "Message", "error", "error_msg", "errorMessage", "detail", "responseDetails"} {
			if e, ok := x[k]; ok {
				if s := findMsg(e); s != "" {
					return s
				}
			}
		}
	}
	return ""
}

func js(v any) []byte { b, _ := json.Marshal(v); return b }

func postJSON(ctx context.Context, url string, head map[string]string, in, out any) error {
	b, err := call(ctx, "POST", url, head, js(in))
	if err != nil {
		return err
	}
	if json.Unmarshal(b, out) != nil {
		return fmt.Errorf("unexpected answer: %s", errText(b))
	}
	return nil
}

// codes holds the languages that a service names differently.
var codes = map[string]map[string]string{
	"google":    {"he": "iw", "fil": "tl", "jv": "jw", "pt": "pt-PT", "pt-BR": "pt"},
	"microsoft": {"zh-CN": "zh-Hans", "zh-TW": "zh-Hant", "no": "nb", "sr": "sr-Cyrl", "pt": "pt-PT", "pt-BR": "pt", "mn": "mn-Cyrl", "ku": "kmr", "ckb": "ku", "lg": "lug", "ny": "nya", "rw": "kin", "sn": "sna"},
	"deepl":     {"en": "EN-US", "pt": "PT-PT", "zh-CN": "ZH-HANS", "zh-TW": "ZH-HANT", "no": "NB", "fil": "TL"},
	"libre":     {"zh-CN": "zh-Hans", "zh-TW": "zh-Hant", "no": "nb", "fil": "tl"},
	"amazon":    {"zh-CN": "zh", "fil": "tl", "pt": "pt-PT", "pt-BR": "pt"},
	"yandex":    {"zh-CN": "zh", "fil": "tl"},
	"modernmt":  {"pt": "pt-PT", "fil": "tl"},
	"mymemory":  {"pt": "pt-PT", "no": "nb-NO", "fil": "tl-PH"},
	"baidu": {"zh-CN": "zh", "zh-TW": "cht", "ja": "jp", "ko": "kor", "fr": "fra", "es": "spa", "ar": "ara", "bg": "bul", "et": "est",
		"da": "dan", "fi": "fin", "ro": "rom", "sl": "slo", "sv": "swe", "vi": "vie", "lt": "lit", "lv": "lav", "uk": "ukr"},
}

func code(kind, lang string) string {
	if c, ok := codes[kind][lang]; ok {
		return c
	}
	if kind == "deepl" {
		return strings.ToUpper(lang)
	}
	return lang
}

func srcDeepl(lang string) string {
	return strings.Split(map[bool]string{true: "NB", false: strings.ToUpper(lang)}[lang == "no"], "-")[0]
}

func translate(ctx context.Context, j *Job) ([]string, error) {
	kind, texts := j.eng.Kind, j.Texts
	to, from := code(kind, j.To), ""
	if j.From != "auto" {
		from = code(kind, j.From)
	}
	key := j.Creds["key"]
	out := make([]string, 0, len(texts))
	var err error
	switch {
	case kind == "google" && j.Mode == "nokey":
		out, err = googleFree(ctx, texts, from, to)

	case kind == "google":
		in := map[string]any{"q": texts, "target": to, "format": "text"}
		if from != "" {
			in["source"] = from
		}
		var r struct {
			Data struct {
				Translations []struct {
					TranslatedText string `json:"translatedText"`
				} `json:"translations"`
			} `json:"data"`
		}
		err = postJSON(ctx, "https://translation.googleapis.com/language/translate/v2", map[string]string{"X-Goog-Api-Key": key}, in, &r)
		for _, t := range r.Data.Translations {
			out = append(out, t.TranslatedText)
		}

	case kind == "deepl":
		in := map[string]any{"text": texts, "target_lang": to}
		if from != "" {
			in["source_lang"] = srcDeepl(j.From)
		}
		var r struct {
			Translations []struct {
				Text string `json:"text"`
			} `json:"translations"`
		}
		err = postJSON(ctx, deeplHost(key)+"/v2/translate", deeplHead(key), in, &r)
		for _, t := range r.Translations {
			out = append(out, t.Text)
		}

	case kind == "microsoft":
		in := []map[string]string{}
		for _, t := range texts {
			in = append(in, map[string]string{"Text": t})
		}
		q := url.Values{"api-version": {"3.0"}, "to": {to}}
		if from != "" {
			q.Set("from", from)
		}
		head := map[string]string{"Ocp-Apim-Subscription-Key": key}
		if r := j.Creds["region"]; r != "" {
			head["Ocp-Apim-Subscription-Region"] = r
		}
		var r []struct {
			Translations []struct {
				Text string `json:"text"`
			} `json:"translations"`
		}
		err = postJSON(ctx, "https://api.cognitive.microsofttranslator.com/translate?"+q.Encode(), head, in, &r)
		for _, t := range r {
			if len(t.Translations) > 0 {
				out = append(out, t.Translations[0].Text)
			}
		}

	case kind == "mymemory":
		if from == "" {
			from = "Autodetect"
		}
		for _, t := range texts {
			q := url.Values{"q": {t}, "langpair": {from + "|" + to}}
			if key != "" {
				q.Set("key", key)
			}
			if m := j.Creds["email"]; m != "" {
				q.Set("de", m)
			}
			b, err := callOnce(ctx, "GET", "https://api.mymemory.translated.net/get?"+q.Encode(), nil, nil)
			if err != nil {
				return nil, err
			}
			var r struct {
				ResponseData struct {
					TranslatedText string `json:"translatedText"`
				} `json:"responseData"`
				ResponseStatus  any `json:"responseStatus"`
				ResponseDetails any `json:"responseDetails"`
			}
			if json.Unmarshal(b, &r) != nil {
				return nil, errors.New("unexpected answer: " + errText(b))
			}
			if s := fmt.Sprint(r.ResponseStatus); s != "200" {
				return nil, fmt.Errorf("MyMemory %s: %v", s, r.ResponseDetails)
			}
			out = append(out, html.UnescapeString(r.ResponseData.TranslatedText))
		}

	case kind == "libre":
		if from == "" {
			from = "auto"
		}
		in := map[string]any{"q": texts, "source": from, "target": to, "format": "text"}
		if key != "" {
			in["api_key"] = key
		}
		var r struct {
			TranslatedText []string `json:"translatedText"`
		}
		err = postJSON(ctx, trimURL(j.Creds["url"])+"/translate", nil, in, &r)
		out = r.TranslatedText

	case kind == "yandex":
		in := map[string]any{"texts": texts, "targetLanguageCode": to, "folderId": j.Creds["folder"]}
		if from != "" {
			in["sourceLanguageCode"] = from
		}
		var r struct {
			Translations []struct {
				Text string `json:"text"`
			} `json:"translations"`
		}
		err = postJSON(ctx, "https://translate.api.cloud.yandex.net/translate/v2/translate", map[string]string{"Authorization": "Api-Key " + key}, in, &r)
		for _, t := range r.Translations {
			out = append(out, t.Text)
		}

	case kind == "modernmt":
		in := map[string]any{"q": texts, "target": to}
		if from != "" {
			in["source"] = from
		}
		var r struct {
			Data []struct {
				Translation string `json:"translation"`
			} `json:"data"`
		}
		err = postJSON(ctx, "https://api.modernmt.com/translate", map[string]string{"X-HTTP-Method-Override": "GET", "MMT-ApiKey": key}, in, &r)
		for _, t := range r.Data {
			out = append(out, t.Translation)
		}

	case kind == "papago":
		if from == "" {
			from = "auto"
		}
		head := map[string]string{"X-NCP-APIGW-API-KEY-ID": j.Creds["accessId"], "X-NCP-APIGW-API-KEY": key}
		for _, t := range texts {
			var r struct {
				Message struct {
					Result struct {
						TranslatedText string `json:"translatedText"`
					} `json:"result"`
				} `json:"message"`
			}
			if err := postJSON(ctx, "https://papago.apigw.ntruss.com/nmt/v1/translation", head, map[string]string{"source": from, "target": to, "text": t}, &r); err != nil {
				return nil, err
			}
			out = append(out, r.Message.Result.TranslatedText)
		}

	case kind == "baidu":
		if from == "" {
			from = "auto"
		}
		q, salt := strings.Join(texts, "\n"), strconv.Itoa(rand.Intn(1e9))
		sign := md5.Sum([]byte(j.Creds["accessId"] + q + salt + key))
		form := url.Values{"q": {q}, "from": {from}, "to": {to}, "appid": {j.Creds["accessId"]}, "salt": {salt}, "sign": {hex.EncodeToString(sign[:])}}
		b, err := call(ctx, "POST", "https://fanyi-api.baidu.com/api/trans/vip/translate", map[string]string{"Content-Type": "application/x-www-form-urlencoded"}, []byte(form.Encode()))
		if err != nil {
			return nil, err
		}
		var r struct {
			ErrorCode   any    `json:"error_code"`
			ErrorMsg    string `json:"error_msg"`
			TransResult []struct {
				Dst string `json:"dst"`
			} `json:"trans_result"`
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return nil, err
		}
		if r.ErrorCode != nil {
			return nil, fmt.Errorf("Baidu %v: %s", r.ErrorCode, r.ErrorMsg)
		}
		for _, t := range r.TransResult {
			out = append(out, t.Dst)
		}

	case kind == "amazon":
		if from == "" {
			from = "auto"
		}
		for _, t := range texts {
			s, err := amazon(ctx, j.Creds, from, to, t)
			if err != nil {
				return nil, err
			}
			out = append(out, s)
		}

	case kind == "openai" || kind == "claude":
		return llm(ctx, j)

	default:
		return nil, errors.New("this translator has no automatic mode")
	}
	if err != nil {
		return nil, err
	}
	if len(out) != len(texts) {
		return nil, fmt.Errorf("%s returned %d of %d lines", j.eng.Name, len(out), len(texts))
	}
	return out, nil
}

func trimURL(s string) string { return strings.TrimRight(strings.TrimSpace(s), "/") }

func deeplHost(key string) string {
	if strings.HasSuffix(key, ":fx") {
		return "https://api-free.deepl.com"
	}
	return "https://api.deepl.com"
}

func deeplHead(key string) map[string]string {
	return map[string]string{"Authorization": "DeepL-Auth-Key " + key}
}

// googleFree sends many lines as one text; if the line count does not match, it splits the list.
func googleFree(ctx context.Context, texts []string, from, to string) ([]string, error) {
	sl := from
	if sl == "" {
		sl = "auto"
	}
	q := url.Values{"client": {"gtx"}, "sl": {sl}, "tl": {to}, "dt": {"t"}, "q": {strings.Join(texts, "\n")}}
	b, err := call(ctx, "POST", "https://translate.googleapis.com/translate_a/single", map[string]string{"Content-Type": "application/x-www-form-urlencoded;charset=UTF-8"}, []byte(q.Encode()))
	if err != nil {
		return nil, err
	}
	var v []any
	if json.Unmarshal(b, &v) != nil || len(v) == 0 {
		return nil, errors.New("unexpected answer: " + errText(b))
	}
	var sb strings.Builder
	if parts, ok := v[0].([]any); ok {
		for _, p := range parts {
			if a, ok := p.([]any); ok && len(a) > 0 {
				if s, ok := a[0].(string); ok {
					sb.WriteString(s)
				}
			}
		}
	}
	if sb.Len() == 0 {
		return nil, errors.New("empty answer")
	}
	got := strings.Split(strings.TrimRight(sb.String(), "\n"), "\n")
	if len(got) == len(texts) {
		return got, nil
	}
	if len(texts) == 1 {
		return []string{strings.Join(got, " ")}, nil
	}
	half := len(texts) / 2
	x, err := googleFree(ctx, texts[:half], from, to)
	if err != nil {
		return nil, err
	}
	y, err := googleFree(ctx, texts[half:], from, to)
	if err != nil {
		return nil, err
	}
	return append(x, y...), nil
}

func hm(key []byte, s string) []byte {
	h := hmac.New(sha256.New, key)
	h.Write([]byte(s))
	return h.Sum(nil)
}

func sha(b []byte) string { s := sha256.Sum256(b); return hex.EncodeToString(s[:]) }

func amazon(ctx context.Context, c map[string]string, from, to, text string) (string, error) {
	region := strings.TrimSpace(c["region"])
	host := "translate." + region + ".amazonaws.com"
	body := js(map[string]string{"SourceLanguageCode": from, "TargetLanguageCode": to, "Text": text})
	const target = "AWSShineFrontendService_20170701.TranslateText"
	const signed = "content-type;host;x-amz-date;x-amz-target"
	now := time.Now().UTC()
	at, day := now.Format("20060102T150405Z"), now.Format("20060102")
	canon := "POST\n/\n\ncontent-type:application/x-amz-json-1.1\nhost:" + host + "\nx-amz-date:" + at + "\nx-amz-target:" + target + "\n\n" + signed + "\n" + sha(body)
	scope := day + "/" + region + "/translate/aws4_request"
	k := hm(hm(hm(hm([]byte("AWS4"+c["key"]), day), region), "translate"), "aws4_request")
	sig := hex.EncodeToString(hm(k, "AWS4-HMAC-SHA256\n"+at+"\n"+scope+"\n"+sha([]byte(canon))))
	b, err := call(ctx, "POST", "https://"+host+"/", map[string]string{
		"Content-Type": "application/x-amz-json-1.1", "X-Amz-Target": target, "X-Amz-Date": at,
		"Authorization": "AWS4-HMAC-SHA256 Credential=" + c["accessId"] + "/" + scope + ", SignedHeaders=" + signed + ", Signature=" + sig,
	}, body)
	if err != nil {
		return "", err
	}
	var r struct{ TranslatedText string }
	err = json.Unmarshal(b, &r)
	return r.TranslatedText, err
}

// ---- AI models ---------------------------------------------------------------

func prompt(fromName, toName string, texts []string) (system, user string) {
	if fromName == "" {
		fromName = "the language it is written in"
	}
	system = "You are a professional film subtitle translator. Translate every numbered line from " + fromName + " into " + toName + ".\n" +
		"Rules:\n- Keep the [number] marker at the start of every line.\n- Return exactly one line for every line you get, in the same order. Never merge, split or skip lines.\n" +
		"- Use natural, concise spoken language that fits on screen. Neighbouring lines are context for each other.\n- Keep tags such as <i> and symbols such as ♪.\n- Return only the numbered lines, no comments."
	var b strings.Builder
	for i, t := range texts {
		fmt.Fprintf(&b, "[%d] %s\n", i+1, t)
	}
	return system, b.String()
}

var numbered = regexp.MustCompile(`^\s*\**\[(\d+)\]\**\s?(.*)$`)

func parseNumbered(s string, n int) map[int]string {
	got := map[int]string{}
	last := 0
	for _, l := range strings.Split(strings.ReplaceAll(s, "\r", ""), "\n") {
		if m := numbered.FindStringSubmatch(l); m != nil {
			i, _ := strconv.Atoi(m[1])
			if i >= 1 && i <= n {
				got[i] = strings.TrimSpace(m[2])
				last = i
				continue
			}
		}
		if l = strings.TrimSpace(l); last > 0 && l != "" && !strings.HasPrefix(l, "```") {
			got[last] += " " + l
		}
	}
	return got
}

// llm asks a chat model and asks again for the lines that it left out.
func llm(ctx context.Context, j *Job) ([]string, error) {
	if j.Creds["model"] == "" {
		return nil, errors.New("no model chosen")
	}
	out := make([]string, len(j.Texts))
	todo := make([]int, len(j.Texts))
	for i := range todo {
		todo[i] = i
	}
	for try := 0; try < 3 && len(todo) > 0; try++ {
		part := make([]string, len(todo))
		for i, k := range todo {
			part[i] = j.Texts[k]
		}
		sys, user := prompt(j.FromName, j.ToName, part)
		ans, err := chat(ctx, j, sys, user)
		if err != nil {
			return nil, err
		}
		got := parseNumbered(ans, len(part))
		var left []int
		for i, k := range todo {
			if s := got[i+1]; s != "" {
				out[k] = s
			} else {
				left = append(left, k)
			}
		}
		todo = left
	}
	if len(todo) > 0 {
		return nil, fmt.Errorf("the model skipped %d of %d lines", len(todo), len(j.Texts))
	}
	return out, nil
}

func llmBase(j *Job) string {
	if j.eng.Base != "" {
		return j.eng.Base
	}
	return trimURL(j.Creds["url"])
}

func llmHead(j *Job) map[string]string {
	if j.eng.Kind == "claude" {
		return map[string]string{"anthropic-version": "2023-06-01", "x-api-key": j.Creds["key"]}
	}
	if j.Creds["key"] == "" {
		return nil
	}
	return map[string]string{"Authorization": "Bearer " + j.Creds["key"]}
}

func chat(ctx context.Context, j *Job, system, user string) (string, error) {
	msg := map[string]string{"role": "user", "content": user}
	if j.eng.Kind == "claude" {
		var r struct {
			Content []struct {
				Text string `json:"text"`
			} `json:"content"`
		}
		in := map[string]any{"model": j.Creds["model"], "max_tokens": 8192, "system": system, "messages": []any{msg}}
		if err := postJSON(ctx, llmBase(j)+"/messages", llmHead(j), in, &r); err != nil {
			return "", err
		}
		s := ""
		for _, c := range r.Content {
			s += c.Text
		}
		return s, nil
	}
	var r struct {
		Choices []struct {
			Message struct {
				Content string `json:"content"`
			} `json:"message"`
		} `json:"choices"`
	}
	in := map[string]any{"model": j.Creds["model"], "messages": []any{map[string]string{"role": "system", "content": system}, msg}}
	if err := postJSON(ctx, llmBase(j)+"/chat/completions", llmHead(j), in, &r); err != nil {
		return "", err
	}
	if len(r.Choices) == 0 {
		return "", errors.New("empty answer")
	}
	return r.Choices[0].Message.Content, nil
}

type model struct {
	ID      string  `json:"id"`
	Created float64 `json:"created"`
}

func models(ctx context.Context, j *Job) ([]model, error) {
	u := j.eng.Models
	if u == "" {
		u = llmBase(j) + "/models"
		if j.eng.Kind == "claude" {
			u += "?limit=100"
		}
	}
	b, err := call(ctx, "GET", u, llmHead(j), nil)
	if err != nil {
		return nil, err
	}
	var v any
	if err := json.Unmarshal(b, &v); err != nil {
		return nil, err
	}
	if m, ok := v.(map[string]any); ok {
		if v = m["data"]; v == nil {
			v = m["models"]
		}
	}
	list, _ := v.([]any)
	out := []model{}
	for _, e := range list {
		m, _ := e.(map[string]any)
		id, _ := m["id"].(string)
		if id == "" {
			id, _ = m["name"].(string)
		}
		at, _ := m["created"].(float64)
		if id != "" {
			out = append(out, model{strings.TrimPrefix(id, "models/"), at})
		}
	}
	return out, nil
}

// targets asks the service for the languages it can translate into (in capital letters).
func targets(ctx context.Context, j *Job) (map[string]bool, error) {
	out := map[string]bool{}
	switch j.eng.Kind {
	case "deepl":
		key := j.Creds["key"]
		if key == "" {
			return nil, nil
		}
		b, err := call(ctx, "GET", deeplHost(key)+"/v2/languages?type=target", deeplHead(key), nil)
		if err != nil {
			return nil, err
		}
		var r []struct {
			Language string `json:"language"`
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return nil, err
		}
		for _, l := range r {
			out[strings.ToUpper(l.Language)] = true
		}
	case "libre":
		b, err := call(ctx, "GET", trimURL(j.Creds["url"])+"/languages", nil, nil)
		if err != nil {
			return nil, err
		}
		var r []struct {
			Code string `json:"code"`
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return nil, err
		}
		for _, l := range r {
			out[strings.ToUpper(l.Code)] = true
		}
	case "microsoft":
		b, err := call(ctx, "GET", "https://api.cognitive.microsofttranslator.com/languages?api-version=3.0&scope=translation", nil, nil)
		if err != nil {
			return nil, err
		}
		var r struct {
			Translation map[string]any `json:"translation"`
		}
		if err := json.Unmarshal(b, &r); err != nil {
			return nil, err
		}
		for l := range r.Translation {
			out[strings.ToUpper(l)] = true
		}
	}
	return out, nil
}
