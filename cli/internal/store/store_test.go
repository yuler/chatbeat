package store

import (
	"errors"
	"os"
	"path/filepath"
	"testing"

	"chatbeat/cli/internal/model"
)

func newTempStore(t *testing.T) *Store {
	t.Helper()
	root := t.TempDir()
	st, err := Open(root, filepath.Join(root, "storage"), "")
	if err != nil {
		t.Fatalf("Open temp store: %v", err)
	}
	t.Cleanup(func() {
		_ = st.Close()
	})
	return st
}

func TestProjectCharacterEpisodeLifecycle(t *testing.T) {
	st := newTempStore(t)

	// Create project
	proj, err := st.CreateProject(CreateProjectInput{
		Name:        "测试项目",
		Slug:        "proj-a",
		Description: "desc",
		WechatTheme: model.ThemeDark,
	})
	if err != nil {
		t.Fatalf("CreateProject: %v", err)
	}
	if proj.Slug != "proj-a" || proj.WechatTheme != model.ThemeDark {
		t.Fatalf("unexpected project: %+v", proj)
	}

	// Create global character linked to project
	ch, err := st.CreateCharacter(CreateCharacterInput{
		ID:                "boss",
		Nickname:          "老板",
		Bio:               "卷王",
		LinkToProjectSlug: "proj-a",
	})
	if err != nil {
		t.Fatalf("CreateCharacter: %v", err)
	}
	if len(ch.UsedInProjects) != 1 || ch.UsedInProjects[0] != "proj-a" {
		t.Fatalf("expected character linked to proj-a, got %+v", ch.UsedInProjects)
	}

	// Set character avatar from temp PNG file
	avatarSrc := filepath.Join(t.TempDir(), "boss.png")
	if err := os.WriteFile(avatarSrc, []byte("fake-png-bytes"), 0o644); err != nil {
		t.Fatal(err)
	}
	ch, err = st.SetCharacterAvatar("boss", avatarSrc)
	if err != nil {
		t.Fatalf("SetCharacterAvatar: %v", err)
	}
	if ch.Avatar != "avatars/boss.png" {
		t.Fatalf("unexpected avatar path: %s", ch.Avatar)
	}

	// Create episode (inherits linked character + project theme)
	sum, script, err := st.CreateEpisode(CreateEpisodeInput{
		ProjectSlug: "proj-a",
		Title:       "第一集",
		Slug:        "ep-1",
	})
	if err != nil {
		t.Fatalf("CreateEpisode: %v", err)
	}
	if sum.Theme != model.ThemeDark {
		t.Fatalf("expected inherited dark theme, got %s", sum.Theme)
	}
	if _, ok := script.Participants["boss"]; !ok {
		t.Fatalf("expected linked character 'boss' in starter script participants: %+v", script.Participants)
	}

	// Unique episode resolution works with bare slug
	ref, err := st.ResolveEpisode("ep-1")
	if err != nil {
		t.Fatalf("ResolveEpisode bare slug: %v", err)
	}
	if ref.String() != "proj-a/ep-1" {
		t.Fatalf("unexpected ref: %s", ref.String())
	}

	// Second project with same episode slug causes ambiguity on bare slug
	if _, err := st.CreateProject(CreateProjectInput{Name: "Project B", Slug: "proj-b"}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.CreateEpisode(CreateEpisodeInput{
		ProjectSlug: "proj-b",
		Title:       "Clone EP",
		Slug:        "ep-1",
		CloneFrom:   "proj-a/ep-1",
	}); err != nil {
		t.Fatalf("CreateEpisode clone: %v", err)
	}
	if _, err := st.ResolveEpisode("ep-1"); !errors.Is(err, ErrInvalid) {
		t.Fatalf("expected ambiguity ErrInvalid, got %v", err)
	}
	if ref, err := st.ResolveEpisode("proj-b/ep-1"); err != nil || ref.ProjectSlug != "proj-b" {
		t.Fatalf("expected qualified ref to resolve, got %v, %v", ref, err)
	}

	// Delete global character detaches from project and snapshots avatar into episodes
	delRes, err := st.DeleteCharacter("boss")
	if err != nil {
		t.Fatalf("DeleteCharacter: %v", err)
	}
	if len(delRes.DetachedProjects) != 1 || len(delRes.DetachedEpisodes) != 2 {
		t.Fatalf("unexpected detach result: %+v", delRes)
	}
	updatedScript, err := st.GetScript("proj-a/ep-1")
	if err != nil {
		t.Fatal(err)
	}
	bossP := updatedScript.Participants["boss"]
	if bossP.CharacterID != "" || bossP.Avatar != "avatars/proj-a__ep-1__boss.png" {
		t.Fatalf("expected detached participant with copied flat avatar, got %+v", bossP)
	}
	if !fileExists(filepath.Join(st.AvatarsDir(), "proj-a__ep-1__boss.png")) {
		t.Fatal("expected copied episode avatar file to exist in storage/avatars/")
	}
}

func TestAudioVersionsLifecycle(t *testing.T) {
	st := newTempStore(t)
	if _, err := st.CreateProject(CreateProjectInput{Name: "P", Slug: "p"}); err != nil {
		t.Fatal(err)
	}
	if _, _, err := st.CreateEpisode(CreateEpisodeInput{ProjectSlug: "p", Title: "E1", Slug: "e1"}); err != nil {
		t.Fatal(err)
	}

	mp3Path := filepath.Join(t.TempDir(), "beat.mp3")
	if err := os.WriteFile(mp3Path, []byte("fake-mp3"), 0o644); err != nil {
		t.Fatal(err)
	}

	av, err := st.AddAudio("p/e1", AddAudioInput{
		FilePath: mp3Path,
		Style:    "洗脑说唱",
		Activate: true,
	})
	if err != nil {
		t.Fatalf("AddAudio: %v", err)
	}
	if av.Version != 1 || av.Label != "V1 · 洗脑说唱" {
		t.Fatalf("unexpected AudioVersion: %+v", av)
	}

	sc, err := st.GetScript("p/e1")
	if err != nil {
		t.Fatal(err)
	}
	if sc.ActiveAudioVersionID != av.ID || sc.Audio != av.Src {
		t.Fatalf("expected active audio to be set, got id=%s src=%s", sc.ActiveAudioVersionID, sc.Audio)
	}

	// Switch to none
	sc, err = st.UseAudio("p/e1", "none")
	if err != nil {
		t.Fatal(err)
	}
	if sc.ActiveAudioVersionID != "" || sc.Audio != "" {
		t.Fatalf("expected cleared active audio, got %+v", sc)
	}

	// Delete audio version
	if _, err := st.DeleteAudio("p/e1", av.ID); err != nil {
		t.Fatalf("DeleteAudio: %v", err)
	}
	if fileExists(filepath.Join(st.StorageDir, filepath.FromSlash(av.Src))) {
		t.Fatal("expected audio file to be deleted")
	}
}

func TestLegacyJSONAutoMigrationAndSnapshotRoundTrip(t *testing.T) {
	root := t.TempDir()
	storageDir := filepath.Join(root, "storage")

	// Seed legacy JSON files on disk
	charsDir := filepath.Join(storageDir, "characters")
	if err := os.MkdirAll(charsDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(charsDir, "characters.json"), []byte(`[
		{"id":"boss","nickname":"老板","avatarColor":"#07C160","avatarText":"老","createdAt":"2026-01-01T00:00:00.000Z","updatedAt":"2026-01-01T00:00:00.000Z"}
	]`), 0o644); err != nil {
		t.Fatal(err)
	}

	epDir := filepath.Join(storageDir, "projects", "demo", "episodes", "ep-1")
	if err := os.MkdirAll(epDir, 0o755); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(storageDir, "projects", "demo", "project.json"), []byte(`{
		"slug":"demo","name":"Demo Project","wechatTheme":"dark","characterIds":["boss"],"createdAt":"2026-01-01T00:00:00.000Z","updatedAt":"2026-01-01T00:00:00.000Z"
	}`), 0o644); err != nil {
		t.Fatal(err)
	}
	if err := os.WriteFile(filepath.Join(epDir, "script.json"), []byte(`{
		"slug":"ep-1","title":"第一集","theme":"dark","fps":30,"width":1080,"height":1920,"durationSec":12,
		"participants":{"boss":{"id":"boss","characterId":"boss","name":"老板"}},
		"scenes":[{"id":"s1","title":"老板","startTime":0,"messages":[]}],
		"lyrics":[]
	}`), 0o644); err != nil {
		t.Fatal(err)
	}

	// Opening the store auto-migrates and deletes legacy JSON files
	st, err := Open(root, storageDir, "")
	if err != nil {
		t.Fatalf("Open with legacy JSON: %v", err)
	}
	defer st.Close()

	if fileExists(filepath.Join(charsDir, "characters.json")) {
		t.Fatal("expected legacy characters.json to be removed after auto-migration")
	}
	if fileExists(filepath.Join(epDir, "script.json")) {
		t.Fatal("expected legacy script.json to be removed after auto-migration")
	}

	chars := st.ListCharacters()
	if len(chars) != 1 || chars[0].ID != "boss" || len(chars[0].UsedInEpisodes) != 1 || chars[0].UsedInEpisodes[0] != "demo/ep-1" {
		t.Fatalf("unexpected migrated characters: %+v", chars)
	}

	// Snapshot export + import into a brand new DB
	snap, err := st.ExportSnapshot()
	if err != nil {
		t.Fatalf("ExportSnapshot: %v", err)
	}

	st2 := newTempStore(t)
	if _, err := st2.ImportSnapshot(snap, true); err != nil {
		t.Fatalf("ImportSnapshot: %v", err)
	}
	proj, err := st2.GetProject("demo")
	if err != nil {
		t.Fatalf("GetProject after import: %v", err)
	}
	if proj.Name != "Demo Project" || len(proj.Episodes) != 1 {
		t.Fatalf("unexpected imported project: %+v", proj)
	}
}

