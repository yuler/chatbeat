-- Top-level EpisodeScript fields that have no dedicated column
-- (stageMode, showLyricsInStrip, stripWallpaper, stripWallpaperSrc, lyricPosition).
ALTER TABLE episodes ADD COLUMN extras_json TEXT NOT NULL DEFAULT '';
