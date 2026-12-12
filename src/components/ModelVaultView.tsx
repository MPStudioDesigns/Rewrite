import React, { useState } from "react";
import {
  AlertTriangle,
  CheckCircle2,
  Cpu,
  Download,
  ExternalLink,
  FolderInput,
  HardDrive,
  Loader2,
  Play,
  Search,
  ShieldCheck,
  Square,
  Trash2,
  X,
} from "lucide-react";
import type {
  DownloadProgressEvent,
  HfRepoInspection,
  ModelCatalogEntry,
  RuntimeInstallProgress,
  RuntimeStatus,
  SystemCapabilities,
} from "../types";

interface ModelVaultViewProps {
  capabilities: SystemCapabilities | null;
  models: ModelCatalogEntry[];
  runtimeStatus: RuntimeStatus;
  activeDownloads: Record<string, DownloadProgressEvent>;
  runtimeInstall: RuntimeInstallProgress | null;
  startingModelId: string | null;
  onInstallRuntime: () => void;
  onDownloadModel: (modelId: string) => void;
  onCancelDownload: (modelId: string) => void;
  onLoadModel: (modelId: string) => void;
  onStopServer: () => void;
  onDeleteModel: (modelId: string) => void;
  onVerifyModel: (modelId: string) => void;
  onImportLocalGguf: () => void;
  onInspectHfRepo: (repoId: string) => Promise<HfRepoInspection>;
  onDownloadCustomHf: (repo: HfRepoInspection, filename: string) => void;
  onOpenExternal: (url: string) => void;
}

function formatBytes(bytes: number): string {
  if (!bytes) return "0 B";
  const gb = bytes / 1_073_741_824;
  if (gb >= 1) return `${gb.toFixed(2)} GB`;
  return `${(bytes / 1_048_576).toFixed(1)} MB`;
}

function formatEta(seconds: number): string {
  if (!seconds || !Number.isFinite(seconds)) return "—";
  if (seconds < 60) return `${seconds}s`;
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  return `${m}m ${s}s`;
}