func TestEpisodeExtrasPersistStripStageFields(t *testing.T) {
	st := newTempStore(t)
	if _, err := st.CreateProject(CreateProjectInput{Name: "P", Slug: "p"}); err != nil {
		t.Fatal(err)
	}
	if _, script, err := st.CreateEpisode(CreateEpisodeInput{ProjectSlug: "p", Title: "E", Slug: "e"}); err != nil {
		t.Fatal(err)
	} else {
		yes := true
		script.StageMode = "strip"
		script.ShowLyricsInStrip = &yes
		script.StripWallpaper = "midnight-wave"
		script.LyricPosition = &model.LyricPosition{X: 40, Y: 60}
		script.Scenes[0].Messages[0].Motion = "pan-scan"
		end := 2.5
		script.Scenes[0].Messages[0].EndTime = &end
		if _, _, err := st.SetScript("p/e", script, true); err != nil {
			t.Fatalf("SetScript: %v", err)
		}
	}
	got, err := st.GetScript("p/e")
	if err != nil {
		t.Fatal(err)
	}
	if got.StageMode != "strip" || got.StripWallpaper != "midnight-wave" ||
		got.ShowLyricsInStrip == nil || !*got.ShowLyricsInStrip {
		t.Fatalf("strip fields lost: %+v", got)
	}
	if got.LyricPosition == nil || got.LyricPosition.X != 40 {
		t.Fatalf("lyricPosition lost: %+v", got.LyricPosition)
	}
	m := got.Scenes[0].Messages[0]
	if m.Motion != "pan-scan" || m.EndTime == nil || *m.EndTime != 2.5 {
		t.Fatalf("message strip fields lost: %+v", m)
	}
}
