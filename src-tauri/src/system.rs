use serde::{Deserialize, Serialize};
use std::path::PathBuf;
use sysinfo::System;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SystemCapabilities {
    pub os: String,
    pub arch: String,
    pub is_apple_silicon: bool,
    pub metal_supported: bool,
    pub total_memory_gb: f64,
    pub available_memory_gb: f64,
    pub cpu_cores: usize,
    pub cpu_brand: String,
    pub recommended_tier: String,
    pub recommended_model_id: String,
    pub app_data_dir: String,
    pub models_dir: String,
    pub runtime_dir: String,
}

pub fn resolve_app_data_dir() -> PathBuf {
    let base = dirs::data_dir().unwrap_or_else(|| PathBuf::from("."));
    base.join("com.mpstudiodesigns.rewrite")
}

pub fn resolve_models_dir() -> PathBuf {
    resolve_app_data_dir().join("models")
}

pub fn resolve_runtime_dir() -> PathBuf {
    resolve_app_data_dir().join("runtime")
}

pub fn detect_system_capabilities() -> SystemCapabilities {
    let mut sys = System::new_all();
    sys.refresh_memory();
    sys.refresh_cpu_all();

    let total_bytes = sys.total_memory() as f64;
    let avail_bytes = sys.available_memory() as f64;
    let total_gb = (total_bytes / 1_073_741_824.0 * 10.0).round() / 10.0;
    let avail_gb = (avail_bytes / 1_073_741_824.0 * 10.0).round() / 10.0;

    let os = std::env::consts::OS.to_string();
    let arch = std::env::consts::ARCH.to_string();
    let is_apple_silicon = os == "macos" && arch == "aarch64";
    let metal_supported = os == "macos";

    let cpu_cores = sys.cpus().len().max(1);
    let cpu_brand = sys
        .cpus()
        .first()
        .map(|c| c.brand().trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or_else(|| format!("{} {}", os, arch));

    let (recommended_tier, recommended_model_id) = if total_gb >= 22.0 {
        ("studio".to_string(), "qwen3-14b".to_string())
    } else if total_gb >= 12.0 {
        ("balanced".to_string(), "qwen3-8b".to_string())
    } else {
        ("light".to_string(), "qwen3-4b".to_string())
    };

    SystemCapabilities {
        os,
        arch,
        is_apple_silicon,
        metal_supported,
        total_memory_gb: total_gb,
        available_memory_gb: avail_gb,
        cpu_cores,
        cpu_brand,
        recommended_tier,
        recommended_model_id,
        app_data_dir: resolve_app_data_dir().to_string_lossy().to_string(),
        models_dir: resolve_models_dir().to_string_lossy().to_string(),
        runtime_dir: resolve_runtime_dir().to_string_lossy().to_string(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn detects_valid_capabilities() {
        let caps = detect_system_capabilities();
        assert!(caps.total_memory_gb > 0.0);
        assert!(caps.cpu_cores >= 1);
        assert!(["light", "balanced", "studio"].contains(&caps.recommended_tier.as_str()));
        assert!(!caps.models_dir.is_empty());
    }
}
