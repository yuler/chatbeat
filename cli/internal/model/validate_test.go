package model

import (
	"encoding/json"
	"os"
	"path/filepath"
	"testing"
)

func validSampleScript() *EpisodeScript {
	dur := 3.0
	return &EpisodeScript{
		Slug:        "ep-1",
		Title:       "测试剧集",
		Theme:       ThemeLight,
		FPS:         30,
		Width:       1080,
		Height:      1920,
		DurationSec: 20,
		Participants: map[string]Participant{
			"me":    {ID: "me", Name: "我"},
			"other": {ID: "other", Name: "老板"},
		},
		Scenes: []ChatScene{
			{
				ID:         "scene-1",
				Title:      "老板",
				StartTime:  0,
				Transition: "slide-left",
				Messages: []ChatMessage{
					{ID: "m1", Type: "time-divider", Time: 0.2, Text: "21:30"},
					{ID: "m2", Type: "text", SenderID: "other", Time: 1.0, Text: "今晚加个班"},
					{ID: "m3", Type: "voice", SenderID: "me", Time: 2.5, DurationSec: &dur, Transcript: "收到"},
				},
			},
		},
		Lyrics: []LyricLine{
			{ID: "l1", StartTime: 1.0, EndTime: 4.0, Text: "加班的夜", Intensity: "chorus"},
		},
	}
}

func TestValidateScript_Valid(t *testing.T) {
	res := ValidateScript(validSampleScript())
	if !res.Valid {
		t.Fatalf("expected valid script, got issues: %+v", res.Issues)
	}
}

func TestValidateScript_InvalidCases(t *testing.T) {
	s := validSampleScript()
	s.Theme = "purple"
	s.Scenes[0].Messages[1].SenderID = "ghost"
	s.Scenes[0].Messages[2].DurationSec = nil
	s.Lyrics[0].EndTime = s.Lyrics[0].StartTime
	s.Effects = []CameraEffect{
		{ID: "e1", Type: "unknown-fx", StartTime: -1},
	}

	res := ValidateScript(s)
	if res.Valid {
		t.Fatal("expected invalid script")
	}
	if len(res.Issues) < 5 {
		t.Fatalf("expected at least 5 issues, got %d: %+v", len(res.Issues), res.Issues)
	}
}

func TestValidateScript_ExistingRepoScripts(t *testing.T) {
	storageProjects := filepath.Join("..", "..", "..", "storage", "projects")
	projEntries, err := os.ReadDir(storageProjects)
	if err != nil {
		t.Skipf("storage/projects not found: %v", err)
	}
	checked := 0
	for _, pe := range projEntries {
		if !pe.IsDir() {
			continue
		}
		epDir := filepath.Join(storageProjects, pe.Name(), "episodes")
		epEntries, err := os.ReadDir(epDir)
		if err != nil {
			continue
		}
		for _, ee := range epEntries {
			if !ee.IsDir() {
				continue
			}
			scriptPath := filepath.Join(epDir, ee.Name(), "script.json")
			data, err := os.ReadFile(scriptPath)
			if err != nil {
				continue
			}
			var s EpisodeScript
			if err := json.Unmarshal(data, &s); err != nil {
				t.Fatalf("failed to unmarshal %s: %v", scriptPath, err)
			}
			res := ValidateScript(&s)
			if !res.Valid {
				t.Errorf("existing repo script %s failed validation: %+v", scriptPath, res.Issues)
			}
			checked++
		}
	}
	if checked == 0 {
		t.Skip("no repo scripts found to validate")
	}
}
