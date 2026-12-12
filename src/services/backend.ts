import type {
  AiRewriteResponse,
  AppSettings,
  DownloadProgressEvent,
  HfRepoInspection,
  ModelCatalogEntry,
  RevisionRecord,
  RuntimeInstallProgress,
  RuntimeStatus,
  SanitizeReport,
  SongRecord,
  SystemCapabilities,
} from "../types";
import { sanitizeLyricsLocal } from "../engine/forensicScanner";
import { createSampleSongs } from "../engine/sampleSongs";

export function isTauriDesktop(): boolean {
  return (
    typeof window !== "undefined" &&
    ("__TAURI_INTERNALS__" in window || "__TAURI__" in window)
  );
}

async function tauriInvoke<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  const { invoke } = await import("@tauri-apps/api/core");
  return invoke<T>(cmd, args);
}

export async function listenEvent<T>(
  eventName: string,
  handler: (payload: T) => void
): Promise<() => void> {
  if (!isTauriDesktop()) {
    return () => {};
  }
  const { listen } = await import("@tauri-apps/api/event");
  const unlisten = await listen<T>(eventName, (ev) => handler(ev.payload));
  return unlisten;
}

const LS_SONGS = "rewrite_studio_songs_v1";
const LS_REVISIONS = "rewrite_studio_revisions_v1";
const LS_SETTINGS = "rewrite_studio_settings_v1";

export const DEFAULT_SETTINGS: AppSettings = {
  theme: "dark",
  editorFont: "serif",
  defaultIntensity: "balanced",
  defaultGenre: "Indie / Folk",
  activeModelId: "qwen3-8b",
  customBannedWords: [
    "neon",
    "tapestry",
    "symphony",
    "shadows dance",
    "whispers in the wind",
  ],
  customVoiceNotes: "",
  gpuLayers: 99,
  contextSize: 4096,
  temperature: 0.78,
  autoScrubWatermarks: true,
  radioCleanDefault: false,
  useExternalServer: false,
  externalServerUrl: "http://127.0.0.1:11434/v1",
  externalServerModel: "",
};

