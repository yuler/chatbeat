package server

import (
	"crypto/rand"
	"crypto/sha1"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"html"
	"io"
	"net"
	"net/http"
	"net/url"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strconv"
	"strings"
	"time"

	"chatbeat/cli/internal/model"
)

var (
	reMemeItem    = regexp.MustCompile(`^/api/memes/([a-zA-Z0-9][a-zA-Z0-9_-]*)$`)
	reMemeDataURL = regexp.MustCompile(`^data:(image/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$`)
	reImgTag      = regexp.MustCompile(`(?is)<img\b[^>]*>`)
	reDataOrig    = regexp.MustCompile(`(?i)\bdata-original\s*=\s*"([^"]+)"`)
	reAttrTitle   = regexp.MustCompile(`(?i)\b(?:title|alt)\s*=\s*"([^"]*)"`)
	reBingMURL    = regexp.MustCompile(`murl&quot;:&quot;([^&]+)&quot;`)
	reBingTURL    = regexp.MustCompile(`turl&quot;:&quot;([^&]+)&quot;`)
	reBingTitle   = regexp.MustCompile(`&quot;t&quot;:&quot;([^&]*)&quot;`)
)

var memeMIMEToExt = map[string]string{
	"image/png":  "png",
	"image/jpeg": "jpg",
	"image/jpg":  "jpg",
	"image/webp": "webp",
	"image/gif":  "gif",
}

const maxMemeUploadBytes = 12 * 1024 * 1024

var memeHTTPClient = &http.Client{
	Timeout: 12 * time.Second,
}

type memeSearchItem struct {
	ID       string `json:"id"`
	Title    string `json:"title"`
	ImageURL string `json:"imageUrl"`
	ThumbURL string `json:"thumbUrl"`
	Source   string `json:"source"`
}

var defaultBuiltinMemes = []model.MemeAsset{
	{
		ID:      "angry-fire",
		Name:    "暴走血压飙升",
		Src:     "memes/angry-fire.png",
		Mood:    "angry",
		Tags:    []string{"暴怒", "血压高", "发火", "滚", "神经病"},
		Builtin: true,
	},
	{
		ID:      "beg-kneel",
		Name:    "滑跪求原谅",
		Src:     "memes/beg-kneel.png",
		Mood:    "beg",
		Tags:    []string{"求饶", "跪了", "错了", "原谅", "卑微"},
		Builtin: true,
	},
	{
		ID:      "shock-jaw",
		Name:    "瞳孔地震裂开",
		Src:     "memes/shock-jaw.png",
		Mood:    "shock",
		Tags:    []string{"震惊", "离谱", "啊", "问号", "裂开"},
		Builtin: true,
	},
	{
		ID:      "speechless-cat",
		Name:    "淡定无语猫",
		Src:     "memes/speechless-cat.png",
		Mood:    "speechless",
		Tags:    []string{"无语", "你看又急", "行吧", "冷漠", "沉默"},
		Builtin: true,
	},
	{
		ID:      "sad-tears",
		Name:    "委屈爆哭小狗",
		Src:     "memes/sad-tears.png",
		Mood:    "sad",
		Tags:    []string{"委屈", "泪目", "心软", "分不了", "哭哭"},
		Builtin: true,
	},
	{
		ID:      "sweet-hearts",
		Name:    "恋爱脑冒粉泡",
		Src:     "memes/sweet-hearts.png",
		Mood:    "sweet",
		Tags:    []string{"和好", "恋爱脑", "心动", "嘿嘿", "比心"},
		Builtin: true,
	},
	{
		ID:      "smug-glasses",
		Name:    "推眼镜吃瓜大师",
		Src:     "memes/smug-glasses.png",
		Mood:    "smug",
		Tags:    []string{"推眼镜", "暗爽", "看透", "懂的都懂", "帅"},
		Builtin: true,
	},
	{
		ID:      "gossip-popcorn",
		Name:    "前排吃瓜看戏",
		Src:     "memes/gossip-popcorn.png",
		Mood:    "gossip",
		Tags:    []string{"吃瓜", "展开说说", "什么瓜", "进展"},
		Builtin: true,
	},
	{
		ID:      "crazy-meltdown",
		Name:    "发疯精神离家",
		Src:     "memes/crazy-meltdown.png",
		Mood:    "crazy",
		Tags:    []string{"发疯", "人言否", "精神状态", "崩溃", "离大谱"},
		Builtin: true,
	},
}

