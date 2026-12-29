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
	return New(root, filepath.Join(root, "storage"))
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
	if bossP.CharacterID != "" || bossP.Avatar != "assets/avatar-boss.png" {
		t.Fatalf("expected detached participant with copied avatar, got %+v", bossP)
	}
	if !fileExists(filepath.Join(st.EpisodeDir("proj-a", "ep-1"), "assets", "avatar-boss.png")) {
		t.Fatal("expected copied episode avatar file to exist")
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
	if fileExists(filepath.Join(st.EpisodeDir("p", "e1"), av.Src)) {
		t.Fatal("expected audio file to be deleted")
	}
}
