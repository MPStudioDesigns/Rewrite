use chrono::Utc;
use rusqlite::{params, Connection};
use serde::{Deserialize, Serialize};
use std::path::Path;
use std::sync::Mutex;
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SongRecord {
    pub id: String,
    pub title: String,
    pub artist: String,
    pub genre: String,
    pub status: String,
    pub original_lyrics: String,
    pub current_lyrics: String,
    pub locked_lines: Vec<usize>,
    pub notes: String,
    pub tags: Vec<String>,
    pub ai_risk_score: f64,
    pub created_at: String,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevisionRecord {
    pub id: String,
    pub song_id: String,
    pub label: String,
    pub lyrics: String,
    pub ai_risk_score: f64,
    pub model_used: String,
    pub created_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub theme: String,
    pub editor_font: String,
    pub default_intensity: String,
    pub default_genre: String,
    pub active_model_id: Option<String>,
    pub custom_banned_words: Vec<String>,
    pub custom_voice_notes: String,
    pub gpu_layers: i32,
    pub context_size: u32,
    pub temperature: f32,
    pub auto_scrub_watermarks: bool,
    pub radio_clean_default: bool,
    pub use_external_server: bool,
    pub external_server_url: String,
    pub external_server_model: String,
}

impl Default for AppSettings {
    fn default() -> Self {
        Self {
            theme: "dark".to_string(),
            editor_font: "serif".to_string(),
            default_intensity: "balanced".to_string(),
            default_genre: "Indie / Folk".to_string(),
            active_model_id: Some("qwen3-8b".to_string()),
            custom_banned_words: vec![
                "neon".to_string(),
                "tapestry".to_string(),
                "symphony".to_string(),
                "shadows dance".to_string(),
                "whispers in the wind".to_string(),
            ],
            custom_voice_notes: String::new(),
            gpu_layers: 99,
            context_size: 4096,
            temperature: 0.78,
            auto_scrub_watermarks: true,
            radio_clean_default: false,
            use_external_server: false,
            external_server_url: "http://127.0.0.1:11434/v1".to_string(),
            external_server_model: String::new(),
        }
    }
}

pub struct Database {
    conn: Mutex<Connection>,
}

impl Database {
    pub fn open(path: &Path) -> Result<Self, String> {
        if let Some(parent) = path.parent() {
            std::fs::create_dir_all(parent).map_err(|e| format!("Failed creating DB dir: {e}"))?;
        }
        let conn = Connection::open(path).map_err(|e| format!("Failed opening SQLite DB: {e}"))?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    #[cfg(test)]
    pub fn open_in_memory() -> Result<Self, String> {
        let conn = Connection::open_in_memory().map_err(|e| e.to_string())?;
        let db = Self {
            conn: Mutex::new(conn),
        };
        db.init_schema()?;
        Ok(db)
    }

    fn init_schema(&self) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute_batch(
            r#"
            PRAGMA journal_mode = WAL;
            PRAGMA foreign_keys = ON;

            CREATE TABLE IF NOT EXISTS songs (
                id TEXT PRIMARY KEY,
                title TEXT NOT NULL,
                artist TEXT NOT NULL DEFAULT '',
                genre TEXT NOT NULL DEFAULT 'Indie / Folk',
                status TEXT NOT NULL DEFAULT 'Draft',
                original_lyrics TEXT NOT NULL,
                current_lyrics TEXT NOT NULL,
                locked_lines_json TEXT NOT NULL DEFAULT '[]',
                notes TEXT NOT NULL DEFAULT '',
                tags_json TEXT NOT NULL DEFAULT '[]',
                ai_risk_score REAL NOT NULL DEFAULT 0.0,
                created_at TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );

            CREATE TABLE IF NOT EXISTS revisions (
                id TEXT PRIMARY KEY,
                song_id TEXT NOT NULL,
                label TEXT NOT NULL,
                lyrics TEXT NOT NULL,
                ai_risk_score REAL NOT NULL DEFAULT 0.0,
                model_used TEXT NOT NULL DEFAULT '',
                created_at TEXT NOT NULL,
                FOREIGN KEY (song_id) REFERENCES songs(id) ON DELETE CASCADE
            );

            CREATE INDEX IF NOT EXISTS idx_revisions_song_id ON revisions(song_id, created_at DESC);

            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value_json TEXT NOT NULL
            );
            "#,
        )
        .map_err(|e| format!("Failed initializing schema: {e}"))?;
        Ok(())
    }

    pub fn list_songs(&self) -> Result<Vec<SongRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, title, artist, genre, status, original_lyrics, current_lyrics,
                        locked_lines_json, notes, tags_json, ai_risk_score, created_at, updated_at
                 FROM songs ORDER BY updated_at DESC",
            )
            .map_err(|e| e.to_string())?;

        let rows = stmt
            .query_map([], |row| {
                let locked_raw: String = row.get(7)?;
                let tags_raw: String = row.get(9)?;
                Ok(SongRecord {
                    id: row.get(0)?,
                    title: row.get(1)?,
                    artist: row.get(2)?,
                    genre: row.get(3)?,
                    status: row.get(4)?,
                    original_lyrics: row.get(5)?,
                    current_lyrics: row.get(6)?,
                    locked_lines: serde_json::from_str(&locked_raw).unwrap_or_default(),
                    notes: row.get(8)?,
                    tags: serde_json::from_str(&tags_raw).unwrap_or_default(),
                    ai_risk_score: row.get(10)?,
                    created_at: row.get(11)?,
                    updated_at: row.get(12)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for item in rows {
            out.push(item.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn save_song(&self, mut song: SongRecord) -> Result<SongRecord, String> {
        let now = Utc::now().to_rfc3339();
        if song.id.trim().is_empty() {
            song.id = Uuid::new_v4().to_string();
        }
        if song.created_at.trim().is_empty() {
            song.created_at = now.clone();
        }
        song.updated_at = now;

        let locked_json = serde_json::to_string(&song.locked_lines).unwrap_or_else(|_| "[]".into());
        let tags_json = serde_json::to_string(&song.tags).unwrap_or_else(|_| "[]".into());

        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO songs (
                id, title, artist, genre, status, original_lyrics, current_lyrics,
                locked_lines_json, notes, tags_json, ai_risk_score, created_at, updated_at
             ) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10, ?11, ?12, ?13)
             ON CONFLICT(id) DO UPDATE SET
                title = excluded.title,
                artist = excluded.artist,
                genre = excluded.genre,
                status = excluded.status,
                original_lyrics = excluded.original_lyrics,
                current_lyrics = excluded.current_lyrics,
                locked_lines_json = excluded.locked_lines_json,
                notes = excluded.notes,
                tags_json = excluded.tags_json,
                ai_risk_score = excluded.ai_risk_score,
                updated_at = excluded.updated_at",
            params![
                song.id,
                song.title,
                song.artist,
                song.genre,
                song.status,
                song.original_lyrics,
                song.current_lyrics,
                locked_json,
                song.notes,
                tags_json,
                song.ai_risk_score,
                song.created_at,
                song.updated_at
            ],
        )
        .map_err(|e| format!("Failed saving song: {e}"))?;
        Ok(song)
    }

    pub fn delete_song(&self, song_id: &str) -> Result<(), String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute("DELETE FROM songs WHERE id = ?1", params![song_id])
            .map_err(|e| format!("Failed deleting song: {e}"))?;
        Ok(())
    }

    pub fn list_revisions(&self, song_id: &str) -> Result<Vec<RevisionRecord>, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare(
                "SELECT id, song_id, label, lyrics, ai_risk_score, model_used, created_at
                 FROM revisions WHERE song_id = ?1 ORDER BY created_at DESC LIMIT 50",
            )
            .map_err(|e| e.to_string())?;
        let rows = stmt
            .query_map(params![song_id], |row| {
                Ok(RevisionRecord {
                    id: row.get(0)?,
                    song_id: row.get(1)?,
                    label: row.get(2)?,
                    lyrics: row.get(3)?,
                    ai_risk_score: row.get(4)?,
                    model_used: row.get(5)?,
                    created_at: row.get(6)?,
                })
            })
            .map_err(|e| e.to_string())?;

        let mut out = Vec::new();
        for item in rows {
            out.push(item.map_err(|e| e.to_string())?);
        }
        Ok(out)
    }

    pub fn add_revision(
        &self,
        song_id: &str,
        label: &str,
        lyrics: &str,
        ai_risk_score: f64,
        model_used: &str,
    ) -> Result<RevisionRecord, String> {
        let rev = RevisionRecord {
            id: Uuid::new_v4().to_string(),
            song_id: song_id.to_string(),
            label: label.to_string(),
            lyrics: lyrics.to_string(),
            ai_risk_score,
            model_used: model_used.to_string(),
            created_at: Utc::now().to_rfc3339(),
        };
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO revisions (id, song_id, label, lyrics, ai_risk_score, model_used, created_at)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            params![
                rev.id,
                rev.song_id,
                rev.label,
                rev.lyrics,
                rev.ai_risk_score,
                rev.model_used,
                rev.created_at
            ],
        )
        .map_err(|e| format!("Failed saving revision: {e}"))?;
        Ok(rev)
    }

    pub fn load_settings(&self) -> Result<AppSettings, String> {
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        let mut stmt = conn
            .prepare("SELECT value_json FROM settings WHERE key = 'app_settings'")
            .map_err(|e| e.to_string())?;
        let mut rows = stmt.query([]).map_err(|e| e.to_string())?;
        if let Some(row) = rows.next().map_err(|e| e.to_string())? {
            let raw: String = row.get(0).map_err(|e| e.to_string())?;
            Ok(serde_json::from_str(&raw).unwrap_or_default())
        } else {
            Ok(AppSettings::default())
        }
    }

    pub fn save_settings(&self, settings: &AppSettings) -> Result<(), String> {
        let raw = serde_json::to_string(settings).map_err(|e| e.to_string())?;
        let conn = self.conn.lock().map_err(|e| e.to_string())?;
        conn.execute(
            "INSERT INTO settings (key, value_json) VALUES ('app_settings', ?1)
             ON CONFLICT(key) DO UPDATE SET value_json = excluded.value_json",
            params![raw],
        )
        .map_err(|e| format!("Failed saving settings: {e}"))?;
        Ok(())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn persists_songs_revisions_and_settings() {
        let db = Database::open_in_memory().unwrap();
        let saved = db
            .save_song(SongRecord {
                id: String::new(),
                title: "Midnight Vinyl".into(),
                artist: "Studio Test".into(),
                genre: "Indie / Folk".into(),
                status: "Draft".into(),
                original_lyrics: "[Verse 1]\nNeon lights in shadows dance".into(),
                current_lyrics: "[Verse 1]\nSodium lamps on wet concrete".into(),
                locked_lines: vec![0],
                notes: "Keep guitar groove".into(),
                tags: vec!["album-1".into()],
                ai_risk_score: 22.5,
                created_at: String::new(),
                updated_at: String::new(),
            })
            .unwrap();

        assert!(!saved.id.is_empty());
        let songs = db.list_songs().unwrap();
        assert_eq!(songs.len(), 1);
        assert_eq!(songs[0].title, "Midnight Vinyl");

        let rev = db
            .add_revision(&saved.id, "First scrub", &saved.current_lyrics, 22.5, "qwen3-8b")
            .unwrap();
        assert_eq!(rev.song_id, saved.id);
        assert_eq!(db.list_revisions(&saved.id).unwrap().len(), 1);

        let mut settings = db.load_settings().unwrap();
        settings.theme = "light".into();
        db.save_settings(&settings).unwrap();
        assert_eq!(db.load_settings().unwrap().theme, "light");

        db.delete_song(&saved.id).unwrap();
        assert!(db.list_songs().unwrap().is_empty());
        assert!(db.list_revisions(&saved.id).unwrap().is_empty());
    }
}