func (s *Server) memesDir() string {
	return filepath.Join(s.store.StorageDir, "memes")
}

func (s *Server) memesManifestPath() string {
	return filepath.Join(s.memesDir(), "manifest.json")
}

func (s *Server) loadCustomMemes() ([]model.MemeAsset, error) {
	data, err := os.ReadFile(s.memesManifestPath())
	if err != nil {
		if os.IsNotExist(err) {
			return []model.MemeAsset{}, nil
		}
		return nil, err
	}
	var list []model.MemeAsset
	if err := json.Unmarshal(data, &list); err != nil {
		return nil, err
	}
	return list, nil
}

func (s *Server) saveCustomMemes(list []model.MemeAsset) error {
	if err := os.MkdirAll(s.memesDir(), 0o755); err != nil {
		return err
	}
	raw, err := json.MarshalIndent(list, "", "  ")
	if err != nil {
		return err
	}
	return os.WriteFile(s.memesManifestPath(), append(raw, '\n'), 0o644)
}

// ListAllMemes returns built-in memes present on disk merged with custom uploaded memes.
func ListAllMemes(storageDir string) ([]model.MemeAsset, error) {
	memesDir := filepath.Join(storageDir, "memes")
	manifestPath := filepath.Join(memesDir, "manifest.json")
	var custom []model.MemeAsset
	if data, err := os.ReadFile(manifestPath); err == nil {
		if err := json.Unmarshal(data, &custom); err != nil {
			return nil, err
		}
	} else if !os.IsNotExist(err) {
		return nil, err
	}

	seen := make(map[string]bool)
	result := make([]model.MemeAsset, 0, len(defaultBuiltinMemes)+len(custom))

	for _, b := range defaultBuiltinMemes {
		full := filepath.Join(storageDir, filepath.FromSlash(b.Src))
		if _, err := os.Stat(full); err == nil {
			result = append(result, b)
			seen[b.ID] = true
		}
	}
	for _, c := range custom {
		if seen[c.ID] {
			continue
		}
		full := filepath.Join(storageDir, filepath.FromSlash(c.Src))
		if _, err := os.Stat(full); err == nil {
			if c.Tags == nil {
				c.Tags = []string{}
			}
			result = append(result, c)
			seen[c.ID] = true
		}
	}
	sort.SliceStable(result, func(i, j int) bool {
		if result[i].Builtin != result[j].Builtin {
			return !result[i].Builtin
		}
		return result[i].ID < result[j].ID
	})
	return result, nil
}

func (s *Server) listAllMemes() ([]model.MemeAsset, error) {
	return ListAllMemes(s.store.StorageDir)
}

func randomHex(nBytes int) string {
	buf := make([]byte, nBytes)
	_, _ = rand.Read(buf)
	return hex.EncodeToString(buf)
}

func stableMemeSearchID(source, imgURL string) string {
	sum := sha1.Sum([]byte(source + "|" + imgURL))
	return source + "-" + hex.EncodeToString(sum[:6])
}

func isSafePublicImageURL(raw string) (*url.URL, error) {
	parsed, err := url.Parse(strings.TrimSpace(raw))
	if err != nil {
		return nil, fmt.Errorf("图片链接格式无效")
	}
	if parsed.Scheme != "http" && parsed.Scheme != "https" {
		return nil, fmt.Errorf("仅支持 http/https 图片链接")
	}
	host := strings.ToLower(parsed.Hostname())
	if host == "" || host == "localhost" || strings.HasSuffix(host, ".local") {
		return nil, fmt.Errorf("不允许访问本机地址")
	}
	if ip := net.ParseIP(host); ip != nil {
		if ip.IsLoopback() || ip.IsPrivate() || ip.IsLinkLocalUnicast() || ip.IsLinkLocalMulticast() || ip.IsUnspecified() {
			return nil, fmt.Errorf("不允许访问内网 IP 地址")
		}
	}
	return parsed, nil
}

