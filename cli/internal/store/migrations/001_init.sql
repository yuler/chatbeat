CREATE TABLE IF NOT EXISTS projects (
    slug         TEXT PRIMARY KEY,
    name         TEXT NOT NULL,
    description  TEXT NOT NULL DEFAULT '',
    wechat_theme TEXT NOT NULL DEFAULT 'light',
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS characters (
    id           TEXT PRIMARY KEY,
    nickname     TEXT NOT NULL,
    avatar       TEXT NOT NULL DEFAULT '',
    avatar_color TEXT NOT NULL DEFAULT '',
    avatar_text  TEXT NOT NULL DEFAULT '',
    bio          TEXT NOT NULL DEFAULT '',
    is_self      INTEGER NOT NULL DEFAULT 0,
    created_at   TEXT NOT NULL,
    updated_at   TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS project_characters (
    project_slug TEXT NOT NULL REFERENCES projects(slug) ON DELETE CASCADE,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    position     INTEGER NOT NULL DEFAULT 0,
    PRIMARY KEY (project_slug, character_id)
);

CREATE INDEX IF NOT EXISTS idx_project_characters_character
    ON project_characters(character_id);

CREATE TABLE IF NOT EXISTS episodes (
    project_slug            TEXT NOT NULL REFERENCES projects(slug) ON DELETE CASCADE,
    slug                    TEXT NOT NULL,
    title                   TEXT NOT NULL,
    theme                   TEXT NOT NULL DEFAULT 'light',
    fps                     INTEGER NOT NULL DEFAULT 30,
    width                   INTEGER NOT NULL DEFAULT 1080,
    height                  INTEGER NOT NULL DEFAULT 1920,
    duration_sec            REAL NOT NULL DEFAULT 12,
    audio                   TEXT NOT NULL DEFAULT '',
    active_audio_version_id TEXT NOT NULL DEFAULT '',
    sound_effects           INTEGER,
    music_prompt_json       TEXT NOT NULL DEFAULT '',
    participants_json       TEXT NOT NULL DEFAULT '{}',
    scenes_json             TEXT NOT NULL DEFAULT '[]',
    effects_json            TEXT NOT NULL DEFAULT '[]',
    lyrics_json             TEXT NOT NULL DEFAULT '[]',
    scene_count             INTEGER NOT NULL DEFAULT 0,
    created_at              TEXT NOT NULL,
    updated_at              TEXT NOT NULL,
    PRIMARY KEY (project_slug, slug)
);

CREATE INDEX IF NOT EXISTS idx_episodes_slug
    ON episodes(slug);

CREATE TABLE IF NOT EXISTS episode_characters (
    project_slug TEXT NOT NULL,
    episode_slug TEXT NOT NULL,
    character_id TEXT NOT NULL REFERENCES characters(id) ON DELETE CASCADE,
    PRIMARY KEY (project_slug, episode_slug, character_id),
    FOREIGN KEY (project_slug, episode_slug) REFERENCES episodes(project_slug, slug) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_episode_characters_character
    ON episode_characters(character_id);

CREATE TABLE IF NOT EXISTS audio_versions (
    project_slug TEXT NOT NULL,
    episode_slug TEXT NOT NULL,
    id           TEXT NOT NULL,
    version      INTEGER NOT NULL,
    label        TEXT NOT NULL,
    src          TEXT NOT NULL,
    filename     TEXT NOT NULL DEFAULT '',
    style        TEXT NOT NULL DEFAULT '',
    bpm          INTEGER,
    note         TEXT NOT NULL DEFAULT '',
    duration_sec REAL,
    created_at   TEXT NOT NULL,
    PRIMARY KEY (project_slug, episode_slug, id),
    FOREIGN KEY (project_slug, episode_slug) REFERENCES episodes(project_slug, slug) ON DELETE CASCADE
);
