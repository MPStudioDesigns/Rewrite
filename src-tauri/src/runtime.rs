use flate2::read::GzDecoder;
use futures_util::StreamExt;
use serde::{Deserialize, Serialize};
use std::io::Write;
use std::net::TcpListener;
use std::path::{Path, PathBuf};
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};
use tar::Archive;
use tauri::{AppHandle, Emitter};
use tokio::io::AsyncWriteExt;

use crate::models::resolve_model_file;
use crate::system::resolve_runtime_dir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeStatus {
    pub binary_installed: bool,
    pub binary_path: Option<String>,
    pub binary_source: String, // "managed" | "system-path" | "not-installed"
    pub server_running: bool,
    pub port: Option<u16>,
    pub active_model_id: Option<String>,
    pub active_model_name: Option<String>,
    pub metal_accelerated: bool,
    pub last_error: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RuntimeInstallProgress {
    pub stage: String, // "resolving" | "downloading" | "extracting" | "completed" | "error"
    pub progress_pct: u8,
    pub release_tag: Option<String>,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRewriteRequest {
    pub request_id: String,
    pub system_prompt: String,
    pub user_prompt: String,
    pub temperature: f32,
    pub max_tokens: u32,
    pub use_external_server: bool,
    pub external_server_url: Option<String>,
    pub external_server_model: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiStreamChunkEvent {
    pub request_id: String,
    pub delta: String,
    pub done: bool,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AiRewriteResponse {
    pub request_id: String,
    pub content: String,
    pub tokens_generated: usize,
    pub elapsed_ms: u128,
    pub model_label: String,
}

#[derive(Default)]
pub struct RuntimeManager {
    child: Mutex<Option<Child>>,
    port: Mutex<Option<u16>>,
    active_model_id: Mutex<Option<String>>,
    active_model_name: Mutex<Option<String>>,
    last_error: Mutex<Option<String>>,
    cancel_generation: Arc<AtomicBool>,
}

impl RuntimeManager {
    pub fn find_binary(&self) -> (Option<PathBuf>, String) {
        let managed = resolve_runtime_dir().join("llama-server");
        if managed.exists() {
            return (Some(managed), "managed".into());
        }

        // Check Homebrew & standard macOS / Linux PATH locations
        for candidate in [
            "/opt/homebrew/bin/llama-server",
            "/usr/local/bin/llama-server",
            "/usr/bin/llama-server",
        ] {
            let p = PathBuf::from(candidate);
            if p.exists() {
                return (Some(p), "system-path".into());
            }
        }

        if let Ok(output) = Command::new("which").arg("llama-server").output() {
            if output.status.success() {
                let path_str = String::from_utf8_lossy(&output.stdout).trim().to_string();
                if !path_str.is_empty() {
                    return (Some(PathBuf::from(path_str)), "system-path".into());
                }
            }
        }

        (None, "not-installed".into())
    }

    pub fn status(&self) -> RuntimeStatus {
        let (bin, source) = self.find_binary();

        // Check if managed child has exited unexpectedly
        let mut running = false;
        if let Ok(mut guard) = self.child.lock() {
            if let Some(child) = guard.as_mut() {
                match child.try_wait() {
                    Ok(None) => running = true,
                    _ => {
                        *guard = None;
                        if let Ok(mut p) = self.port.lock() {
                            *p = None;
                        }
                    }
                }
            }
        }

        RuntimeStatus {
            binary_installed: bin.is_some(),
            binary_path: bin.map(|p| p.to_string_lossy().to_string()),
            binary_source: source,
            server_running: running,
            port: self.port.lock().ok().and_then(|g| *g),
            active_model_id: self.active_model_id.lock().ok().and_then(|g| g.clone()),
            active_model_name: self.active_model_name.lock().ok().and_then(|g| g.clone()),
            metal_accelerated: cfg!(target_os = "macos"),
            last_error: self.last_error.lock().ok().and_then(|g| g.clone()),
        }
    }

    pub fn stop(&self) {
        if let Ok(mut guard) = self.child.lock() {
            if let Some(mut child) = guard.take() {
                let _ = child.kill();
                let _ = child.wait();
            }
        }
        if let Ok(mut p) = self.port.lock() {
            *p = None;
        }
        if let Ok(mut id) = self.active_model_id.lock() {
            *id = None;
        }
        if let Ok(mut name) = self.active_model_name.lock() {
            *name = None;
        }
    }

    pub async fn start_with_model(
        &self,
        model_id: &str,
        gpu_layers: i32,
        ctx_size: u32,
    ) -> Result<RuntimeStatus, String> {
        let (binary_opt, _) = self.find_binary();
        let binary = binary_opt.ok_or_else(|| {
            "Local llama.cpp runtime is not installed yet. Click 'Install Metal Runtime' in the Model Vault."
                .to_string()
        })?;

        let model = resolve_model_file(model_id).ok_or_else(|| {
            format!(
                "Model '{}' is not downloaded yet. Download it from the Model Vault first.",
                model_id
            )
        })?;
        let model_path = model
            .local_path
            .ok_or_else(|| "Model file path missing".to_string())?;

        // Stop existing server cleanly before loading the new model
        self.stop();

        // Auto-heal missing versioned .dylib/.so symlinks in managed runtime dir (fixes v1.0.0 installs)
        if let Some(parent) = binary.parent() {
            let _ = ensure_dylib_symlinks(parent);
        }

        let port = pick_free_port()?;
        let threads = std::thread::available_parallelism()
            .map(|n| n.get().saturating_sub(2).max(2))
            .unwrap_or(4);

        let log_path = resolve_runtime_dir().join("llama-server.log");
        let _ = std::fs::create_dir_all(resolve_runtime_dir());
        let stderr_stdio = std::fs::File::create(&log_path)
            .map(Stdio::from)
            .unwrap_or_else(|_| Stdio::null());

        let mut cmd = Command::new(&binary);
        cmd.arg("--model")
            .arg(&model_path)
            .arg("--host")
            .arg("127.0.0.1")
            .arg("--port")
            .arg(port.to_string())
            .arg("--ctx-size")
            .arg(ctx_size.clamp(2048, 32768).to_string())
            .arg("--threads")
            .arg(threads.to_string())
            .arg("--jinja")
            .stdout(Stdio::null())
            .stderr(stderr_stdio);

        if cfg!(target_os = "macos") {
            cmd.arg("-ngl").arg(gpu_layers.to_string());
        } else if gpu_layers > 0 {
            cmd.arg("-ngl").arg("0");
        }

        // Ensure dynamic libraries extracted alongside llama-server resolve cleanly
        if let Some(parent) = binary.parent() {
            cmd.current_dir(parent);
            #[cfg(target_os = "macos")]
            {
                cmd.env("DYLD_LIBRARY_PATH", parent);
                cmd.env("DYLD_FALLBACK_LIBRARY_PATH", parent);
            }
            #[cfg(target_os = "linux")]
            cmd.env("LD_LIBRARY_PATH", parent);
        }

        let child = cmd
            .spawn()
            .map_err(|e| format!("Failed launching llama-server: {e}"))?;

        {
            *self.child.lock().map_err(|e| e.to_string())? = Some(child);
            *self.port.lock().map_err(|e| e.to_string())? = Some(port);
            *self.active_model_id.lock().map_err(|e| e.to_string())? = Some(model.id.clone());
            *self.active_model_name.lock().map_err(|e| e.to_string())? = Some(model.name.clone());
            *self.last_error.lock().map_err(|e| e.to_string())? = None;
        }

        // Wait up to 90 seconds for weights to load into Unified Memory / Metal GPU
        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(2))
            .build()
            .map_err(|e| e.to_string())?;
        let health_url = format!("http://127.0.0.1:{}/health", port);

        let deadline = Instant::now() + Duration::from_secs(90);
        while Instant::now() < deadline {
            // Check if process exited prematurely — IMPORTANT: drop child lock BEFORE calling self.stop()!
            let exited_status = {
                let mut guard = self.child.lock().map_err(|e| e.to_string())?;
                match guard.as_mut() {
                    Some(c) => match c.try_wait() {
                        Ok(Some(status)) => {
                            *guard = None;
                            Some(status)
                        }
                        _ => None,
                    },
                    None => None,
                }
            };

            if let Some(exit_status) = exited_status {
                self.stop();
                let detail = read_log_tail(&log_path);
                let msg = if detail.is_empty() {
                    format!(
                        "llama-server exited early ({}). Try clicking 'Update llama.cpp from GitHub' or choosing a smaller model.",
                        exit_status
                    )
                } else {
                    format!("llama-server exited ({}): {}", exit_status, detail)
                };
                if let Ok(mut err_guard) = self.last_error.lock() {
                    *err_guard = Some(msg.clone());
                }
                return Err(msg);
            }

            if let Ok(resp) = client.get(&health_url).send().await {
                if resp.status().is_success() {
                    return Ok(self.status());
                }
            }
            tokio::time::sleep(Duration::from_millis(350)).await;
        }

        self.stop();
        let detail = read_log_tail(&log_path);
        let err = if detail.is_empty() {
            "Timed out waiting for local AI model to finish loading (90s). Try a smaller model or lower context size.".to_string()
        } else {
            format!("Timed out loading model: {}", detail)
        };
        if let Ok(mut err_guard) = self.last_error.lock() {
            *err_guard = Some(err.clone());
        }
        Err(err)
    }

    pub fn cancel_active_generation(&self) {
        self.cancel_generation.store(true, Ordering::Relaxed);
    }

    pub async fn run_rewrite_stream(
        &self,
        app: AppHandle,
        req: AiRewriteRequest,
    ) -> Result<AiRewriteResponse, String> {
        self.cancel_generation.store(false, Ordering::Relaxed);

        let (base_url, model_label) = if req.use_external_server {
            let url = req
                .external_server_url
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "http://127.0.0.1:11434/v1".to_string());
            let model = req
                .external_server_model
                .clone()
                .filter(|s| !s.trim().is_empty())
                .unwrap_or_else(|| "default".to_string());
            (url.trim_end_matches('/').to_string(), model)
        } else {
            let status = self.status();
            if !status.server_running {
                return Err(
                    "Local AI engine is not running. Load an approved model in Model Vault first."
                        .into(),
                );
            }
            let port = status.port.ok_or("Missing local AI server port")?;
            let label = status
                .active_model_name
                .unwrap_or_else(|| "Local llama.cpp".into());
            (format!("http://127.0.0.1:{}/v1", port), label)
        };

        let endpoint = format!("{}/chat/completions", base_url);
        let payload = serde_json::json!({
            "model": model_label,
            "stream": true,
            "temperature": req.temperature.clamp(0.1, 1.3),
            "max_tokens": req.max_tokens.clamp(128, 4096),
            "chat_template_kwargs": { "enable_thinking": false },
            "messages": [
                { "role": "system", "content": req.system_prompt },
                { "role": "user", "content": req.user_prompt }
            ]
        });

        let client = reqwest::Client::builder()
            .timeout(Duration::from_secs(180))
            .build()
            .map_err(|e| e.to_string())?;

        let started = Instant::now();
        let resp = client
            .post(&endpoint)
            .json(&payload)
            .send()
            .await
            .map_err(|e| format!("Failed connecting to local AI server at {}: {}", endpoint, e))?;

        if !resp.status().is_success() {
            let status_code = resp.status();
            let body = resp.text().await.unwrap_or_default();
            return Err(format!("Local AI server returned HTTP {}: {}", status_code, body));
        }

        let mut stream = resp.bytes_stream();
        let mut buffer = String::new();
        let mut raw_output = String::new();
        let mut token_count = 0usize;

        while let Some(chunk_res) = stream.next().await {
            if self.cancel_generation.load(Ordering::Relaxed) {
                let _ = app.emit(
                    "ai-stream-chunk",
                    AiStreamChunkEvent {
                        request_id: req.request_id.clone(),
                        delta: String::new(),
                        done: true,
                    },
                );
                return Err("Generation cancelled.".into());
            }

            let chunk = chunk_res.map_err(|e| format!("Stream read error: {e}"))?;
            buffer.push_str(&String::from_utf8_lossy(&chunk));

            while let Some(nl_idx) = buffer.find('\n') {
                let line = buffer[..nl_idx].trim().to_string();
                buffer.drain(..=nl_idx);

                if !line.starts_with("data:") {
                    continue;
                }
                let data = line.trim_start_matches("data:").trim();
                if data == "[DONE]" {
                    continue;
                }
                if let Ok(parsed) = serde_json::from_str::<serde_json::Value>(data) {
                    if let Some(delta) = parsed
                        .pointer("/choices/0/delta/content")
                        .and_then(|v| v.as_str())
                    {
                        if !delta.is_empty() {
                            raw_output.push_str(delta);
                            token_count += 1;
                            let _ = app.emit(
                                "ai-stream-chunk",
                                AiStreamChunkEvent {
                                    request_id: req.request_id.clone(),
                                    delta: delta.to_string(),
                                    done: false,
                                },
                            );
                        }
                    }
                }
            }
        }

        let cleaned = strip_thinking_tags(&raw_output);
        let _ = app.emit(
            "ai-stream-chunk",
            AiStreamChunkEvent {
                request_id: req.request_id.clone(),
                delta: String::new(),
                done: true,
            },
        );

        Ok(AiRewriteResponse {
            request_id: req.request_id,
            content: cleaned,
            tokens_generated: token_count,
            elapsed_ms: started.elapsed().as_millis(),
            model_label,
        })
    }
}

/// Strip Qwen3/reasoning `<think>...</think>` wrapper blocks and stray markdown code fences.
pub fn strip_thinking_tags(text: &str) -> String {
    let mut s = text.to_string();
    while let (Some(start), Some(end)) = (s.find("<think>"), s.find("</think>")) {
        if end >= start {
            s.replace_range(start..end + "</think>".len(), "");
        } else {
            break;
        }
    }
    let trimmed = s.trim();
    let unfenced = trimmed
        .strip_prefix("```text")
        .or_else(|| trimmed.strip_prefix("```markdown"))
        .or_else(|| trimmed.strip_prefix("```"))
        .unwrap_or(trimmed);
    unfenced
        .strip_suffix("```")
        .unwrap_or(unfenced)
        .trim()
        .to_string()
}

fn pick_free_port() -> Result<u16, String> {
    let listener = TcpListener::bind("127.0.0.1:0")
        .map_err(|e| format!("Failed allocating local port: {e}"))?;
    Ok(listener.local_addr().map_err(|e| e.to_string())?.port())
}

fn target_asset_pattern() -> &'static str {
    if cfg!(all(target_os = "macos", target_arch = "aarch64")) {
        "bin-macos-arm64"
    } else if cfg!(all(target_os = "macos", target_arch = "x86_64")) {
        "bin-macos-x64"
    } else if cfg!(all(target_os = "linux", target_arch = "aarch64")) {
        "bin-ubuntu-arm64"
    } else {
        "bin-ubuntu-x64"
    }
}

/// Download and install the official MIT-licensed `ggml-org/llama.cpp` prebuilt binary
/// (Apple Silicon Metal arm64, macOS Intel x64, or Linux x64) directly from GitHub Releases.
pub async fn install_llama_runtime(app: AppHandle) -> Result<RuntimeStatus, String> {
    let runtime_dir = resolve_runtime_dir();
    std::fs::create_dir_all(&runtime_dir)
        .map_err(|e| format!("Cannot create runtime directory: {e}"))?;

    let _ = app.emit(
        "runtime-install-progress",
        RuntimeInstallProgress {
            stage: "resolving".into(),
            progress_pct: 5,
            release_tag: None,
            message: "Checking latest official ggml-org/llama.cpp release on GitHub...".into(),
        },
    );

    let client = reqwest::Client::builder()
        .user_agent("RewriteStudio/1.0 (macOS)")
        .build()
        .map_err(|e| e.to_string())?;

    let pattern = target_asset_pattern();
    let releases_url = "https://api.github.com/repos/ggml-org/llama.cpp/releases?per_page=15";
    let releases: Vec<serde_json::Value> = client
        .get(releases_url)
        .send()
        .await
        .map_err(|e| format!("GitHub API request failed: {e}"))?
        .json()
        .await
        .map_err(|e| format!("Failed parsing GitHub releases: {e}"))?;

    let mut chosen: Option<(String, String, String, u64)> = None;
    for rel in releases {
        let tag = rel
            .get("tag_name")
            .and_then(|v| v.as_str())
            .unwrap_or("")
            .to_string();
        if let Some(assets) = rel.get("assets").and_then(|a| a.as_array()) {
            for asset in assets {
                let name = asset.get("name").and_then(|v| v.as_str()).unwrap_or("");
                if name.starts_with("llama-")
                    && name.contains(pattern)
                    && (name.ends_with(".tar.gz") || name.ends_with(".zip"))
                {
                    let url = asset
                        .get("browser_download_url")
                        .and_then(|v| v.as_str())
                        .unwrap_or("")
                        .to_string();
                    let size = asset.get("size").and_then(|v| v.as_u64()).unwrap_or(0);
                    chosen = Some((tag, name.to_string(), url, size));
                    break;
                }
            }
        }
        if chosen.is_some() {
            break;
        }
    }

    let (tag, asset_name, download_url, total_size) = chosen.unwrap_or_else(|| {
        let fallback_tag = "b13144".to_string();
        let fallback_name = format!("llama-{}-{}.tar.gz", fallback_tag, pattern);
        let fallback_url = format!(
            "https://github.com/ggml-org/llama.cpp/releases/download/{}/{}",
            fallback_tag, fallback_name
        );
        (fallback_tag, fallback_name, fallback_url, 18_000_000)
    });

    let _ = app.emit(
        "runtime-install-progress",
        RuntimeInstallProgress {
            stage: "downloading".into(),
            progress_pct: 12,
            release_tag: Some(tag.clone()),
            message: format!("Downloading {} ({}) from GitHub...", asset_name, tag),
        },
    );

    let archive_path = runtime_dir.join(&asset_name);
    let resp = client
        .get(&download_url)
        .send()
        .await
        .map_err(|e| format!("Failed downloading llama.cpp runtime: {e}"))?;

    if !resp.status().is_success() {
        return Err(format!("GitHub returned HTTP {} for runtime archive", resp.status()));
    }

    let content_len = resp.content_length().unwrap_or(total_size).max(1);
    let mut file = tokio::fs::File::create(&archive_path)
        .await
        .map_err(|e| e.to_string())?;
    let mut downloaded = 0u64;
    let mut stream = resp.bytes_stream();

    while let Some(chunk_res) = stream.next().await {
        let chunk = chunk_res.map_err(|e| e.to_string())?;
        file.write_all(&chunk).await.map_err(|e| e.to_string())?;
        downloaded += chunk.len() as u64;
        let pct = 12 + ((downloaded as f64 / content_len as f64) * 68.0).min(68.0) as u8;
        let _ = app.emit(
            "runtime-install-progress",
            RuntimeInstallProgress {
                stage: "downloading".into(),
                progress_pct: pct,
                release_tag: Some(tag.clone()),
                message: format!(
                    "Downloading {} ({:.1} MB)...",
                    tag,
                    downloaded as f64 / 1_048_576.0
                ),
            },
        );
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);

    let _ = app.emit(
        "runtime-install-progress",
        RuntimeInstallProgress {
            stage: "extracting".into(),
            progress_pct: 85,
            release_tag: Some(tag.clone()),
            message: "Extracting Metal-accelerated llama-server runtime...".into(),
        },
    );

    extract_llama_server(&archive_path, &runtime_dir)?;
    let _ = std::fs::remove_file(&archive_path);

    let _ = app.emit(
        "runtime-install-progress",
        RuntimeInstallProgress {
            stage: "completed".into(),
            progress_pct: 100,
            release_tag: Some(tag.clone()),
            message: format!("llama.cpp {} installed and ready.", tag),
        },
    );

    let mgr = RuntimeManager::default();
    Ok(mgr.status())
}

fn read_log_tail(path: &Path) -> String {
    let raw = match std::fs::read_to_string(path) {
        Ok(s) => s,
        Err(_) => return String::new(),
    };
    let lines: Vec<&str> = raw
        .lines()
        .map(str::trim)
        .filter(|l| !l.is_empty())
        .collect();
    if lines.is_empty() {
        return String::new();
    }
    let start = lines.len().saturating_sub(4);
    lines[start..].join(" | ")
}

/// Ensures versioned macOS `.dylib` and Linux `.so` symlinks exist alongside extracted shared libs
/// (e.g. `libllama.1.1.1.dylib` -> `libllama.1.dylib` -> `libllama.dylib`), automatically healing
/// earlier v1.0.0 runtime installs where tar symlinks were not unpacked.
fn ensure_dylib_symlinks(dir: &Path) -> Result<(), String> {
    #[cfg(unix)]
    {
        use std::os::unix::fs::symlink;
        let entries = std::fs::read_dir(dir).map_err(|e| e.to_string())?;
        let mut dylibs: Vec<String> = Vec::new();
        for entry in entries.flatten() {
            let path = entry.path();
            let meta = match std::fs::symlink_metadata(&path) {
                Ok(m) => m,
                Err(_) => continue,
            };
            if meta.file_type().is_file() {
                if let Some(name) = path.file_name().and_then(|s| s.to_str()) {
                    if name.ends_with(".dylib") {
                        dylibs.push(name.to_string());
                    }
                }
            }
        }

        // Match `libfoo.1.2.0.dylib` -> create `libfoo.1.dylib` and `libfoo.dylib` if missing
        let re = regex::Regex::new(r"^([^.]+)\.(\d+)\.\d+(?:\.\d+)*\.dylib$").unwrap();
        for fname in dylibs {
            if let Some(caps) = re.captures(&fname) {
                let stem = &caps[1];
                let major = &caps[2];
                let major_link_name = format!("{}.{}.dylib", stem, major);
                let major_link_path = dir.join(&major_link_name);
                if std::fs::symlink_metadata(&major_link_path).is_err() {
                    let _ = symlink(&fname, &major_link_path);
                }

                let unversioned_path = dir.join(format!("{}.dylib", stem));
                if std::fs::symlink_metadata(&unversioned_path).is_err() {
                    let _ = symlink(&major_link_name, &unversioned_path);
                }
            }
        }
    }
    #[cfg(not(unix))]
    let _ = dir;

    Ok(())
}

fn extract_llama_server(archive_path: &Path, dest_dir: &Path) -> Result<(), String> {
    let fname = archive_path
        .file_name()
        .and_then(|s| s.to_str())
        .unwrap_or("");

    let is_needed_file = |base: &str| -> bool {
        base == "llama-server"
            || base.ends_with(".dylib")
            || base.ends_with(".so")
            || base.contains(".so.")
            || base.ends_with(".metal")
            || base.ends_with(".metallib")
    };

    if fname.ends_with(".tar.gz") {
        let tar_gz = std::fs::File::open(archive_path).map_err(|e| e.to_string())?;
        let dec = GzDecoder::new(tar_gz);
        let mut archive = Archive::new(dec);
        let mut pending_symlinks: Vec<(String, String)> = Vec::new();

        for entry_res in archive.entries().map_err(|e| e.to_string())? {
            let mut entry = entry_res.map_err(|e| e.to_string())?;
            let entry_type = entry.header().entry_type();
            let path = entry.path().map_err(|e| e.to_string())?.into_owned();
            let base = match path.file_name().and_then(|s| s.to_str()) {
                Some(b) if is_needed_file(b) => b.to_string(),
                _ => continue,
            };

            if entry_type.is_symlink() {
                if let Ok(Some(link_target)) = entry.link_name() {
                    if let Some(target_base) = link_target.file_name().and_then(|s| s.to_str()) {
                        pending_symlinks.push((base, target_base.to_string()));
                    }
                }
            } else if entry_type.is_file() {
                let out_path = dest_dir.join(&base);
                if std::fs::symlink_metadata(&out_path).is_ok() {
                    let _ = std::fs::remove_file(&out_path);
                }
                entry.unpack(&out_path).map_err(|e| e.to_string())?;
                make_executable_if_unix(&out_path, base == "llama-server" || base.ends_with(".dylib"));
            }
        }

        // Materialize extracted symlinks after real files exist
        #[cfg(unix)]
        {
            use std::os::unix::fs::symlink;
            for (link_name, target_name) in pending_symlinks {
                let link_path = dest_dir.join(&link_name);
                if std::fs::symlink_metadata(&link_path).is_ok() {
                    let _ = std::fs::remove_file(&link_path);
                }
                symlink(&target_name, &link_path)
                    .map_err(|e| format!("Failed creating library symlink {}: {}", link_name, e))?;
            }
        }
    } else if fname.ends_with(".zip") {
        let zip_file = std::fs::File::open(archive_path).map_err(|e| e.to_string())?;
        let mut archive = zip::ZipArchive::new(zip_file).map_err(|e| e.to_string())?;
        for i in 0..archive.len() {
            let mut file = archive.by_index(i).map_err(|e| e.to_string())?;
            let path = Path::new(file.name()).to_path_buf();
            if let Some(base) = path.file_name().and_then(|s| s.to_str()) {
                if is_needed_file(base) && !file.is_dir() {
                    let out_path = dest_dir.join(base);
                    if std::fs::symlink_metadata(&out_path).is_ok() {
                        let _ = std::fs::remove_file(&out_path);
                    }
                    let mut out = std::fs::File::create(&out_path).map_err(|e| e.to_string())?;
                    let mut buf = Vec::new();
                    std::io::Read::read_to_end(&mut file, &mut buf).map_err(|e| e.to_string())?;
                    out.write_all(&buf).map_err(|e| e.to_string())?;
                    make_executable_if_unix(&out_path, base == "llama-server" || base.ends_with(".dylib"));
                }
            }
        }
    } else {
        return Err("Unsupported archive format.".into());
    }

    ensure_dylib_symlinks(dest_dir)?;

    if !dest_dir.join("llama-server").exists() {
        return Err("Archive did not contain a llama-server executable.".into());
    }
    Ok(())
}

fn make_executable_if_unix(path: &Path, is_bin: bool) {
    #[cfg(unix)]
    {
        use std::os::unix::fs::PermissionsExt;
        if is_bin {
            let _ = std::fs::set_permissions(path, std::fs::Permissions::from_mode(0o755));
        }
    }
    #[cfg(not(unix))]
    let _ = (path, is_bin);
}

pub async fn probe_external_server(base_url: &str) -> Result<Vec<String>, String> {
    let url = format!("{}/models", base_url.trim_end_matches('/'));
    let client = reqwest::Client::builder()
        .timeout(Duration::from_secs(5))
        .build()
        .map_err(|e| e.to_string())?;

    let resp = client
        .get(&url)
        .send()
        .await
        .map_err(|e| format!("Could not reach {}: {}", url, e))?;

    if !resp.status().is_success() {
        return Err(format!("Server returned HTTP {}", resp.status()));
    }

    let body: serde_json::Value = resp.json().await.map_err(|e| e.to_string())?;
    let models = body
        .get("data")
        .and_then(|d| d.as_array())
        .map(|arr| {
            arr.iter()
                .filter_map(|m| m.get("id").and_then(|v| v.as_str()).map(|s| s.to_string()))
                .collect::<Vec<_>>()
        })
        .unwrap_or_default();

    Ok(models)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn strips_qwen3_thinking_blocks_and_fences() {
        let raw = "<think>Let me analyze the syllable count carefully...</think>\n```text\n[Verse 1]\nRain hits the tin roof at two AM\n```";
        assert_eq!(
            strip_thinking_tags(raw),
            "[Verse 1]\nRain hits the tin roof at two AM"
        );
    }

    #[test]
    fn heals_missing_versioned_dylib_symlinks() {
        let dir = std::env::temp_dir().join(format!("rewrite_dylib_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        std::fs::write(dir.join("libllama.1.1.1.dylib"), b"fake").unwrap();
        std::fs::write(dir.join("libggml-metal.1.2.0.dylib"), b"fake").unwrap();

        ensure_dylib_symlinks(&dir).unwrap();

        #[cfg(unix)]
        {
            assert!(dir.join("libllama.1.dylib").exists());
            assert!(dir.join("libllama.dylib").exists());
            assert!(dir.join("libggml-metal.1.dylib").exists());
            assert!(dir.join("libggml-metal.dylib").exists());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }

    #[test]
    fn extracts_regular_files_and_dylib_symlinks_from_tarball() {
        use flate2::write::GzEncoder;
        use flate2::Compression;

        let dir = std::env::temp_dir().join(format!("rewrite_tar_test_{}", uuid::Uuid::new_v4()));
        std::fs::create_dir_all(&dir).unwrap();
        let tar_path = dir.join("llama-test-bin-macos-arm64.tar.gz");

        {
            let file = std::fs::File::create(&tar_path).unwrap();
            let enc = GzEncoder::new(file, Compression::default());
            let mut builder = tar::Builder::new(enc);

            let mut bin_hdr = tar::Header::new_gnu();
            let bin_bytes = b"#!/bin/sh\necho ok\n";
            bin_hdr.set_size(bin_bytes.len() as u64);
            bin_hdr.set_mode(0o755);
            bin_hdr.set_cksum();
            builder
                .append_data(&mut bin_hdr, "llama-b13144/llama-server", &bin_bytes[..])
                .unwrap();

            let mut lib_hdr = tar::Header::new_gnu();
            let lib_bytes = b"fake-dylib";
            lib_hdr.set_size(lib_bytes.len() as u64);
            lib_hdr.set_mode(0o755);
            lib_hdr.set_cksum();
            builder
                .append_data(
                    &mut lib_hdr,
                    "llama-b13144/libllama.1.1.1.dylib",
                    &lib_bytes[..],
                )
                .unwrap();

            let mut sym_hdr = tar::Header::new_gnu();
            sym_hdr.set_entry_type(tar::EntryType::Symlink);
            sym_hdr.set_size(0);
            sym_hdr.set_mode(0o777);
            sym_hdr.set_cksum();
            builder
                .append_link(
                    &mut sym_hdr,
                    "llama-b13144/libllama.1.dylib",
                    "libllama.1.1.1.dylib",
                )
                .unwrap();

            builder.finish().unwrap();
        }

        let out_dir = dir.join("out");
        std::fs::create_dir_all(&out_dir).unwrap();
        extract_llama_server(&tar_path, &out_dir).unwrap();
        // Verify re-extracting over an existing install also succeeds cleanly
        extract_llama_server(&tar_path, &out_dir).unwrap();

        assert!(out_dir.join("llama-server").exists());
        assert!(out_dir.join("libllama.1.1.1.dylib").exists());
        #[cfg(unix)]
        {
            assert!(out_dir.join("libllama.1.dylib").exists());
            assert!(out_dir.join("libllama.dylib").exists());
        }

        let _ = std::fs::remove_dir_all(&dir);
    }
}