func fetchExternalImageBytes(rawURL string) ([]byte, string, error) {
	parsed, err := isSafePublicImageURL(rawURL)
	if err != nil {
		return nil, "", err
	}
	req, err := http.NewRequest(http.MethodGet, parsed.String(), nil)
	if err != nil {
		return nil, "", err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
	req.Header.Set("Accept", "image/avif,image/webp,image/apng,image/gif,image/*,*/*;q=0.8")
	if strings.Contains(parsed.Hostname(), "soutula.com") {
		req.Header.Set("Referer", "https://www.fabiaoqing.com/")
	}

	resp, err := memeHTTPClient.Do(req)
	if err != nil {
		return nil, "", fmt.Errorf("下载图片失败: %w", err)
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, "", fmt.Errorf("图片源返回 HTTP %d", resp.StatusCode)
	}

	data, err := io.ReadAll(io.LimitReader(resp.Body, maxMemeUploadBytes+1))
	if err != nil {
		return nil, "", fmt.Errorf("读取图片内容失败: %w", err)
	}
	if len(data) == 0 {
		return nil, "", fmt.Errorf("图片内容为空")
	}
	if len(data) > maxMemeUploadBytes {
		return nil, "", fmt.Errorf("梗图文件不能超过 12MB")
	}

	ct := strings.ToLower(strings.TrimSpace(strings.Split(resp.Header.Get("Content-Type"), ";")[0]))
	if _, ok := memeMIMEToExt[ct]; !ok {
		detected := strings.ToLower(http.DetectContentType(data))
		ct = strings.TrimSpace(strings.Split(detected, ";")[0])
	}
	if _, ok := memeMIMEToExt[ct]; !ok {
		return nil, "", fmt.Errorf("该链接不是支持的 PNG/JPG/WebP/GIF 图片（检测到 %s）", ct)
	}
	return data, ct, nil
}

func cleanMemeTags(tags []string) []string {
	seen := make(map[string]bool)
	out := make([]string, 0, len(tags))
	for _, raw := range tags {
		t := strings.TrimSpace(raw)
		if t == "" || seen[t] {
			continue
		}
		seen[t] = true
		out = append(out, t)
	}
	return out
}

func (s *Server) saveMemeBytes(name, mood string, tags []string, data []byte, mimeType string) (model.MemeAsset, error) {
	ext, ok := memeMIMEToExt[strings.ToLower(mimeType)]
	if !ok {
		return model.MemeAsset{}, fmt.Errorf("仅支持 PNG、JPG、WebP、GIF 格式的图片或动图")
	}
	if len(data) == 0 {
		return model.MemeAsset{}, fmt.Errorf("图片内容为空")
	}
	if len(data) > maxMemeUploadBytes {
		return model.MemeAsset{}, fmt.Errorf("梗图文件不能超过 12MB")
	}

	cleanName := strings.TrimSpace(name)
	if cleanName == "" {
		cleanName = "自定义梗图"
	}
	cleanMood := strings.TrimSpace(mood)
	if cleanMood == "" {
		cleanMood = "neutral"
	}

	id := fmt.Sprintf("custom-%s", randomHex(4))
	filename := fmt.Sprintf("%s.%s", id, ext)
	if err := os.MkdirAll(s.memesDir(), 0o755); err != nil {
		return model.MemeAsset{}, err
	}
	destPath := filepath.Join(s.memesDir(), filename)
	if err := os.WriteFile(destPath, data, 0o644); err != nil {
		return model.MemeAsset{}, err
	}

	asset := model.MemeAsset{
		ID:        id,
		Name:      cleanName,
		Src:       "memes/" + filename,
		Mood:      cleanMood,
		Tags:      cleanMemeTags(tags),
		Builtin:   false,
		CreatedAt: time.Now().UTC().Format(time.RFC3339),
	}
	custom, err := s.loadCustomMemes()
	if err != nil {
		return model.MemeAsset{}, err
	}
	custom = append([]model.MemeAsset{asset}, custom...)
	if err := s.saveCustomMemes(custom); err != nil {
		return model.MemeAsset{}, err
	}
	return asset, nil
}

func searchFabiaoqingMemes(query string, page int) ([]memeSearchItem, error) {
	if page < 1 {
		page = 1
	}
	targetURL := fmt.Sprintf(
		"https://www.fabiaoqing.com/search/bqb/keyword/%s/type/bq/page/%d.html",
		url.PathEscape(query),
		page,
	)
	req, err := http.NewRequest(http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9")

	resp, err := memeHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("发表情搜索返回 HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, err
	}

	return parseFabiaoqingHTML(string(raw)), nil
}

func parseFabiaoqingHTML(doc string) []memeSearchItem {
	matches := reImgTag.FindAllString(doc, -1)
	seen := make(map[string]bool)
	items := make([]memeSearchItem, 0, 24)
	for _, tag := range matches {
		m := reDataOrig.FindStringSubmatch(tag)
		if m == nil {
			continue
		}
		imgURL := strings.TrimSpace(html.UnescapeString(m[1]))
		if !strings.HasPrefix(imgURL, "http://") && !strings.HasPrefix(imgURL, "https://") {
			continue
		}
		lower := strings.ToLower(imgURL)
		if strings.Contains(lower, "loading") || strings.Contains(lower, "logo") || strings.Contains(lower, "avatar") {
			continue
		}
		if seen[imgURL] {
			continue
		}
		seen[imgURL] = true

		title := ""
		if tm := reAttrTitle.FindStringSubmatch(tag); tm != nil {
			title = strings.TrimSpace(html.UnescapeString(tm[1]))
		}
		if title == "" {
			title = "中文梗图"
		}
		items = append(items, memeSearchItem{
			ID:       stableMemeSearchID("fabiaoqing", imgURL),
			Title:    title,
			ImageURL: imgURL,
			ThumbURL: imgURL,
			Source:   "fabiaoqing",
		})
		if len(items) >= 36 {
			break
		}
	}
	return items
}

func searchBingMemes(query string, page int) ([]memeSearchItem, error) {
	if page < 1 {
		page = 1
	}
	searchQuery := strings.TrimSpace(query)
	if !strings.Contains(searchQuery, "表情") && !strings.Contains(searchQuery, "梗图") {
		searchQuery += " 表情包"
	}
	first := (page - 1) * 24
	targetURL := fmt.Sprintf(
		"https://cn.bing.com/images/async?q=%s&first=%d&count=24&mmasync=1",
		url.QueryEscape(searchQuery),
		first,
	)
	req, err := http.NewRequest(http.MethodGet, targetURL, nil)
	if err != nil {
		return nil, err
	}
	req.Header.Set("User-Agent", "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36")
	req.Header.Set("Accept-Language", "zh-CN,zh;q=0.9")

	resp, err := memeHTTPClient.Do(req)
	if err != nil {
		return nil, err
	}
	defer resp.Body.Close()
	if resp.StatusCode < 200 || resp.StatusCode >= 300 {
		return nil, fmt.Errorf("Bing 图片搜索返回 HTTP %d", resp.StatusCode)
	}
	raw, err := io.ReadAll(io.LimitReader(resp.Body, 2*1024*1024))
	if err != nil {
		return nil, err
	}

	return parseBingImagesHTML(string(raw), query), nil
}

func parseBingImagesHTML(doc string, fallbackTitle string) []memeSearchItem {
	mMatches := reBingMURL.FindAllStringSubmatchIndex(doc, -1)
	seen := make(map[string]bool)
	items := make([]memeSearchItem, 0, 24)
	for _, loc := range mMatches {
		imgURL := strings.TrimSpace(html.UnescapeString(doc[loc[2]:loc[3]]))
		if !strings.HasPrefix(imgURL, "http://") && !strings.HasPrefix(imgURL, "https://") {
			continue
		}
		if seen[imgURL] {
			continue
		}
		seen[imgURL] = true

		// Inspect nearby snippet for matching turl / title
		start := loc[0] - 250
		if start < 0 {
			start = 0
		}
		end := loc[1] + 350
		if end > len(doc) {
			end = len(doc)
		}
		window := doc[start:end]

		thumbURL := imgURL
		if tm := reBingTURL.FindStringSubmatch(window); tm != nil {
			cand := strings.TrimSpace(html.UnescapeString(tm[1]))
			if strings.HasPrefix(cand, "http://") || strings.HasPrefix(cand, "https://") {
				thumbURL = cand
			}
		}

		title := fallbackTitle
		if titleMatch := reBingTitle.FindStringSubmatch(window); titleMatch != nil {
			cand := strings.TrimSpace(html.UnescapeString(titleMatch[1]))
			if cand != "" {
				title = cand
			}
		}

		items = append(items, memeSearchItem{
			ID:       stableMemeSearchID("bing", imgURL),
			Title:    title,
			ImageURL: imgURL,
			ThumbURL: thumbURL,
			Source:   "bing",
		})
		if len(items) >= 24 {
			break
		}
	}
	return items
}

func (s *Server) handleMemes(w http.ResponseWriter, r *http.Request) bool {
	urlPath := r.URL.Path
	method := r.Method

	if urlPath == "/api/memes/search" && method == http.MethodGet {
		q := strings.TrimSpace(r.URL.Query().Get("q"))
		if q == "" {
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"ok":    false,
				"error": "请输入搜索关键词",
			})
			return true
		}
		source := strings.ToLower(strings.TrimSpace(r.URL.Query().Get("source")))
		if source == "" {
			source = "fabiaoqing"
		}
		page := 1
		if rawPage := strings.TrimSpace(r.URL.Query().Get("page")); rawPage != "" {
			if p, err := strconv.Atoi(rawPage); err == nil && p >= 1 {
				page = p
			}
		}

		var (
			items        []memeSearchItem
			err          error
			usedSource   = source
			fallbackUsed = false
		)
		switch source {
		case "bing":
			items, err = searchBingMemes(q, page)
		case "fabiaoqing":
			items, err = searchFabiaoqingMemes(q, page)
			if err != nil || len(items) == 0 {
				if bingItems, bingErr := searchBingMemes(q, page); bingErr == nil && len(bingItems) > 0 {
					items = bingItems
					err = nil
					usedSource = "bing"
					fallbackUsed = true
				}
			}
		default:
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"ok":    false,
				"error": "不支持的搜索源（支持 fabiaoqing 或 bing）",
			})
			return true
		}

		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]any{
				"ok":    false,
				"error": fmt.Sprintf("搜索失败：%v", err),
			})
			return true
		}
		if items == nil {
			items = []memeSearchItem{}
		}
		writeJSON(w, http.StatusOK, map[string]any{
			"ok":           true,
			"source":       usedSource,
			"fallbackUsed": fallbackUsed,
			"items":        items,
		})
		return true
	}

	if urlPath == "/api/memes/proxy" && method == http.MethodGet {
		rawURL := strings.TrimSpace(r.URL.Query().Get("url"))
		data, ct, err := fetchExternalImageBytes(rawURL)
		if err != nil {
			writeJSON(w, http.StatusBadGateway, map[string]any{
				"ok":    false,
				"error": err.Error(),
			})
			return true
		}
		w.Header().Set("Content-Type", ct)
		w.Header().Set("Cache-Control", "public, max-age=3600")
		w.WriteHeader(http.StatusOK)
		_, _ = w.Write(data)
		return true
	}

	if urlPath == "/api/memes/import-url" && method == http.MethodPost {
		var body struct {
			URL  string   `json:"url"`
			Name string   `json:"name"`
			Mood string   `json:"mood"`
			Tags []string `json:"tags"`
		}
		if err := readJSONBody(r, &body); err != nil {
			writeError(w, err)
			return true
		}
		data, ct, err := fetchExternalImageBytes(body.URL)
		if err != nil {
			writeJSON(w, http.StatusBadRequest, map[string]any{
				"ok":    false,
				"error": err.Error(),
			})
			return true
		}
		asset, err := s.saveMemeBytes(body.Name, body.Mood, body.Tags, data, ct)
		if err != nil {
			writeError(w, err)
			return true
		}
		writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "meme": asset})
		return true
	}

	if urlPath == "/api/memes" {
		switch method {
		case http.MethodGet:
			memes, err := s.listAllMemes()
			if err != nil {
				writeError(w, err)
				return true
			}
			writeJSON(w, http.StatusOK, map[string]any{"memes": memes})
			return true

		case http.MethodPost:
			var body struct {
				Name    string   `json:"name"`
				Mood    string   `json:"mood"`
				Tags    []string `json:"tags"`
				DataURL string   `json:"dataUrl"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return true
			}
			m := reMemeDataURL.FindStringSubmatch(strings.TrimSpace(body.DataURL))
			if m == nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "仅支持 PNG、JPG、WebP、GIF 格式的图片或动图",
				})
				return true
			}
			cleanB64 := strings.ReplaceAll(strings.ReplaceAll(m[2], "\n", ""), "\r", "")
			rawBytes, err := base64.StdEncoding.DecodeString(cleanB64)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "图片 Base64 解码失败",
				})
				return true
			}
			asset, err := s.saveMemeBytes(body.Name, body.Mood, body.Tags, rawBytes, strings.ToLower(m[1]))
			if err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": err.Error(),
				})
				return true
			}
			writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "meme": asset})
			return true
		}
	}

	if m := reMemeItem.FindStringSubmatch(urlPath); m != nil {
		memeID := m[1]
		switch method {
		case http.MethodPatch:
			var body struct {
				Name *string  `json:"name"`
				Mood *string  `json:"mood"`
				Tags []string `json:"tags"`
			}
			if err := readJSONBody(r, &body); err != nil {
				writeError(w, err)
				return true
			}
			custom, err := s.loadCustomMemes()
			if err != nil {
				writeError(w, err)
				return true
			}
			idx := -1
			for i, item := range custom {
				if item.ID == memeID {
					idx = i
					break
				}
			}
			if idx < 0 {
				writeJSON(w, http.StatusNotFound, map[string]any{
					"ok":    false,
					"error": "未找到该自定义梗图（内置梗图不支持编辑）",
				})
				return true
			}
			updated := custom[idx]
			if body.Name != nil {
				trimmed := strings.TrimSpace(*body.Name)
				if trimmed == "" {
					writeJSON(w, http.StatusBadRequest, map[string]any{
						"ok":    false,
						"error": "梗图名称不能为空",
					})
					return true
				}
				updated.Name = trimmed
			}
			if body.Mood != nil {
				trimmed := strings.TrimSpace(*body.Mood)
				if trimmed != "" {
					updated.Mood = trimmed
				}
			}
			if body.Tags != nil {
				updated.Tags = cleanMemeTags(body.Tags)
			}
			if updated.Tags == nil {
				updated.Tags = []string{}
			}
			custom[idx] = updated
			if err := s.saveCustomMemes(custom); err != nil {
				writeError(w, err)
				return true
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true, "meme": updated})
			return true

		case http.MethodDelete:
			custom, err := s.loadCustomMemes()
			if err != nil {
				writeError(w, err)
				return true
			}
			found := false
			next := make([]model.MemeAsset, 0, len(custom))
			var removedSrc string
			for _, item := range custom {
				if item.ID == memeID {
					found = true
					removedSrc = item.Src
					continue
				}
				next = append(next, item)
			}
			if !found {
				writeJSON(w, http.StatusNotFound, map[string]any{
					"ok":    false,
					"error": "未找到该自定义梗图（内置梗图不可删除）",
				})
				return true
			}
			if removedSrc != "" {
				full := filepath.Join(s.store.StorageDir, filepath.FromSlash(removedSrc))
				if isUnderDir(full, s.memesDir()) {
					_ = os.Remove(full)
				}
			}
			if err := s.saveCustomMemes(next); err != nil {
				writeError(w, err)
				return true
			}
			writeJSON(w, http.StatusOK, map[string]any{"ok": true})
			return true
		}
	}

	return false
}