const BROWSER_CATALOG: ModelCatalogEntry[] = [
  {
    id: "qwen3-8b",
    name: "Qwen3 8B Lyricist",
    family: "Qwen3 (Alibaba Qwen Team)",
    parameters: "8.2B",
    quantization: "Q4_K_M",
    repoId: "Qwen/Qwen3-8B-GGUF",
    filename: "Qwen3-8B-Q4_K_M.gguf",
    downloadUrl: "https://huggingface.co/Qwen/Qwen3-8B-GGUF/resolve/main/Qwen3-8B-Q4_K_M.gguf",
    license: "Apache 2.0",
    licenseApproved: true,
    licenseNote: "Official Qwen Apache-2.0 release — commercially cleared for creative writing & distribution.",
    sizeBytes: 5027783488,
    sha256: "d98cdcbd03e17ce47681435b5150e34c1417f50b5c0019dd560e4882c5745785",
    minRamGb: 12,
    tier: "balanced",
    recommended: true,
    description:
      "The studio sweet spot for Apple Silicon Macs. Balances strong lyrical originality, tight syllable adherence, and zero cliché drift at fast Metal speeds.",
    strengths: [
      "Best overall meter & rhyme preservation",
      "Strong cliché elimination",
      "Fast Metal inference on 16GB Macs",
    ],
    source: "huggingface-curated",
    installed: false,
    localPath: null,
    sha256Verified: false,
    fitsHardware: true,
  },
  {
    id: "mistral-nemo-12b",
    name: "Mistral NeMo 12B",
    family: "Mistral AI & NVIDIA",
    parameters: "12.2B",
    quantization: "Q4_K_M",
    repoId: "bartowski/Mistral-Nemo-Instruct-2407-GGUF",
    filename: "Mistral-Nemo-Instruct-2407-Q4_K_M.gguf",
    downloadUrl:
      "https://huggingface.co/bartowski/Mistral-Nemo-Instruct-2407-GGUF/resolve/main/Mistral-Nemo-Instruct-2407-Q4_K_M.gguf",
    license: "Apache 2.0",
    licenseApproved: true,
    licenseNote:
      "Mistral AI + NVIDIA Apache-2.0 open weights — widely favored for natural, un-robotic prose and songwriting.",
    sizeBytes: 7477208192,
    sha256: "7c1a10d202d8788dbe5628dc962254d10654c853cae6aaeca0618f05490d4a46",
    minRamGb: 16,
    tier: "balanced",
    recommended: false,
    description:
      "Renowned among indie songwriters and fiction authors for its warm, grounded, organic phrasing with far fewer synthetic 'AI-sounding' cadences.",
    strengths: [
      "Most organic, human vocal voice",
      "Rich concrete imagery & storytelling",
      "128K context for album-wide consistency",
    ],
    source: "huggingface-curated",
    installed: false,
    localPath: null,
    sha256Verified: false,
    fitsHardware: true,
  },
  {
    id: "qwen3-4b",
    name: "Qwen3 4B Fast",
    family: "Qwen3 (Alibaba Qwen Team)",
    parameters: "4.0B",
    quantization: "Q4_K_M",
    repoId: "Qwen/Qwen3-4B-GGUF",
    filename: "Qwen3-4B-Q4_K_M.gguf",
    downloadUrl: "https://huggingface.co/Qwen/Qwen3-4B-GGUF/resolve/main/Qwen3-4B-Q4_K_M.gguf",
    license: "Apache 2.0",
    licenseApproved: true,
    licenseNote: "Official Qwen Apache-2.0 release — commercially cleared for unrestricted creative use.",
    sizeBytes: 2497280256,
    sha256: "7485fe6f11af29433bc51cab58009521f205840f5b4ae3a32fa7f92e8534fdf5",
    minRamGb: 8,
    tier: "light",
    recommended: false,
    description:
      "Built for 8GB MacBook Air and rapid-fire line-by-line rewriting. Downloads quickly and generates 3 alternative lyric lines almost instantaneously.",
    strengths: [
      "Runs smoothly on 8GB Macs",
      "Instant 3-option line rewrites",
      "Compact 2.3 GB footprint",
    ],
    source: "huggingface-curated",
    installed: false,
    localPath: null,
    sha256Verified: false,
    fitsHardware: true,
  },
  {
    id: "qwen3-14b",
    name: "Qwen3 14B Studio Master",
    family: "Qwen3 (Alibaba Qwen Team)",
    parameters: "14.8B",
    quantization: "Q4_K_M",
    repoId: "Qwen/Qwen3-14B-GGUF",
    filename: "Qwen3-14B-Q4_K_M.gguf",
    downloadUrl: "https://huggingface.co/Qwen/Qwen3-14B-GGUF/resolve/main/Qwen3-14B-Q4_K_M.gguf",
    license: "Apache 2.0",
    licenseApproved: true,
    licenseNote: "Official Qwen Apache-2.0 release — full commercial & creative ownership of rewritten outputs.",
    sizeBytes: 9001752960,
    sha256: "500a8806e85ee9c83f3ae08420295592451379b4f8cf2d0f41c15dffeb6b81f0",
    minRamGb: 24,
    tier: "studio",
    recommended: false,
    description:
      "Flagship local songwriting powerhouse for M-Pro/Max/Ultra Macs (24GB+ RAM). Excels at subtle subtext, complex hip-hop multi-syllabic rhymes, and deep full-song rewrites.",
    strengths: [
      "Master-level metaphor & narrative arc",
      "Complex internal & slant rhymes",
      "Strict genre voice matching",
    ],
    source: "huggingface-curated",
    installed: false,
    localPath: null,
    sha256Verified: false,
    fitsHardware: false,
  },
  {
    id: "qwen25-7b",
    name: "Qwen2.5 7B Instruct",
    family: "Qwen2.5 (Alibaba Qwen Team)",
    parameters: "7.6B",
    quantization: "Q4_K_M",
    repoId: "bartowski/Qwen2.5-7B-Instruct-GGUF",
    filename: "Qwen2.5-7B-Instruct-Q4_K_M.gguf",
    downloadUrl:
      "https://huggingface.co/bartowski/Qwen2.5-7B-Instruct-GGUF/resolve/main/Qwen2.5-7B-Instruct-Q4_K_M.gguf",
    license: "Apache 2.0",
    licenseApproved: true,
    licenseNote: "Apache 2.0 open license — battle-tested for strict format & syllable instruction following.",
    sizeBytes: 4683074240,
    sha256: "65b8fcd92af6b4fefa935c625d1ac27ea29dcb6ee14589c55a8f115ceaaa1423",
    minRamGb: 12,
    tier: "balanced",
    recommended: false,
    description:
      "Ultra-consistent instruction follower with zero thinking-tag overhead. Ideal when you need exact line-for-line structure locks and clean radio-edit passes.",
    strengths: [
      "Strict structural lock compliance",
      "Zero reasoning-tag latency",
      "Great for radio-clean edits",
    ],
    source: "huggingface-curated",
    installed: false,
    localPath: null,
    sha256Verified: false,
    fitsHardware: true,
  },
  {
    id: "qwen3-1.7b",
    name: "Qwen3 1.7B Ultra-Light",
    family: "Qwen3 (Alibaba Qwen Team)",
    parameters: "1.7B",
    quantization: "Q8_0",
    repoId: "Qwen/Qwen3-1.7B-GGUF",
    filename: "Qwen3-1.7B-Q8_0.gguf",
    downloadUrl: "https://huggingface.co/Qwen/Qwen3-1.7B-GGUF/resolve/main/Qwen3-1.7B-Q8_0.gguf",
    license: "Apache 2.0",
    licenseApproved: true,
    licenseNote: "Official Qwen Apache-2.0 release — ultra-portable Q8 quantization for battery-powered sessions.",
    sizeBytes: 1834426016,
    sha256: "061b54daade076b5d3362dac252678d17da8c68f07560be70818cace6590cb1a",
    minRamGb: 8,
    tier: "light",
    recommended: false,
    description:
      "Compact high-precision Q8 model under 1.8 GB. Ideal for rapid offline sketching on planes or older Intel Macs.",
    strengths: [
      "Fastest download (1.7 GB)",
      "Minimal battery & RAM draw",
      "High-precision 8-bit weights",
    ],
    source: "huggingface-curated",
    installed: false,
    localPath: null,
    sha256Verified: false,
    fitsHardware: true,
  },
];

