package model

import (
	"fmt"
	"strings"
)

// ValidationIssue describes a single schema or semantic error in an EpisodeScript.
type ValidationIssue struct {
	Path    string `json:"path"`
	Message string `json:"message"`
}

func (v ValidationIssue) String() string {
	return fmt.Sprintf("%s: %s", v.Path, v.Message)
}

// ValidationResult holds the outcome of ValidateScript.
type ValidationResult struct {
	Valid  bool              `json:"valid"`
	Issues []ValidationIssue `json:"issues"`
}

var validTransitions = map[string]bool{
	"":            true,
	"none":        true,
	"random":      true,
	"slide-left":  true,
	"notif-drop":  true,
	"snap-cut":    true,
	"slide-right": true,
	"slide-up":    true,
	"flip":        true,
	"zoom-in":     true,
	"fade":        true,
}

var validEffectTypes = map[string]bool{
	"zoom-punch": true,
	"shake":      true,
	"twist":      true,
	"glitch":     true,
	"heartbeat":  true,
	"beat-pulse": true,
	"flash":      true,
}

var validLyricIntensities = map[string]bool{
	"":       true,
	"normal": true,
	"chorus": true,
	"drop":   true,
}

var validStageModes = map[string]bool{
	"":      true,
	"phone": true,
	"strip": true,
}

var validStripWallpapers = map[string]bool{
	"":              true,
	"default":       true,
	"midnight-wave": true,
	"obsidian":      true,
	"warm-paper":    true,
	"custom":        true,
}

var validStripMotions = map[string]bool{
	"":            true,
	"auto":        true,
	"pop":         true,
	"clone-stack": true,
	"stamp-pile":  true,
	"echo-trail":  true,
	"pan-scan":    true,
	"wipe-reveal": true,
	"wave-ribbon": true,
	"page-curl":   true,
	"whip-slide":  true,
	"diag-tilt":   true,
	"mirror-tile": true,
	"rgb-scream":  true,
}

var validStripVFX = map[string]bool{
	"":           true,
	"auto":       true,
	"none":       true,
	"fire":       true,
	"hearts":     true,
	"speedlines": true,
	"sparks":     true,
	"impact":     true,
}

var validMessageMoods = map[string]bool{
	"":           true,
	"neutral":    true,
	"shock":      true,
	"angry":      true,
	"beg":        true,
	"speechless": true,
	"sweet":      true,
	"smug":       true,
	"sad":        true,
	"gossip":     true,
	"crazy":      true,
}

var validMessageEnergies = map[string]bool{
	"":       true,
	"calm":   true,
	"normal": true,
	"high":   true,
	"climax": true,
}

var validLyricStyles = map[string]bool{
	"":              true,
	"auto":          true,
	"slam":          true,
	"double":        true,
	"pop-word":      true,
	"kinetic-slide": true,
}

