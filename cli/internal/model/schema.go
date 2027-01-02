package model

// ThemeMode represents the WeChat UI theme ("light" or "dark").
type ThemeMode string

const (
	ThemeLight ThemeMode = "light"
	ThemeDark  ThemeMode = "dark"
)

// Character represents a global character in storage/characters/characters.json.
type Character struct {
	ID          string `json:"id"`
	Nickname    string `json:"nickname"`
	Avatar      string `json:"avatar,omitempty"`
	AvatarColor string `json:"avatarColor,omitempty"`
	AvatarText  string `json:"avatarText,omitempty"`
	Bio         string `json:"bio,omitempty"`
	IsSelf      bool   `json:"isSelf,omitempty"`
	CreatedAt   string `json:"createdAt"`
	UpdatedAt   string `json:"updatedAt"`
}

// CharacterWithUsage augments Character with project/episode usage references.
type CharacterWithUsage struct {
	Character
	UsedInProjects []string `json:"usedInProjects"`
	UsedInEpisodes []string `json:"usedInEpisodes"`
}

// Participant represents a chat participant in an EpisodeScript.
type Participant struct {
	ID           string `json:"id"`
	CharacterID  string `json:"characterId,omitempty"`
	Name         string `json:"name"`
	NameOverride string `json:"nameOverride,omitempty"`
	Avatar       string `json:"avatar,omitempty"`
	AvatarColor  string `json:"avatarColor,omitempty"`
	AvatarText   string `json:"avatarText,omitempty"`
	IsSelf       *bool  `json:"isSelf,omitempty"`
}

// MessageMeme configures an optional reaction meme/sticker companion in Strip Stage.
type MessageMeme struct {
	ID        string   `json:"id,omitempty"`
	Src       string   `json:"src,omitempty"`
	Caption   string   `json:"caption,omitempty"`
	Placement string   `json:"placement,omitempty"`
	Motion    string   `json:"motion,omitempty"`
	Scale     *float64 `json:"scale,omitempty"`
}

// MemeAsset represents one meme/sticker in storage/memes/.
type MemeAsset struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Src       string   `json:"src"`
	Mood      string   `json:"mood"`
	Tags      []string `json:"tags"`
	Builtin   bool     `json:"builtin,omitempty"`
	CreatedAt string   `json:"createdAt,omitempty"`
}

// ChatMessage is the tagged union for all supported chat message types.
type ChatMessage struct {
	ID      string       `json:"id"`
	Type    string       `json:"type"`
	Time    float64      `json:"time"`
	EndTime *float64     `json:"endTime,omitempty"`
	GroupID string       `json:"groupId,omitempty"`
	Mood    string       `json:"mood,omitempty"`
	Energy  string       `json:"energy,omitempty"`
	Motion  string       `json:"motion,omitempty"`
	VFX     string       `json:"vfx,omitempty"`
	Meme    *MessageMeme `json:"meme,omitempty"`

	// Shared by sender-attributed messages (text, image, red-packet, transfer, voice)
	SenderID string `json:"senderId,omitempty"`

	// text, time-divider, recall
	Text string `json:"text,omitempty"`

	// text
	Rejected       *bool  `json:"rejected,omitempty"`
	RejectedNotice string `json:"rejectedNotice,omitempty"`

	// recall
	TargetMessageID string `json:"targetMessageId,omitempty"`

	// image
	Src          string `json:"src,omitempty"`
	EmojiSticker string `json:"emojiSticker,omitempty"`
	Caption      string `json:"caption,omitempty"`
	Width        int    `json:"width,omitempty"`
	Height       int    `json:"height,omitempty"`

	// red-packet
	Title    string `json:"title,omitempty"`
	Subtitle string `json:"subtitle,omitempty"`
	Opened   *bool  `json:"opened,omitempty"`

	// red-packet & transfer
	Amount string `json:"amount,omitempty"`

	// transfer
	Note     string `json:"note,omitempty"`
	Accepted *bool  `json:"accepted,omitempty"`

	// voice
	DurationSec        *float64 `json:"durationSec,omitempty"`
	Transcript         string   `json:"transcript,omitempty"`
	TranscriptDelaySec *float64 `json:"transcriptDelaySec,omitempty"`
}

// TypingSpan marks a "typing..." indicator interval in a scene.
type TypingSpan struct {
	ID        string  `json:"id"`
	StartTime float64 `json:"startTime"`
	EndTime   float64 `json:"endTime"`
	Label     string  `json:"label,omitempty"`
}

// ChatScene represents one chat window scene in an episode.
type ChatScene struct {
	ID             string        `json:"id"`
	Title          string        `json:"title"`
	IsGroup        *bool         `json:"isGroup,omitempty"`
	MemberCount    *int          `json:"memberCount,omitempty"`
	UnreadCount    *int          `json:"unreadCount,omitempty"`
	StatusTime     string        `json:"statusTime,omitempty"`
	Battery        *int          `json:"battery,omitempty"`
	StartTime      float64       `json:"startTime"`
	Transition        string        `json:"transition,omitempty"`
	TransitionSeed    *int          `json:"transitionSeed,omitempty"`
	StageMode         string        `json:"stageMode,omitempty"`
	ShowIntroHeader   *bool         `json:"showIntroHeader,omitempty"`
	StripWallpaper    string        `json:"stripWallpaper,omitempty"`
	StripWallpaperSrc string        `json:"stripWallpaperSrc,omitempty"`
	TypingSpans       []TypingSpan  `json:"typingSpans,omitempty"`
	Messages       []ChatMessage `json:"messages"`
}