export const backend = {
  async getSystemCapabilities(): Promise<SystemCapabilities> {
    if (isTauriDesktop()) {
      return tauriInvoke<SystemCapabilities>("get_system_capabilities");
    }
    return {
      os: "macos",
      arch: "aarch64",
      isAppleSilicon: true,
      metalSupported: true,
      totalMemoryGb: 16,
      availableMemoryGb: 11.4,
      cpuCores: 10,
      cpuBrand: "Apple Silicon (Web Preview Mode)",
      recommendedTier: "balanced",
      recommendedModelId: "qwen3-8b",
      appDataDir: "~/Library/Application Support/com.mpstudiodesigns.rewrite",
      modelsDir: "~/Library/Application Support/com.mpstudiodesigns.rewrite/models",
      runtimeDir: "~/Library/Application Support/com.mpstudiodesigns.rewrite/runtime",
    };
  },

  async listSongs(): Promise<SongRecord[]> {
    if (isTauriDesktop()) {
      const existing = await tauriInvoke<SongRecord[]>("list_songs");
      if (existing.length > 0) return existing;
      const samples = createSampleSongs();
      const saved: SongRecord[] = [];
      for (const s of samples) {
        saved.push(await tauriInvoke<SongRecord>("save_song", { song: s }));
      }
      return saved;
    }

    const raw = localStorage.getItem(LS_SONGS);
    if (raw) {
      try {
        const parsed = JSON.parse(raw) as SongRecord[];
        if (parsed.length > 0) return parsed;
      } catch {
        // fall through to sample seeds
      }
    }
    const samples = createSampleSongs();
    localStorage.setItem(LS_SONGS, JSON.stringify(samples));
    return samples;
  },

  async saveSong(song: SongRecord): Promise<SongRecord> {
    const stamped: SongRecord = {
      ...song,
      id: song.id || `song-${crypto.randomUUID()}`,
      createdAt: song.createdAt || new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    if (isTauriDesktop()) {
      return tauriInvoke<SongRecord>("save_song", { song: stamped });
    }
    const songs = await backend.listSongs();
    const idx = songs.findIndex((s) => s.id === stamped.id);
    if (idx >= 0) songs[idx] = stamped;
    else songs.unshift(stamped);
    localStorage.setItem(LS_SONGS, JSON.stringify(songs));
    return stamped;
  },

  async deleteSong(songId: string): Promise<void> {
    if (isTauriDesktop()) {
      return tauriInvoke<void>("delete_song", { songId });
    }
    const songs = (await backend.listSongs()).filter((s) => s.id !== songId);
    localStorage.setItem(LS_SONGS, JSON.stringify(songs));
  },

  async listRevisions(songId: string): Promise<RevisionRecord[]> {
    if (isTauriDesktop()) {
      return tauriInvoke<RevisionRecord[]>("list_revisions", { songId });
    }
    const raw = localStorage.getItem(LS_REVISIONS);
    const all: RevisionRecord[] = raw ? JSON.parse(raw) : [];
    return all.filter((r) => r.songId === songId);
  },

  async addRevision(
    songId: string,
    label: string,
    lyrics: string,
    aiRiskScore: number,
    modelUsed: string
  ): Promise<RevisionRecord> {
    if (isTauriDesktop()) {
      return tauriInvoke<RevisionRecord>("add_revision", {
        songId,
        label,
        lyrics,
        aiRiskScore,
        modelUsed,
      });
    }
    const rev: RevisionRecord = {
      id: `rev-${crypto.randomUUID()}`,
      songId,
      label,
      lyrics,
      aiRiskScore,
      modelUsed,
      createdAt: new Date().toISOString(),
    };
    const raw = localStorage.getItem(LS_REVISIONS);
    const all: RevisionRecord[] = raw ? JSON.parse(raw) : [];
    all.unshift(rev);
    localStorage.setItem(LS_REVISIONS, JSON.stringify(all.slice(0, 200)));
    return rev;
  },

  async loadSettings(): Promise<AppSettings> {
    if (isTauriDesktop()) {
      return tauriInvoke<AppSettings>("load_settings");
    }
    const raw = localStorage.getItem(LS_SETTINGS);
    if (!raw) return DEFAULT_SETTINGS;
    try {
      return { ...DEFAULT_SETTINGS, ...(JSON.parse(raw) as Partial<AppSettings>) };
    } catch {
      return DEFAULT_SETTINGS;
    }
  },

  async saveSettings(settings: AppSettings): Promise<void> {
    if (isTauriDesktop()) {
      return tauriInvoke<void>("save_settings", { settings });
    }
    localStorage.setItem(LS_SETTINGS, JSON.stringify(settings));
  },

  async sanitizeLyrics(
    text: string,
    stripStyleTags: boolean,
    normalizeSmartPunctuation: boolean
  ): Promise<SanitizeReport> {
    if (isTauriDesktop()) {
      return tauriInvoke<SanitizeReport>("sanitize_lyrics", {
        text,
        stripStyleTags,
        normalizeSmartPunctuation,
      });
    }
    return sanitizeLyricsLocal(text, stripStyleTags, normalizeSmartPunctuation);
  },

  async listModels(): Promise<ModelCatalogEntry[]> {
    if (isTauriDesktop()) {
      return tauriInvoke<ModelCatalogEntry[]>("list_models");
    }
    return BROWSER_CATALOG;
  },

  async inspectHfRepo(repoId: string): Promise<HfRepoInspection> {
    if (isTauriDesktop()) {
      return tauriInvoke<HfRepoInspection>("inspect_hf_repo", { repoId });
    }
    const clean = repoId.trim().replace(/^https:\/\/huggingface\.co\//, "").replace(/\/$/, "");
    const metaResp = await fetch(`https://huggingface.co/api/models/${clean}`);
    if (!metaResp.ok) {
      throw new Error(`Hugging Face returned HTTP ${metaResp.status} for '${clean}'.`);
    }
    const meta = await metaResp.json();
    const license: string =
      meta?.cardData?.license ||
      (Array.isArray(meta?.tags)
        ? meta.tags
            .find((t: string) => typeof t === "string" && t.startsWith("license:"))
            ?.replace("license:", "")
        : null) ||
      "unknown";
    const approved = ["apache-2.0", "mit", "bsd-3-clause", "bsd-2-clause", "isc", "cc0-1.0"].includes(
      license.toLowerCase()
    );
    const treeResp = await fetch(`https://huggingface.co/api/models/${clean}/tree/main`);
    const tree = treeResp.ok ? await treeResp.json() : [];
    const files = (Array.isArray(tree) ? tree : [])
      .filter((i: { path?: string }) => typeof i.path === "string" && i.path.endsWith(".gguf"))
      .map((i: { path: string; size?: number; lfs?: { oid?: string } }) => ({
        filename: i.path,
        sizeBytes: i.size || 0,
        sha256: i.lfs?.oid || "",
        downloadUrl: `https://huggingface.co/${clean}/resolve/main/${encodeURIComponent(i.path)}`,
        quantization: i.path.match(/(Q\d_K_[MSL]|Q\d_0|IQ\d_[A-Z]+)/i)?.[1]?.toUpperCase() || "GGUF",
      }));

    return {
      repoId: clean,
      license,
      licenseApproved: approved,
      licenseVerdict: approved
        ? `${license} — Approved permissive open license for commercial songwriting.`
        : `Custom or restricted license (${license}). Review terms before commercial release.`,
      downloads: meta.downloads || 0,
      likes: meta.likes || 0,
      files,
    };
  },

  async downloadModel(modelId: string): Promise<ModelCatalogEntry> {
    if (!isTauriDesktop()) {
      throw new Error("Model downloads run inside the native macOS Rewrite desktop app.");
    }
    return tauriInvoke<ModelCatalogEntry>("download_model", { modelId });
  },

  async downloadCustomHfModel(args: {
    modelId: string;
    repoId: string;
    filename: string;
    downloadUrl: string;
    license: string;
    quantization: string;
    sizeBytes: number;
    sha256: string;
    licenseApproved: boolean;
  }): Promise<ModelCatalogEntry> {
    if (!isTauriDesktop()) {
      throw new Error("Model downloads run inside the native macOS Rewrite desktop app.");
    }
    return tauriInvoke<ModelCatalogEntry>("download_custom_hf_model", { args });
  },

  async cancelModelDownload(modelId: string): Promise<void> {
    if (isTauriDesktop()) {
      return tauriInvoke<void>("cancel_model_download", { modelId });
    }
  },

  async verifyModelIntegrity(modelId: string): Promise<boolean> {
    if (isTauriDesktop()) {
      return tauriInvoke<boolean>("verify_model_integrity", { modelId });
    }
    return true;
  },

  async importLocalModel(path: string): Promise<ModelCatalogEntry> {
    if (!isTauriDesktop()) {
      throw new Error("Local GGUF import requires the macOS desktop app.");
    }
    return tauriInvoke<ModelCatalogEntry>("import_local_model", { path });
  },

  async deleteModel(modelId: string): Promise<void> {
    if (isTauriDesktop()) {
      return tauriInvoke<void>("delete_model", { modelId });
    }
  },

  async getRuntimeStatus(): Promise<RuntimeStatus> {
    if (isTauriDesktop()) {
      return tauriInvoke<RuntimeStatus>("get_runtime_status");
    }
    return {
      binaryInstalled: false,
      binaryPath: null,
      binarySource: "not-installed",
      serverRunning: false,
      port: null,
      activeModelId: null,
      activeModelName: null,
      metalAccelerated: true,
      lastError: null,
    };
  },

  async installRuntime(): Promise<RuntimeStatus> {
    if (!isTauriDesktop()) {
      throw new Error("Installing the Metal llama.cpp runtime requires the macOS desktop app.");
    }
    return tauriInvoke<RuntimeStatus>("install_runtime");
  },

  async startRuntime(modelId: string, gpuLayers: number, ctxSize: number): Promise<RuntimeStatus> {
    if (!isTauriDesktop()) {
      throw new Error("Starting llama-server requires the macOS desktop app.");
    }
    return tauriInvoke<RuntimeStatus>("start_runtime", { modelId, gpuLayers, ctxSize });
  },

  async stopRuntime(): Promise<RuntimeStatus> {
    if (isTauriDesktop()) {
      return tauriInvoke<RuntimeStatus>("stop_runtime");
    }
    return backend.getRuntimeStatus();
  },

  async runAiRewrite(request: {
    requestId: string;
    systemPrompt: string;
    userPrompt: string;
    temperature: number;
    maxTokens: number;
    useExternalServer: boolean;
    externalServerUrl?: string;
    externalServerModel?: string;
  }): Promise<AiRewriteResponse> {
    if (isTauriDesktop()) {
      return tauriInvoke<AiRewriteResponse>("run_ai_rewrite", { request });
    }
    throw new Error("NO_LOCAL_RUNTIME");
  },

  async cancelAiRewrite(): Promise<void> {
    if (isTauriDesktop()) {
      return tauriInvoke<void>("cancel_ai_rewrite");
    }
  },

  async testExternalServer(baseUrl: string): Promise<string[]> {
    if (isTauriDesktop()) {
      return tauriInvoke<string[]>("test_external_ai_server", { baseUrl });
    }
    const resp = await fetch(`${baseUrl.replace(/\/$/, "")}/models`);
    if (!resp.ok) throw new Error(`HTTP ${resp.status}`);
    const data = await resp.json();
    return Array.isArray(data?.data) ? data.data.map((m: { id: string }) => m.id) : [];
  },

  async openExternalUrl(url: string): Promise<void> {
    if (isTauriDesktop()) {
      const { openUrl } = await import("@tauri-apps/plugin-opener");
      await openUrl(url);
    } else {
      window.open(url, "_blank", "noopener,noreferrer");
    }
  },

  async copyToClipboard(text: string): Promise<void> {
    if (isTauriDesktop()) {
      const { writeText } = await import("@tauri-apps/plugin-clipboard-manager");
      await writeText(text);
    } else if (navigator.clipboard) {
      await navigator.clipboard.writeText(text);
    }
  },

  async pickLocalGgufFile(): Promise<string | null> {
    if (!isTauriDesktop()) return null;
    const { open } = await import("@tauri-apps/plugin-dialog");
    const selected = await open({
      multiple: false,
      title: "Import Local GGUF Model",
      filters: [{ name: "GGUF Model", extensions: ["gguf"] }],
    });
    return typeof selected === "string" ? selected : null;
  },

  async pickAndReadLyricFile(): Promise<{ filename: string; content: string } | null> {
    if (isTauriDesktop()) {
      const { open } = await import("@tauri-apps/plugin-dialog");
      const { readTextFile } = await import("@tauri-apps/plugin-fs");
      const selected = await open({
        multiple: false,
        title: "Import Lyric Sheet",
        filters: [{ name: "Lyrics", extensions: ["txt", "md", "lrc", "cho", "chordpro"] }],
      });
      if (typeof selected !== "string") return null;
      const content = await readTextFile(selected);
      const filename = selected.split(/[\\/]/).pop() || "Imported Song";
      return { filename, content };
    }
    return null;
  },

  async saveExportFile(defaultName: string, content: string, ext: string): Promise<boolean> {
    if (isTauriDesktop()) {
      const { save } = await import("@tauri-apps/plugin-dialog");
      const { writeTextFile } = await import("@tauri-apps/plugin-fs");
      const target = await save({
        defaultPath: defaultName,
        filters: [{ name: ext.toUpperCase(), extensions: [ext] }],
      });
      if (!target) return false;
      await writeTextFile(target, content);
      return true;
    }
    const blob = new Blob([content], { type: "text/plain;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = defaultName;
    a.click();
    URL.revokeObjectURL(url);
    return true;
  },
};

export type { DownloadProgressEvent, RuntimeInstallProgress };