export const ModelVaultView: React.FC<ModelVaultViewProps> = ({
  capabilities,
  models,
  runtimeStatus,
  activeDownloads,
  runtimeInstall,
  startingModelId,
  onInstallRuntime,
  onDownloadModel,
  onCancelDownload,
  onLoadModel,
  onStopServer,
  onDeleteModel,
  onVerifyModel,
  onImportLocalGguf,
  onInspectHfRepo,
  onDownloadCustomHf,
  onOpenExternal,
}) => {
  const [tierFilter, setTierFilter] = useState<"all" | "light" | "balanced" | "studio">("all");
  const [hfQuery, setHfQuery] = useState("");
  const [hfLoading, setHfLoading] = useState(false);
  const [hfResult, setHfResult] = useState<HfRepoInspection | null>(null);
  const [hfError, setHfError] = useState<string | null>(null);

  const visibleModels =
    tierFilter === "all" ? models : models.filter((m) => m.tier === tierFilter);

  const handleInspect = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!hfQuery.trim()) return;
    setHfLoading(true);
    setHfError(null);
    setHfResult(null);
    try {
      const res = await onInspectHfRepo(hfQuery.trim());
      setHfResult(res);
    } catch (err) {
      setHfError(err instanceof Error ? err.message : String(err));
    } finally {
      setHfLoading(false);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Approved Local AI Vault</h1>
            <p className="page-subtitle">
              100% private on-device lyric rewriting powered by commercially approved{" "}
              <strong>Apache 2.0</strong> Hugging Face models and MIT-licensed{" "}
              <strong>llama.cpp</strong> on Apple Metal.
            </p>
          </div>
          <div style={{ display: "flex", gap: 8 }}>
            <button
              id="btn-import-local-gguf"
              type="button"
              className="btn btn-secondary"
              onClick={onImportLocalGguf}
            >
              <FolderInput size={14} />
              <span>Import Local .gguf</span>
            </button>
          </div>
        </div>

        {/* Step 1: Hardware & llama.cpp Metal Engine Strip */}
        <section className="runtime-banner" aria-label="Local Inference Engine">
          <div className="runtime-meta">
            <div className="runtime-title-row">
              <Cpu size={16} style={{ color: "var(--accent)" }} />
              <span>llama.cpp Local Inference Engine</span>
              <span className="license-pill approved">
                <ShieldCheck size={12} /> MIT License · GitHub Official
              </span>
              {runtimeStatus.serverRunning && (
                <span className="license-pill approved">
                  Running: {runtimeStatus.activeModelName}
                </span>
              )}
            </div>

            <div className="runtime-specs">
              <span>
                Hardware:{" "}
                <strong>
                  {capabilities
                    ? `${capabilities.cpuBrand} · ${capabilities.totalMemoryGb} GB RAM`
                    : "Detecting…"}
                </strong>
              </span>
              <span>
                Acceleration:{" "}
                <strong>
                  {capabilities?.metalSupported ? "Apple Metal GPU" : "CPU / Local"}
                </strong>
              </span>
              <span>
                Binary:{" "}
                <strong>
                  {runtimeStatus.binaryInstalled
                    ? `Installed (${runtimeStatus.binarySource})`
                    : "Not installed yet"}
                </strong>
              </span>
            </div>

            {runtimeStatus.lastError && !runtimeStatus.serverRunning && (
              <div
                style={{
                  marginTop: 6,
                  fontSize: 12,
                  color: "var(--danger)",
                  background: "var(--danger-soft)",
                  border: "1px solid rgba(214, 104, 94, 0.25)",
                  borderRadius: "var(--radius-sm)",
                  padding: "6px 10px",
                  maxWidth: 640,
                }}
              >
                <strong>Engine notice:</strong> {runtimeStatus.lastError}
              </div>
            )}

            {runtimeInstall && (
              <div style={{ marginTop: 8, maxWidth: 480 }}>
                <div
                  style={{
                    display: "flex",
                    justifyContent: "space-between",
                    fontSize: 11.5,
                    color: "var(--text-secondary)",
                    marginBottom: 4,
                  }}
                >
                  <span>{runtimeInstall.message}</span>
                  <span>{runtimeInstall.progressPct}%</span>
                </div>
                <div className="progress-track">
                  <div
                    className="progress-fill"
                    style={{ width: `${runtimeInstall.progressPct}%` }}
                  />
                </div>
              </div>
            )}
          </div>

          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            {runtimeStatus.serverRunning && (
              <button
                id="btn-stop-runtime"
                type="button"
                className="btn btn-danger"
                onClick={onStopServer}
              >
                <Square size={12} />
                <span>Unload Model</span>
              </button>
            )}
            <button
              id="btn-install-runtime"
              type="button"
              className={runtimeStatus.binaryInstalled ? "btn btn-secondary" : "btn btn-primary"}
              disabled={!!runtimeInstall && runtimeInstall.stage !== "completed" && runtimeInstall.stage !== "error"}
              onClick={onInstallRuntime}
            >
              <Download size={14} />
              <span>
                {runtimeStatus.binaryInstalled
                  ? "Update llama.cpp from GitHub"
                  : "Install Metal Runtime from GitHub"}
              </span>
            </button>
          </div>
        </section>

        {/* Tier Filter Bar */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div className="segmented" role="tablist" aria-label="Model Size Tiers">
            {(
              [
                ["all", "All Approved Models"],
                ["light", "8GB / Fast"],
                ["balanced", "16GB / Studio Sweet Spot"],
                ["studio", "24GB+ / Flagship"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={tierFilter === id}
                className={`segmented-btn ${tierFilter === id ? "active" : ""}`}
                onClick={() => setTierFilter(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <span style={{ fontSize: 12, color: "var(--text-muted)" }}>
            All curated weights verified via Hugging Face SHA-256 digests
          </span>
        </div>

        {/* Curated Apache-2.0 Models Grid */}
        <div className="models-grid">
          {visibleModels.map((model) => {
            const dl = activeDownloads[model.id];
            const isDownloading =
              dl && (dl.status === "downloading" || dl.status === "verifying");
            const isActive = runtimeStatus.activeModelId === model.id && runtimeStatus.serverRunning;
            const isStarting = startingModelId === model.id;
            const pct =
              dl && dl.totalBytes > 0
                ? Math.min(100, Math.round((dl.downloadedBytes / dl.totalBytes) * 100))
                : 0;

            return (
              <article
                key={model.id}
                className={`model-card ${isActive ? "active-model" : ""}`}
              >
                <div className="model-card-head">
                  <div>
                    <div className="model-name">{model.name}</div>
                    <div className="model-repo">{model.repoId}</div>
                  </div>
                  <span
                    className={`license-pill ${model.licenseApproved ? "approved" : "caution"}`}
                    title={model.licenseNote}
                  >
                    <ShieldCheck size={12} />
                    <span>{model.license}</span>
                  </span>
                </div>

                <div className="model-badges">
                  <span className="meta-chip">{model.parameters}</span>
                  <span className="meta-chip">{model.quantization}</span>
                  <span className="meta-chip">{formatBytes(model.sizeBytes)}</span>
                  <span className="meta-chip">{model.minRamGb}GB+ RAM</span>
                  {model.recommended && (
                    <span className="meta-chip accent">Recommended for your Mac</span>
                  )}
                  {!model.fitsHardware && (
                    <span
                      className="meta-chip"
                      style={{ color: "var(--warn)", borderColor: "var(--warn-soft)" }}
                    >
                      Exceeds {capabilities?.totalMemoryGb}GB RAM
                    </span>
                  )}
                  {model.sha256Verified && (
                    <span
                      className="meta-chip"
                      style={{ color: "var(--ok)", borderColor: "var(--ok-soft)" }}
                    >
                      SHA-256 Verified
                    </span>
                  )}
                </div>

                <p className="model-desc">{model.description}</p>

                <div className="model-strengths">
                  {model.strengths.map((s, idx) => (
                    <span key={idx} className="strength-item">
                      · {s}
                    </span>
                  ))}
                </div>

                {isDownloading && dl && (
                  <div>
                    <div
                      style={{
                        display: "flex",
                        justifyContent: "space-between",
                        fontSize: 11.5,
                        color: "var(--text-secondary)",
                        marginBottom: 5,
                        fontFamily: "var(--font-mono)",
                      }}
                    >
                      <span>
                        {dl.status === "verifying"
                          ? "Verifying SHA-256…"
                          : `${formatBytes(dl.downloadedBytes)} / ${formatBytes(dl.totalBytes)} (${pct}%)`}
                      </span>
                      <span>
                        {dl.speedBps > 0
                          ? `${formatBytes(dl.speedBps)}/s · ETA ${formatEta(dl.etaSeconds)}`
                          : ""}
                      </span>
                    </div>
                    <div className="progress-track">
                      <div className="progress-fill" style={{ width: `${pct}%` }} />
                    </div>
                  </div>
                )}

                <div className="model-card-footer">
                  <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
                    {model.repoId !== "Local Disk Import" && (
                      <button
                        type="button"
                        className="btn btn-ghost btn-sm"
                        onClick={() =>
                          onOpenExternal(`https://huggingface.co/${model.repoId}`)
                        }
                      >
                        <ExternalLink size={12} />
                        <span>Hugging Face</span>
                      </button>
                    )}
                    {model.installed && (
                      <>
                        <button
                          type="button"
                          className="btn btn-ghost btn-sm"
                          title="Verify SHA-256 integrity"
                          onClick={() => onVerifyModel(model.id)}
                        >
                          <CheckCircle2 size={12} />
                          <span>Verify</span>
                        </button>
                        <button
                          type="button"
                          className="icon-btn"
                          title="Delete local model file"
                          onClick={() => onDeleteModel(model.id)}
                        >
                          <Trash2 size={13} />
                        </button>
                      </>
                    )}
                  </div>

                  <div style={{ display: "flex", gap: 6 }}>
                    {isDownloading ? (
                      <button
                        type="button"
                        className="btn btn-danger btn-sm"
                        onClick={() => onCancelDownload(model.id)}
                      >
                        <X size={12} />
                        <span>Cancel</span>
                      </button>
                    ) : model.installed ? (
                      isActive ? (
                        <button
                          type="button"
                          className="btn btn-secondary btn-sm"
                          onClick={onStopServer}
                        >
                          <Square size={11} />
                          <span>Active · Unload</span>
                        </button>
                      ) : (
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={isStarting}
                          onClick={() => onLoadModel(model.id)}
                        >
                          {isStarting ? (
                            <>
                              <Loader2 size={12} className="spin" />
                              <span>Loading…</span>
                            </>
                          ) : (
                            <>
                              <Play size={11} />
                              <span>Load Model</span>
                            </>
                          )}
                        </button>
                      )
                    ) : (
                      <button
                        id={`btn-download-${model.id}`}
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onDownloadModel(model.id)}
                      >
                        <Download size={12} />
                        <span>Download GGUF</span>
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>

        {/* Custom Hugging Face Repo Inspector with License Approval Gate */}
        <section className="hf-explorer-box" aria-label="Custom Hugging Face Repository Inspector">
          <div>
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 14, fontWeight: 600 }}>
              <HardDrive size={15} style={{ color: "var(--accent)" }} />
              <span>Inspect Any Hugging Face GGUF Repository</span>
            </div>
            <p style={{ margin: "4px 0 0", fontSize: 12.5, color: "var(--text-secondary)" }}>
              Enter any Hugging Face GGUF repo ID (for example <code>Qwen/Qwen3-8B-GGUF</code> or{" "}
              <code>unsloth/Mistral-Small-24B-Instruct-2501-GGUF</code>). Rewrite automatically
              checks its license before download so you only install commercially approved weights.
            </p>
          </div>

          <form className="hf-search-row" onSubmit={handleInspect}>
            <input
              id="input-hf-repo"
              type="text"
              className="text-input"
              placeholder="owner/model-name-GGUF (e.g. Qwen/Qwen3-8B-GGUF)"
              value={hfQuery}
              onChange={(e) => setHfQuery(e.target.value)}
            />
            <button
              id="btn-inspect-hf"
              type="submit"
              className="btn btn-secondary"
              disabled={hfLoading || !hfQuery.trim()}
            >
              {hfLoading ? <Loader2 size={14} className="spin" /> : <Search size={14} />}
              <span>Check License &amp; Files</span>
            </button>
          </form>

          {hfError && (
            <div style={{ fontSize: 12.5, color: "var(--danger)" }}>{hfError}</div>
          )}

          {hfResult && (
            <div
              style={{
                background: "var(--bg-surface-elevated)",
                border: "1px solid var(--border-subtle)",
                borderRadius: "var(--radius-md)",
                padding: 14,
                display: "flex",
                flexDirection: "column",
                gap: 10,
              }}
            >
              <div
                style={{
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "space-between",
                  flexWrap: "wrap",
                  gap: 8,
                }}
              >
                <div>
                  <strong style={{ fontSize: 13.5 }}>{hfResult.repoId}</strong>
                  <span style={{ marginLeft: 10, fontSize: 11.5, color: "var(--text-muted)" }}>
                    {hfResult.downloads.toLocaleString()} downloads · {hfResult.likes} likes
                  </span>
                </div>
                <span
                  className={`license-pill ${
                    hfResult.licenseApproved ? "approved" : "caution"
                  }`}
                >
                  {hfResult.licenseApproved ? (
                    <ShieldCheck size={12} />
                  ) : (
                    <AlertTriangle size={12} />
                  )}
                  <span>{hfResult.license}</span>
                </span>
              </div>

              <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
                {hfResult.licenseVerdict}
              </div>

              {hfResult.files.length === 0 ? (
                <div style={{ fontSize: 12, color: "var(--text-muted)" }}>
                  No single-file .gguf weights found in the main branch of this repository.
                </div>
              ) : (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  {hfResult.files.slice(0, 8).map((file) => (
                    <div
                      key={file.filename}
                      style={{
                        display: "flex",
                        alignItems: "center",
                        justifyContent: "space-between",
                        padding: "7px 10px",
                        borderRadius: "var(--radius-sm)",
                        background: "var(--bg-surface)",
                        border: "1px solid var(--border-hairline)",
                        gap: 10,
                      }}
                    >
                      <div style={{ minWidth: 0 }}>
                        <div
                          style={{
                            fontFamily: "var(--font-mono)",
                            fontSize: 12,
                            overflow: "hidden",
                            textOverflow: "ellipsis",
                          }}
                        >
                          {file.filename}
                        </div>
                        <div style={{ fontSize: 11, color: "var(--text-muted)" }}>
                          {file.quantization} · {formatBytes(file.sizeBytes)}
                        </div>
                      </div>
                      <button
                        type="button"
                        className="btn btn-secondary btn-sm"
                        onClick={() => onDownloadCustomHf(hfResult, file.filename)}
                      >
                        <Download size={12} />
                        <span>Download</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
};