// CameraEffect represents a timed camera/screen effect.
type CameraEffect struct {
	ID          string   `json:"id"`
	Type        string   `json:"type"`
	StartTime   float64  `json:"startTime"`
	DurationSec *float64 `json:"durationSec,omitempty"`
	Intensity   *float64 `json:"intensity,omitempty"`
	FocusX      *float64 `json:"focusX,omitempty"`
	FocusY      *float64 `json:"focusY,omitempty"`
}

// LyricPosition stores the subtitle overlay anchor in percentage (0-100).
type LyricPosition struct {
	X float64 `json:"x"`
	Y float64 `json:"y"`
}

// LyricLine represents a synchronized lyric subtitle line.
type LyricLine struct {
	ID        string  `json:"id"`
	StartTime float64 `json:"startTime"`
	EndTime   float64 `json:"endTime"`
	Text      string  `json:"text"`
	Subtext   string  `json:"subtext,omitempty"`
	Intensity string  `json:"intensity,omitempty"`
	Style     string  `json:"style,omitempty"`
}

// MusicPromptConfig stores Google Flow Music prompt metadata.
type MusicPromptConfig struct {
	BPM    *int   `json:"bpm,omitempty"`
	Style  string `json:"style,omitempty"`
	Prompt string `json:"prompt"`
	Lyrics string `json:"lyrics,omitempty"`
}

// AudioVersion represents one uploaded audio track version for an episode.
type AudioVersion struct {
	ID          string   `json:"id"`
	Version     int      `json:"version"`
	Label       string   `json:"label"`
	Src         string   `json:"src"`
	Filename    string   `json:"filename,omitempty"`
	Style       string   `json:"style,omitempty"`
	BPM         *int     `json:"bpm,omitempty"`
	Note        string   `json:"note,omitempty"`
	DurationSec *float64 `json:"durationSec,omitempty"`
	CreatedAt   string   `json:"createdAt"`
}

// EpisodeScript is the canonical schema for script.json.
type EpisodeScript struct {
	Slug                 string                 `json:"slug"`
	Title                string                 `json:"title"`
	Theme                ThemeMode              `json:"theme"`
	StageMode            string                 `json:"stageMode,omitempty"`
	ShowLyricsInStrip    *bool                  `json:"showLyricsInStrip,omitempty"`
	StripWallpaper       string                 `json:"stripWallpaper,omitempty"`
	StripWallpaperSrc    string                 `json:"stripWallpaperSrc,omitempty"`
	FPS                  int                    `json:"fps"`
	Width                int                    `json:"width"`
	Height               int                    `json:"height"`
	DurationSec          float64                `json:"durationSec"`
	Audio                string                 `json:"audio,omitempty"`
	AudioVersions        []AudioVersion         `json:"audioVersions,omitempty"`
	ActiveAudioVersionID string                 `json:"activeAudioVersionId,omitempty"`
	SoundEffects         *bool                  `json:"soundEffects,omitempty"`
	MusicPrompt          *MusicPromptConfig     `json:"musicPrompt,omitempty"`
	Participants         map[string]Participant `json:"participants"`
	Scenes               []ChatScene            `json:"scenes"`
	Effects              []CameraEffect         `json:"effects,omitempty"`
	LyricPosition        *LyricPosition         `json:"lyricPosition,omitempty"`
	Lyrics               []LyricLine            `json:"lyrics"`
}

// ProjectMeta represents storage/projects/<slug>/project.json.
type ProjectMeta struct {
	Slug         string    `json:"slug"`
	Name         string    `json:"name"`
	Description  string    `json:"description,omitempty"`
	WechatTheme  ThemeMode `json:"wechatTheme,omitempty"`
	CharacterIDs []string  `json:"characterIds,omitempty"`
	CreatedAt    string    `json:"createdAt"`
	UpdatedAt    string    `json:"updatedAt"`
}

// EpisodeSummary is a lightweight summary of an episode.
type EpisodeSummary struct {
	ProjectSlug string    `json:"projectSlug,omitempty"`
	Slug        string    `json:"slug"`
	Title       string    `json:"title"`
	Theme       ThemeMode `json:"theme"`
	DurationSec float64   `json:"durationSec"`
	SceneCount  int       `json:"sceneCount"`
	HasVideo    bool      `json:"hasVideo,omitempty"`
	UpdatedAt   string    `json:"updatedAt,omitempty"`
}

// ProjectWithEpisodes represents a project along with its episodes and character count.
type ProjectWithEpisodes struct {
	ProjectMeta
	Episodes       []EpisodeSummary `json:"episodes"`
	CharacterCount int              `json:"characterCount"`
}