// ValidateScript performs strict structural and semantic validation on an EpisodeScript.
func ValidateScript(s *EpisodeScript) ValidationResult {
	issues := make([]ValidationIssue, 0)
	add := func(path, msg string) {
		issues = append(issues, ValidationIssue{Path: path, Message: msg})
	}

	if s == nil {
		add("$", "script is null")
		return ValidationResult{Valid: false, Issues: issues}
	}

	if strings.TrimSpace(s.Title) == "" {
		add("title", "must not be empty")
	}
	if s.Theme != ThemeLight && s.Theme != ThemeDark {
		add("theme", fmt.Sprintf("invalid theme %q (expected \"light\" or \"dark\")", s.Theme))
	}
	if !validStageModes[s.StageMode] {
		add("stageMode", fmt.Sprintf("invalid stageMode %q (expected \"phone\" or \"strip\")", s.StageMode))
	}
	if !validStripWallpapers[s.StripWallpaper] {
		add("stripWallpaper", fmt.Sprintf("invalid stripWallpaper %q", s.StripWallpaper))
	}
	if s.FPS <= 0 || s.FPS > 240 {
		add("fps", fmt.Sprintf("must be between 1 and 240 (got %d)", s.FPS))
	}
	if s.Width <= 0 {
		add("width", fmt.Sprintf("must be > 0 (got %d)", s.Width))
	}
	if s.Height <= 0 {
		add("height", fmt.Sprintf("must be > 0 (got %d)", s.Height))
	}
	if s.DurationSec <= 0 {
		add("durationSec", fmt.Sprintf("must be > 0 (got %v)", s.DurationSec))
	}

	// Participants
	if len(s.Participants) == 0 {
		add("participants", "must define at least one participant")
	}
	for key, p := range s.Participants {
		prefix := fmt.Sprintf("participants.%s", key)
		if strings.TrimSpace(p.ID) == "" {
			add(prefix+".id", "must not be empty")
		} else if p.ID != key {
			add(prefix+".id", fmt.Sprintf("id %q does not match map key %q", p.ID, key))
		}
		if strings.TrimSpace(p.Name) == "" {
			add(prefix+".name", "must not be empty")
		}
	}

	// Audio versions
	audioIDs := make(map[string]bool)
	for i, av := range s.AudioVersions {
		prefix := fmt.Sprintf("audioVersions[%d]", i)
		if strings.TrimSpace(av.ID) == "" {
			add(prefix+".id", "must not be empty")
		} else if audioIDs[av.ID] {
			add(prefix+".id", fmt.Sprintf("duplicate audioVersion id %q", av.ID))
		} else {
			audioIDs[av.ID] = true
		}
		if strings.TrimSpace(av.Src) == "" {
			add(prefix+".src", "must not be empty")
		}
		if av.Version <= 0 {
			add(prefix+".version", fmt.Sprintf("must be > 0 (got %d)", av.Version))
		}
	}
	if s.ActiveAudioVersionID != "" && len(s.AudioVersions) > 0 && !audioIDs[s.ActiveAudioVersionID] {
		add("activeAudioVersionId", fmt.Sprintf("references unknown audioVersion id %q", s.ActiveAudioVersionID))
	}

	// Scenes
	if len(s.Scenes) == 0 {
		add("scenes", "must contain at least one scene")
	}
	sceneIDs := make(map[string]bool)
	for i, sc := range s.Scenes {
		prefix := fmt.Sprintf("scenes[%d]", i)
		if strings.TrimSpace(sc.ID) == "" {
			add(prefix+".id", "must not be empty")
		} else if sceneIDs[sc.ID] {
			add(prefix+".id", fmt.Sprintf("duplicate scene id %q", sc.ID))
		} else {
			sceneIDs[sc.ID] = true
		}
		if strings.TrimSpace(sc.Title) == "" {
			add(prefix+".title", "must not be empty")
		}
		if sc.StartTime < 0 {
			add(prefix+".startTime", fmt.Sprintf("must be >= 0 (got %v)", sc.StartTime))
		}
		if s.DurationSec > 0 && sc.StartTime > s.DurationSec {
			add(prefix+".startTime", fmt.Sprintf("startTime %v exceeds episode durationSec %v", sc.StartTime, s.DurationSec))
		}
		if !validTransitions[sc.Transition] {
			add(prefix+".transition", fmt.Sprintf("invalid transition %q", sc.Transition))
		}
		if !validStageModes[sc.StageMode] {
			add(prefix+".stageMode", fmt.Sprintf("invalid stageMode %q", sc.StageMode))
		}
		if !validStripWallpapers[sc.StripWallpaper] {
			add(prefix+".stripWallpaper", fmt.Sprintf("invalid stripWallpaper %q", sc.StripWallpaper))
		}
		if sc.Battery != nil && (*sc.Battery < 0 || *sc.Battery > 100) {
			add(prefix+".battery", fmt.Sprintf("must be between 0 and 100 (got %d)", *sc.Battery))
		}

		// Typing spans
		typingIDs := make(map[string]bool)
		for ti, ts := range sc.TypingSpans {
			tPrefix := fmt.Sprintf("%s.typingSpans[%d]", prefix, ti)
			if strings.TrimSpace(ts.ID) == "" {
				add(tPrefix+".id", "must not be empty")
			} else if typingIDs[ts.ID] {
				add(tPrefix+".id", fmt.Sprintf("duplicate typingSpan id %q", ts.ID))
			} else {
				typingIDs[ts.ID] = true
			}
			if ts.StartTime < 0 {
				add(tPrefix+".startTime", fmt.Sprintf("must be >= 0 (got %v)", ts.StartTime))
			}
			if ts.EndTime <= ts.StartTime {
				add(tPrefix+".endTime", fmt.Sprintf("endTime %v must be > startTime %v", ts.EndTime, ts.StartTime))
			}
		}

		// Messages
		msgIDs := make(map[string]bool)
		for mi, m := range sc.Messages {
			mPrefix := fmt.Sprintf("%s.messages[%d]", prefix, mi)
			if strings.TrimSpace(m.ID) == "" {
				add(mPrefix+".id", "must not be empty")
			} else if msgIDs[m.ID] {
				add(mPrefix+".id", fmt.Sprintf("duplicate message id %q in scene %q", m.ID, sc.ID))
			} else {
				msgIDs[m.ID] = true
			}
			if m.Time < 0 {
				add(mPrefix+".time", fmt.Sprintf("must be >= 0 (got %v)", m.Time))
			}
			if m.EndTime != nil && *m.EndTime <= m.Time {
				add(mPrefix+".endTime", fmt.Sprintf("endTime %v must be > time %v", *m.EndTime, m.Time))
			}
			if !validStripMotions[m.Motion] {
				add(mPrefix+".motion", fmt.Sprintf("invalid strip motion %q", m.Motion))
			}
			if !validStripVFX[m.VFX] {
				add(mPrefix+".vfx", fmt.Sprintf("invalid strip vfx %q", m.VFX))
			}
			if !validMessageMoods[m.Mood] {
				add(mPrefix+".mood", fmt.Sprintf("invalid mood %q", m.Mood))
			}
			if !validMessageEnergies[m.Energy] {
				add(mPrefix+".energy", fmt.Sprintf("invalid energy %q", m.Energy))
			}
			if s.DurationSec > 0 && m.Time > s.DurationSec {
				add(mPrefix+".time", fmt.Sprintf("time %v exceeds episode durationSec %v", m.Time, s.DurationSec))
			}

			checkSender := func() {
				if strings.TrimSpace(m.SenderID) == "" {
					add(mPrefix+".senderId", "must not be empty")
				} else if _, ok := s.Participants[m.SenderID]; !ok {
					add(mPrefix+".senderId", fmt.Sprintf("references unknown participant %q", m.SenderID))
				}
			}

			switch m.Type {
			case "text":
				checkSender()
				if strings.TrimSpace(m.Text) == "" {
					add(mPrefix+".text", "must not be empty for text message")
				}
			case "time-divider":
				if strings.TrimSpace(m.Text) == "" {
					add(mPrefix+".text", "must not be empty for time-divider")
				}
			case "recall":
				if strings.TrimSpace(m.Text) == "" {
					add(mPrefix+".text", "must not be empty for recall message")
				}
			case "image":
				checkSender()
				if strings.TrimSpace(m.Src) == "" && strings.TrimSpace(m.EmojiSticker) == "" && strings.TrimSpace(m.Caption) == "" {
					add(mPrefix, "image message must provide at least one of src, emojiSticker, or caption")
				}
			case "red-packet":
				checkSender()
				if strings.TrimSpace(m.Title) == "" {
					add(mPrefix+".title", "must not be empty for red-packet")
				}
			case "transfer":
				checkSender()
				if strings.TrimSpace(m.Amount) == "" {
					add(mPrefix+".amount", "must not be empty for transfer")
				}
			case "voice":
				checkSender()
				if m.DurationSec == nil || *m.DurationSec <= 0 {
					add(mPrefix+".durationSec", "must be > 0 for voice message")
				}
			default:
				add(mPrefix+".type", fmt.Sprintf("unsupported message type %q", m.Type))
			}
		}
	}

	// Effects
	effectIDs := make(map[string]bool)
	for i, ef := range s.Effects {
		prefix := fmt.Sprintf("effects[%d]", i)
		if strings.TrimSpace(ef.ID) == "" {
			add(prefix+".id", "must not be empty")
		} else if effectIDs[ef.ID] {
			add(prefix+".id", fmt.Sprintf("duplicate effect id %q", ef.ID))
		} else {
			effectIDs[ef.ID] = true
		}
		if !validEffectTypes[ef.Type] {
			add(prefix+".type", fmt.Sprintf("invalid effect type %q", ef.Type))
		}
		if ef.StartTime < 0 {
			add(prefix+".startTime", fmt.Sprintf("must be >= 0 (got %v)", ef.StartTime))
		}
		if ef.DurationSec != nil && *ef.DurationSec <= 0 {
			add(prefix+".durationSec", fmt.Sprintf("must be > 0 (got %v)", *ef.DurationSec))
		}
		if ef.Intensity != nil && (*ef.Intensity < 0.2 || *ef.Intensity > 2.0) {
			add(prefix+".intensity", fmt.Sprintf("must be between 0.2 and 2.0 (got %v)", *ef.Intensity))
		}
	}

	// Lyrics
	lyricIDs := make(map[string]bool)
	for i, l := range s.Lyrics {
		prefix := fmt.Sprintf("lyrics[%d]", i)
		if strings.TrimSpace(l.ID) == "" {
			add(prefix+".id", "must not be empty")
		} else if lyricIDs[l.ID] {
			add(prefix+".id", fmt.Sprintf("duplicate lyric id %q", l.ID))
		} else {
			lyricIDs[l.ID] = true
		}
		if l.StartTime < 0 {
			add(prefix+".startTime", fmt.Sprintf("must be >= 0 (got %v)", l.StartTime))
		}
		if l.EndTime <= l.StartTime {
			add(prefix+".endTime", fmt.Sprintf("endTime %v must be > startTime %v", l.EndTime, l.StartTime))
		}
		if strings.TrimSpace(l.Text) == "" {
			add(prefix+".text", "must not be empty")
		}
		if !validLyricIntensities[l.Intensity] {
			add(prefix+".intensity", fmt.Sprintf("invalid intensity %q", l.Intensity))
		}
		if !validLyricStyles[l.Style] {
			add(prefix+".style", fmt.Sprintf("invalid style %q", l.Style))
		}
	}

	return ValidationResult{
		Valid:  len(issues) == 0,
		Issues: issues,
	}
}
