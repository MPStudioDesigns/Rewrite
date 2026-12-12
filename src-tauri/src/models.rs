use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::collections::HashMap;
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::Instant;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

use crate::system::{detect_system_capabilities, resolve_models_dir};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelCatalogEntry {
    pub id: String,
    pub name: String,
    pub family: String,
    pub parameters: String,
    pub quantization: String,
    pub repo_id: String,
    pub filename: String,
    pub download_url: String,
    pub license: String,
    pub license_approved: bool,
    pub license_note: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub min_ram_gb: u32,
    pub tier: String, // "light" | "balanced" | "studio"
    pub recommended: bool,
    pub description: String,
    pub strengths: Vec<String>,
    pub source: String, // "huggingface-curated" | "huggingface-custom" | "local-import"
    pub installed: bool,
    pub local_path: Option<String>,
    pub sha256_verified: bool,
    pub fits_hardware: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgressEvent {
    pub model_id: String,
    pub downloaded_bytes: u64,
    pub total_bytes: u64,
    pub speed_bps: u64,
    pub eta_seconds: u64,
    pub status: String, // "downloading" | "verifying" | "completed" | "cancelled" | "error"
    pub message: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfGgufFile {
    pub filename: String,
    pub size_bytes: u64,
    pub sha256: String,
    pub download_url: String,
    pub quantization: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct HfRepoInspection {
    pub repo_id: String,
    pub license: String,
    pub license_approved: bool,
    pub license_verdict: String,
    pub downloads: u64,
    pub likes: u64,
    pub files: Vec<HfGgufFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize, Default)]
struct CustomModelManifest {
    entries: Vec<CustomModelRecord>,
    verified_ids: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
struct CustomModelRecord {
    id: String,
    name: String,
    repo_id: String,
    filename: String,
    download_url: String,
    license: String,
    license_approved: bool,
    size_bytes: u64,
    sha256: String,
    quantization: String,
    local_path: Option<String>,
    source: String,
}

pub struct ModelDownloadState {
    pub active_cancellations: Mutex<HashMap<String, Arc<AtomicBool>>>,
}

impl Default for ModelDownloadState {
    fn default() -> Self {
        Self {
            active_cancellations: Mutex::new(HashMap::new()),
        }
    }
}

pub fn is_permissive_commercial_license(license: &str) -> (bool, String) {
    let norm = license.trim().to_lowercase();
    match norm.as_str() {
        "apache-2.0" | "apache 2.0" => (
            true,
            "Apache 2.0 — Approved for unrestricted commercial & creative lyric rewriting."
                .to_string(),
        ),
        "mit" => (
            true,
            "MIT License — Approved for unrestricted commercial & creative use.".to_string(),
        ),
        "bsd-3-clause" | "bsd-2-clause" | "isc" | "cc0-1.0" | "unlicense" => (
            true,
            format!("{} — Permissive open license approved for commercial creative work.", license),
        ),
        "" | "unknown" => (
            false,
            "License metadata not declared on Hugging Face. Verify repository terms before commercial release."
                .to_string(),
        ),
        other => (
            false,
            format!(
                "Custom or restricted license ({}). Review terms before using for commercial songwriting.",
                other
            ),
        ),
    }
}

/// Curated catalog of verified Apache-2.0 Hugging Face GGUF models with exact LFS byte sizes
/// and SHA-256 digests verified directly from Hugging Face Hub.
pub fn curated_catalog() -> Vec<ModelCatalogEntry> {
    vec![
        ModelCatalogEntry {
            id: "qwen3-8b".into(),
            name: "Qwen3 8B Lyricist".into(),
            family: "Qwen3 (Alibaba Qwen Team)".into(),
            parameters: "8.2B".into(),
            quantization: "Q4_K_M".into(),
            repo_id: "Qwen/Qwen3-8B-GGUF".into(),
            filename: "Qwen3-8B-Q4_K_M.gguf".into(),
            download_url: "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf".into(),
            license: "Apache 2.0".into(),
            license_approved: true,
            license_note: "Official Qwen Apache-2.0 release — commercially cleared for creative writing & distribution.".into(),
            size_bytes: 5_027_783_488,
            sha256: "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785".into(),
            min_ram_gb: 12,
            tier: "balanced".into(),
            recommended: true,
            description: "The studio sweet spot for Apple Silicon Macs. Balances strong lyrical originality, tight syllable adherence, and zero cliché drift at fast Metal speeds.".into(),
            strengths: vec![
                "Best overall meter & rhyme preservation".into(),
                "Strong cliché elimination".into(),
                "Fast Metal inference on 16GB Macs".into(),
            ],
            source: "huggingface-curated".into(),
            installed: false,
            local_path: None,
            sha256_verified: false,
            fits_hardware: true,
        },
        ModelCatalogEntry {
            id: "mistral-nemo-12b".into(),
            name: "Mistral NeMo 12B".into(),
            family: "Mistral AI & NVIDIA".into(),
            parameters: "12.2B".into(),
            quantization: "Q4_K_M".into(),
            repo_id: "bartowski/Mistral-Nemo-Instruct-2407-GGUF".into(),
            filename: "Mistral-Nemo-Instruct-2407-Q4_K_M.gguf".into(),
            download_url: "https://huggingface.co/bartowski/Mistral-Nemo-Instruct-2407-GGUF/resolve/main/Mistral-Nemo-Instruct-2407-Q4_K_M.gguf".into(),
            license: "Apache 2.0".into(),
            license_approved: true,
            license_note: "Mistral AI + NVIDIA Apache-2.0 open weights — widely favored for natural, un-robotic prose and songwriting.".into(),
            size_bytes: 7_477_208_192,
            sha256: "7c1a10d202d8788dbe5628dc962254d10654c853cae6aaeca0618f05490d4a46".into(),
            min_ram_gb: 16,
            tier: "balanced".into(),
            recommended: false,
            description: "Renowned among indie songwriters and fiction authors for its warm, grounded, organic phrasing with far fewer synthetic 'AI-sounding' cadences.".into(),
            strengths: vec![
                "Most organic, human vocal voice".into(),
                "Rich concrete imagery & storytelling".into(),
                "128K context for album-wide consistency".into(),
            ],
            source: "huggingface-curated".into(),
            installed: false,
            local_path: None,
            sha256_verified: false,
            fits_hardware: true,
        },
        ModelCatalogEntry {
            id: "qwen3-4b".into(),
            name: "Qwen3 4B Fast".into(),
            family: "Qwen3 (Alibaba Qwen Team)".into(),
            parameters: "4.0B".into(),
            quantization: "Q4_K_M".into(),
            repo_id: "Qwen/Qwen3-4B-GGUF".into(),
            filename: "Qwen3-4B-Q4_K_M.gguf".into(),
            download_url: "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf".into(),
            license: "Apache 2.0".into(),
            license_approved: true,
            license_note: "Official Qwen Apache-2.0 release — commercially cleared for unrestricted creative use.".into(),
            size_bytes: 2_497_280_256,
            sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5".into(),
            min_ram_gb: 8,
            tier: "light".into(),
            recommended: false,
            description: "Built for 8GB MacBook Air and rapid-fire line-by-line rewriting. Downloads quickly and generates 3 alternative lyric lines almost instantaneously.".into(),
            strengths: vec![
                "Runs smoothly on 8GB Macs".into(),
                "Instant 3-option line rewrites".into(),
                "Compact 2.3 GB footprint".into(),
            ],
            source: "huggingface-curated".into(),
            installed: false,
            local_path: None,
            sha256_verified: false,
            fits_hardware: true,
        },
        ModelCatalogEntry {
            id: "qwen3-14b".into(),
            name: "Qwen3 14B Studio Master".into(),
            family: "Qwen3 (Alibaba Qwen Team)".into(),
            parameters: "14.8B".into(),
            quantization: "Q4_K_M".into(),
            repo_id: "Qwen/Qwen3-14B-GGUF".into(),
            filename: "Qwen3-14B-Q4_K_M.gguf".into(),
            download_url: "https://huggingface.co/Qwen/Qwen3-14B-GGUF/resolve/main/Qwen3-14B-Q4_K_M.gguf".into(),
            license: "Apache 2.0".into(),
            license_approved: true,
            license_note: "Official Qwen Apache-2.0 release — full commercial & creative ownership of rewritten outputs.".into(),
            size_bytes: 9_001_752_960,
            sha256: "500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0".into(),
            min_ram_gb: 24,
            tier: "studio".into(),
            recommended: false,
            description: "Flagship local songwriting powerhouse for M-Pro/Max/Ultra Macs (24GB+ RAM). Excels at subtle subtext, complex hip-hop multi-syllabic rhymes, and deep full-song rewrites.".into(),
            strengths: vec![
                "Master-level metaphor & narrative arc".into(),
                "Complex internal & slant rhymes".into(),
                "Strict genre voice matching".into(),
            ],
            source: "huggingface-curated".into(),
            installed: false,
            local_path: None,
            sha256_verified: false,
            fits_hardware: true,
        },
        ModelCatalogEntry {
            id: "qwen25-7b".into(),
            name: "Qwen2.5 7B Instruct".into(),
            family: "Qwen2.5 (Alibaba Qwen Team)".into(),
            parameters: "7.6B".into(),
            quantization: "Q4_K_M".into(),
            repo_id: "bartowski/Qwen2.5-7B-Instruct-GGUF".into(),
            filename: "Qwen2.5-7B-Instruct-Q4_K_M.gguf".into(),
            download_url: "https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf".into(),
            license: "Apache 2.0".into(),
            license_approved: true,
            license_note: "Apache 2.0 open license — battle-tested for strict format & syllable instruction following.".into(),
            size_bytes: 4_683_074_240,
            sha256: "65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423".into(),
            min_ram_gb: 12,
            tier: "balanced".into(),
            recommended: false,
            description: "Ultra-consistent instruction follower with zero thinking-tag overhead. Ideal when you need exact line-for-line structure locks and clean radio-edit passes.".into(),
            strengths: vec![
                "Strict structural lock compliance".into(),
                "Zero reasoning-tag latency".into(),
                "Great for radio-clean edits".into(),
            ],
            source: "huggingface-curated".into(),
            installed: false,
            local_path: None,
            sha256_verified: false,
            fits_hardware: true,
        },
        ModelCatalogEntry {
            id: "qwen3-1.7b".into(),
            name: "Qwen3 1.7B Ultra-Light".into(),
            family: "Qwen3 (Alibaba Qwen Team)".into(),
            parameters: "1.7B".into(),
            quantization: "Q8_0".into(),
            repo_id: "Qwen/Qwen3-1.7B-GGUF".into(),
            filename: "Qwen3-1.7B-Q8_0.gguf".into(),
            download_url: "https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf".into(),
            license: "Apache 2.0".into(),
            license_approved: true,
            license_note: "Official Qwen Apache-2.0 release — ultra-portable Q8 quantization for battery-powered sessions.".into(),
            size_bytes: 1_834_426_016,
            sha256: "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a".into(),
            min_ram_gb: 8,
            tier: "light".into(),
            recommended: false,
            description: "Compact high-precision Q8 model under 1.8 GB. Ideal for rapid offline sketching on planes or older Intel Macs.".into(),
            strengths: vec![
                "Fastest download (1.7 GB)".into(),
                "Minimal battery & RAM draw".into(),
                "High-precision 8-bit weights".into(),
            ],
            source: "huggingface-curated".into(),
            installed: false,
            local_path: None,
            sha256_verified: false,
            fits_hardware: true,
        },
    ]
}

fn manifest_path() -> PathBuf {
    resolve_models_dir().join("models_manifest.json")
}

fn load_manifest() -> CustomModelManifest {
    let path = manifest_path();
    std::fs::read_to_string(path)
        .ok()
        .and_then(|s| serde_json::from_str(&s).ok())
        .unwrap_or_default()
}

fn save_manifest(manifest: &CustomModelManifest) -> Result<(), String> {
    let dir = resolve_models_dir();
    std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
    let json = serde_json::to_string_pretty(manifest).map_err(|e| e.to_string())?;
    std::fs::write(manifest_path(), json).map_err(|e| e.to_string())
}

pub fn list_models_with_status() -> Vec<ModelCatalogEntry> {
    let caps = detect_system_capabilities();
    let models_dir = resolve_models_dir();
    let manifest = load_manifest();

    let mut all = curated_catalog();
    for entry in &mut all {
        let candidate = models_dir.join(&entry.filename);
        if candidate.exists() && candidate.metadata().map(|m| m.len() > 10_000_000).unwrap_or(false)
        {
            entry.installed = true;
            entry.local_path = Some(candidate.to_string_lossy().to_string());
            entry.sha256_verified = manifest.verified_ids.contains(&entry.id);
        }
        entry.fits_hardware = caps.total_memory_gb + 1.0 >= entry.min_ram_gb as f64;
        entry.recommended = entry.id == caps.recommended_model_id;
    }

    for custom in manifest.entries {
        let local_path = custom
            .local_path
            .clone()
            .unwrap_or_else(|| models_dir.join(&custom.filename).to_string_lossy().to_string());
        let exists = Path::new(&local_path).exists();
        let (_, license_note) = is_permissive_commercial_license(&custom.license);
        let est_ram = ((custom.size_bytes as f64 / 1_073_741_824.0) * 1.45).ceil().max(8.0) as u32;
        all.push(ModelCatalogEntry {
            id: custom.id.clone(),
            name: custom.name,
            family: custom.repo_id.clone(),
            parameters: "Custom GGUF".into(),
            quantization: custom.quantization,
            repo_id: custom.repo_id,
            filename: custom.filename,
            download_url: custom.download_url,
            license: custom.license,
            license_approved: custom.license_approved,
            license_note,
            size_bytes: custom.size_bytes,
            sha256: custom.sha256,
            min_ram_gb: est_ram,
            tier: if est_ram >= 20 {
                "studio".into()
            } else if est_ram >= 12 {
                "balanced".into()
            } else {
                "light".into()
            },
            recommended: false,
            description: "Added from Hugging Face Hub or imported directly from local storage.".into(),
            strengths: vec!["User-selected GGUF weights".into()],
            source: custom.source,
            installed: exists,
            local_path: if exists { Some(local_path) } else { None },
            sha256_verified: manifest.verified_ids.contains(&custom.id),
            fits_hardware: caps.total_memory_gb + 1.0 >= est_ram as f64,
        });
    }

    all
}

pub fn resolve_model_file(model_id: &str) -> Option<ModelCatalogEntry> {
    list_models_with_status()
        .into_iter()
        .find(|m| m.id == model_id && m.installed && m.local_path.is_some())
}

pub async fn inspect_huggingface_repo(repo_id: &str) -> Result<HfRepoInspection, String> {
    let clean_repo = repo_id
        .trim()
        .trim_start_matches("https://huggingface.co/")
        .trim_end_matches('/')
        .to_string();

    if !clean_repo.contains('/') || clean_repo.split('/').count() != 2 {
        return Err("Enter a valid Hugging Face repo ID like 'Qwen/Qwen3-8B-GGUF'.".into());
    }

    let client = reqwest::Client::builder()
        .user_agent("RewriteStudio/1.0 (macOS)")
        .build()
        .map_err(|e| e.to_string())?;

    let meta_url = format!("https://huggingface.co/api/models/{}", clean_repo);
    let meta_resp = client
        .get(&meta_url)
        .send()
        .await
        .map_err(|e| format!("Failed contacting Hugging Face: {e}"))?;

    if !meta_resp.status().is_success() {
        return Err(format!(
            "Hugging Face returned HTTP {} for '{}'. Check that the repository is public and spelled correctly.",
            meta_resp.status(),
            clean_repo
        ));
    }

    let meta: serde_json::Value = meta_resp
        .json()
        .await
        .map_err(|e| format!("Invalid Hugging Face metadata: {e}"))?;

    let license = meta
        .pointer("/cardData/license")
        .and_then(|v| v.as_str())
        .or_else(|| {
            meta.get("tags")
                .and_then(|t| t.as_array())
                .and_then(|arr| {
                    arr.iter()
                        .filter_map(|v| v.as_str())
                        .find_map(|s| s.strip_prefix("license:"))
                })
        })
        .unwrap_or("unknown")
        .to_string();

    let downloads = meta.get("downloads").and_then(|v| v.as_u64()).unwrap_or(0);
    let likes = meta.get("likes").and_then(|v| v.as_u64()).unwrap_or(0);
    let (license_approved, license_verdict) = is_permissive_commercial_license(&license);

    let tree_url = format!("https://huggingface.co/api/models/{}/tree/main", clean_repo);
    let tree_resp = client
        .get(&tree_url)
        .send()
        .await
        .map_err(|e| format!("Failed listing repository files: {e}"))?;

    let items: Vec<serde_json::Value> = tree_resp
        .json()
        .await
        .map_err(|e| format!("Invalid repository file list: {e}"))?;

    let mut files = Vec::new();
    for item in items {
        let path = item.get("path").and_then(|v| v.as_str()).unwrap_or("");
        if !path.to_lowercase().ends_with(".gguf") {
            continue;
        }
        // Skip split multi-part shards in single-file quick download
        if path.contains("-00001-of-") || path.contains("-00002-of-") {
            continue;
        }
        let size_bytes = item.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
        let sha256 = item
            .pointer("/lfs/oid")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        let quant = extract_quant_label(path);
        files.push(HfGgufFile {
            filename: path.to_string(),
            size_bytes,
            sha256,
            download_url: format!(
                "https://huggingface.co/{}/resolve/main/{}",
                clean_repo,
                urlencoding::encode(path)
            ),
            quantization: quant,
        });
    }

    files.sort_by_key(|f| f.size_bytes);

    Ok(HfRepoInspection {
        repo_id: clean_repo,
        license,
        license_approved,
        license_verdict,
        downloads,
        likes,
        files,
    })
}

fn extract_quant_label(filename: &str) -> String {
    let upper = filename.to_uppercase();
    for q in [
        "Q4_K_M", "Q4_K_S", "Q5_K_M", "Q5_K_S", "Q6_K", "Q8_0", "IQ4_XS", "IQ4_NL", "Q3_K_M",
        "Q3_K_L", "Q2_K", "F16", "BF16",
    ] {
        if upper.contains(q) {
            return q.to_string();
        }
    }
    "GGUF".to_string()
}

pub async fn download_model_stream(
    app: AppHandle,
    state: Arc<ModelDownloadState>,
    model_id: String,
    custom_spec: Option<(String, String, String, String, String, u64, String, bool)>,
) -> Result<ModelCatalogEntry, String> {
    let models_dir = resolve_models_dir();
    std::fs::create_dir_all(&models_dir).map_err(|e| format!("Cannot create models dir: {e}"))?;

    let (download_url, filename, expected_sha256, expected_size) =
        if let Some((repo_id, fname, url, license, quant, sz, sha, approved)) = custom_spec {
            let mut manifest = load_manifest();
            if !manifest.entries.iter().any(|e| e.id == model_id) {
                manifest.entries.push(CustomModelRecord {
                    id: model_id.clone(),
                    name: fname.trim_end_matches(".gguf").replace('-', " "),
                    repo_id,
                    filename: fname.clone(),
                    download_url: url.clone(),
                    license,
                    license_approved: approved,
                    size_bytes: sz,
                    sha256: sha.clone(),
                    quantization: quant,
                    local_path: None,
                    source: "huggingface-custom".into(),
                });
                save_manifest(&manifest)?;
            }
            (url, fname, sha, sz)
        } else {
            let catalog = list_models_with_status();
            let entry = catalog
                .into_iter()
                .find(|m| m.id == model_id)
                .ok_or_else(|| format!("Unknown model '{}'", model_id))?;
            (
                entry.download_url,
                entry.filename,
                entry.sha256,
                entry.size_bytes,
            )
        };

    let final_path = models_dir.join(&filename);
    let part_path = models_dir.join(format!("{}.part", filename));

    let cancel_flag = Arc::new(AtomicBool::new(false));
    {
        let mut map = state.active_cancellations.lock().map_err(|e| e.to_string())?;
        map.insert(model_id.clone(), cancel_flag.clone());
    }

    let existing_len = part_path.metadata().map(|m| m.len()).unwrap_or(0);
    let client = reqwest::Client::builder()
        .user_agent("RewriteStudio/1.0 (macOS)")
        .build()
        .map_err(|e| e.to_string())?;

    let mut req = client.get(&download_url);
    if existing_len > 0 && (expected_size == 0 || existing_len < expected_size) {
        req = req.header("Range", format!("bytes={}-", existing_len));
    }

    let resp = req
        .send()
        .await
        .map_err(|e| format!("Network error starting download: {e}"))?;

    if !resp.status().is_success() && resp.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        return Err(format!("Hugging Face download failed with HTTP {}", resp.status()));
    }

    let resumed = resp.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let start_offset = if resumed { existing_len } else { 0 };
    let total_bytes = resp
        .content_length()
        .map(|len| len + start_offset)
        .unwrap_or(expected_size);

    let mut file = if resumed {
        tokio::fs::OpenOptions::new()
            .append(true)
            .open(&part_path)
            .await
            .map_err(|e| format!("Failed reopening partial download: {e}"))?
    } else {
        tokio::fs::File::create(&part_path)
            .await
            .map_err(|e| format!("Failed creating model file: {e}"))?
    };

    let mut downloaded = start_offset;
    let start_time = Instant::now();
    let mut last_emit = Instant::now();
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        if cancel_flag.load(Ordering::Relaxed) {
            let _ = app.emit(
                "model-download-progress",
                DownloadProgressEvent {
                    model_id: model_id.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    speed_bps: 0,
                    eta_seconds: 0,
                    status: "cancelled".into(),
                    message: Some("Download paused/cancelled. Partial progress preserved.".into()),
                },
            );
            cleanup_cancel_token(&state, &model_id);
            return Err("Download cancelled by user.".into());
        }

        let chunk = chunk_res.map_err(|e| format!("Stream interrupted: {e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("Disk write error: {e}"))?;
        downloaded += chunk.len() as u64;

        if last_emit.elapsed().as_millis() >= 220 {
            let elapsed = start_time.elapsed().as_secs_f64().max(0.1);
            let session_bytes = downloaded.saturating_sub(start_offset) as f64;
            let speed = (session_bytes / elapsed) as u64;
            let remaining = total_bytes.saturating_sub(downloaded);
            let eta = if speed > 0 { remaining / speed } else { 0 };

            let _ = app.emit(
                "model-download-progress",
                DownloadProgressEvent {
                    model_id: model_id.clone(),
                    downloaded_bytes: downloaded,
                    total_bytes,
                    speed_bps: speed,
                    eta_seconds: eta,
                    status: "downloading".into(),
                    message: None,
                },
            );
            last_emit = Instant::now();
        }
    }

    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    cleanup_cancel_token(&state, &model_id);

    // Cryptographic SHA-256 verification against Hugging Face LFS digest
    let _ = app.emit(
        "model-download-progress",
        DownloadProgressEvent {
            model_id: model_id.clone(),
            downloaded_bytes: downloaded,
            total_bytes,
            speed_bps: 0,
            eta_seconds: 0,
            status: "verifying".into(),
            message: Some("Verifying SHA-256 integrity against Hugging Face Hub...".into()),
        },
    );

    let sha_verified = if !expected_sha256.trim().is_empty() {
        let computed = compute_file_sha256(&part_path)?;
        if computed.eq_ignore_ascii_case(expected_sha256.trim()) {
            true
        } else {
            let _ = std::fs::remove_file(&part_path);
            return Err(format!(
                "SHA-256 integrity mismatch! Expected {}, got {}. Corrupted partial file was removed.",
                expected_sha256, computed
            ));
        }
    } else {
        false
    };

    std::fs::rename(&part_path, &final_path)
        .map_err(|e| format!("Failed finalizing model file: {e}"))?;

    if sha_verified {
        let mut manifest = load_manifest();
        if !manifest.verified_ids.contains(&model_id) {
            manifest.verified_ids.push(model_id.clone());
            let _ = save_manifest(&manifest);
        }
    }

    let _ = app.emit(
        "model-download-progress",
        DownloadProgressEvent {
            model_id: model_id.clone(),
            downloaded_bytes: total_bytes.max(downloaded),
            total_bytes: total_bytes.max(downloaded),
            speed_bps: 0,
            eta_seconds: 0,
            status: "completed".into(),
            message: Some(if sha_verified {
                "Installed & SHA-256 verified.".into()
            } else {
                "Installed successfully.".into()
            }),
        },
    );

    list_models_with_status()
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| "Model installed but missing from catalog".into())
}

pub fn cancel_download(state: &ModelDownloadState, model_id: &str) {
    if let Ok(map) = state.active_cancellations.lock() {
        if let Some(flag) = map.get(model_id) {
            flag.store(true, Ordering::Relaxed);
        }
    }
}

fn cleanup_cancel_token(state: &ModelDownloadState, model_id: &str) {
    if let Ok(mut map) = state.active_cancellations.lock() {
        map.remove(model_id);
    }
}

pub fn compute_file_sha256(path: &Path) -> Result<String, String> {
    use std::io::Read;
    let mut file = std::fs::File::open(path).map_err(|e| format!("Failed opening file: {e}"))?;
    let mut hasher = Sha256::new();
    let mut buf = vec![0u8; 1024 * 1024];
    loop {
        let n = file.read(&mut buf).map_err(|e| e.to_string())?;
        if n == 0 {
            break;
        }
        hasher.update(&buf[..n]);
    }
    Ok(hex::encode(hasher.finalize()))
}

pub fn verify_installed_model(model_id: &str) -> Result<bool, String> {
    let entry = list_models_with_status()
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| "Model not found".to_string())?;
    let local_path = entry
        .local_path
        .ok_or_else(|| "Model is not installed locally".to_string())?;
    if entry.sha256.trim().is_empty() {
        return Ok(true);
    }
    let computed = compute_file_sha256(Path::new(&local_path))?;
    let ok = computed.eq_ignore_ascii_case(entry.sha256.trim());
    if ok {
        let mut manifest = load_manifest();
        if !manifest.verified_ids.contains(&entry.id) {
            manifest.verified_ids.push(entry.id);
            let _ = save_manifest(&manifest);
        }
    }
    Ok(ok)
}

pub fn import_local_gguf(source_path: &str) -> Result<ModelCatalogEntry, String> {
    let path = Path::new(source_path);
    if !path.exists() {
        return Err("Selected GGUF file does not exist.".into());
    }
    let ext = path
        .extension()
        .and_then(|s| s.to_str())
        .unwrap_or("")
        .to_lowercase();
    if ext != "gguf" {
        return Err("Only .gguf model files are supported by the local llama.cpp runtime.".into());
    }

    let filename = path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("custom.gguf")
        .to_string();
    let size_bytes = path.metadata().map(|m| m.len()).unwrap_or(0);
    let id = format!(
        "local-{}",
        filename
            .trim_end_matches(".gguf")
            .to_lowercase()
            .chars()
            .map(|c| if c.is_ascii_alphanumeric() { c } else { '-' })
            .collect::<String>()
    );

    let mut manifest = load_manifest();
    manifest.entries.retain(|e| e.id != id);
    manifest.entries.push(CustomModelRecord {
        id: id.clone(),
        name: filename.trim_end_matches(".gguf").replace(['-', '_'], " "),
        repo_id: "Local Disk Import".into(),
        filename: filename.clone(),
        download_url: String::new(),
        license: "User-Provided".into(),
        license_approved: true,
        size_bytes,
        sha256: String::new(),
        quantization: extract_quant_label(&filename),
        local_path: Some(source_path.to_string()),
        source: "local-import".into(),
    });
    save_manifest(&manifest)?;

    list_models_with_status()
        .into_iter()
        .find(|m| m.id == id)
        .ok_or_else(|| "Failed to register imported model".into())
}

pub fn delete_installed_model(model_id: &str) -> Result<(), String> {
    let entry = list_models_with_status()
        .into_iter()
        .find(|m| m.id == model_id)
        .ok_or_else(|| "Model not found".to_string())?;

    if entry.source != "local-import" {
        if let Some(lp) = entry.local_path {
            let p = Path::new(&lp);
            if p.exists() {
                std::fs::remove_file(p).map_err(|e| format!("Failed removing model file: {e}"))?;
            }
        }
        let part = resolve_models_dir().join(format!("{}.part", entry.filename));
        if part.exists() {
            let _ = std::fs::remove_file(part);
        }
    }

    let mut manifest = load_manifest();
    manifest.entries.retain(|e| e.id != model_id);
    manifest.verified_ids.retain(|id| id != model_id);
    save_manifest(&manifest)?;
    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn curated_models_are_all_apache_approved_with_sha256() {
        let catalog = curated_catalog();
        assert!(catalog.len() >= 5);
        for m in catalog {
            assert!(m.license_approved, "Model {} must be commercially approved", m.id);
            assert_eq!(m.sha256.len(), 64, "Model {} needs valid 64-char SHA-256", m.id);
            assert!(m.download_url.starts_with("https://huggingface.co/"));
        }
    }

    #[test]
    fn license_gate_distinguishes_permissive_vs_restricted() {
        assert!(is_permissive_commercial_license("apache-2.0").0);
        assert!(is_permissive_commercial_license("MIT").0);
        assert!(!is_permissive_commercial_license("cc-by-nc-4.0").0);
        assert!(!is_permissive_commercial_license("llama3.1").0);
    }
}
