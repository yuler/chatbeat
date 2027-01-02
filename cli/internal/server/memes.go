package server

import (
	"crypto/rand"
	"encoding/base64"
	"encoding/hex"
	"encoding/json"
	"fmt"
	"net/http"
	"os"
	"path/filepath"
	"regexp"
	"sort"
	"strings"
	"time"

	"chatbeat/cli/internal/model"
)

var (
	reMemeItem    = regexp.MustCompile(`^/api/memes/([a-zA-Z0-9][a-zA-Z0-9_-]*)$`)
	reMemeDataURL = regexp.MustCompile(`^data:(image/(?:png|jpeg|jpg|webp|gif));base64,([A-Za-z0-9+/=\s]+)$`)
)

var memeMIMEToExt = map[string]string{
	"image/png":  "png",
	"image/jpeg": "jpg",
	"image/jpg":  "jpg",
	"image/webp": "webp",
	"image/gif":  "gif",
}

const maxMemeUploadBytes = 12 * 1024 * 1024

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

func (s *Server) handleMemes(w http.ResponseWriter, r *http.Request) bool {
	urlPath := r.URL.Path
	method := r.Method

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
			ext := memeMIMEToExt[strings.ToLower(m[1])]
			cleanB64 := strings.ReplaceAll(strings.ReplaceAll(m[2], "\n", ""), "\r", "")
			rawBytes, err := base64.StdEncoding.DecodeString(cleanB64)
			if err != nil {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "图片 Base64 解码失败",
				})
				return true
			}
			if len(rawBytes) > maxMemeUploadBytes {
				writeJSON(w, http.StatusBadRequest, map[string]any{
					"ok":    false,
					"error": "梗图文件不能超过 12MB",
				})
				return true
			}

			name := strings.TrimSpace(body.Name)
			if name == "" {
				name = "自定义梗图"
			}
			mood := strings.TrimSpace(body.Mood)
			if mood == "" {
				mood = "neutral"
			}
			id := fmt.Sprintf("custom-%s", randomHex(4))
			filename := fmt.Sprintf("%s.%s", id, ext)
			if err := os.MkdirAll(s.memesDir(), 0o755); err != nil {
				writeError(w, err)
				return true
			}
			destPath := filepath.Join(s.memesDir(), filename)
			if err := os.WriteFile(destPath, rawBytes, 0o644); err != nil {
				writeError(w, err)
				return true
			}

			asset := model.MemeAsset{
				ID:        id,
				Name:      name,
				Src:       "memes/" + filename,
				Mood:      mood,
				Tags:      body.Tags,
				Builtin:   false,
				CreatedAt: time.Now().UTC().Format(time.RFC3339),
			}
			if asset.Tags == nil {
				asset.Tags = []string{}
			}
			custom, err := s.loadCustomMemes()
			if err != nil {
				writeError(w, err)
				return true
			}
			custom = append([]model.MemeAsset{asset}, custom...)
			if err := s.saveCustomMemes(custom); err != nil {
				writeError(w, err)
				return true
			}
			writeJSON(w, http.StatusCreated, map[string]any{"ok": true, "meme": asset})
			return true
		}
	}

	if m := reMemeItem.FindStringSubmatch(urlPath); m != nil && method == http.MethodDelete {
		memeID := m[1]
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

	return false
}
