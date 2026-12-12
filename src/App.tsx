import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { CommandPalette, type PaletteCommand } from "./components/CommandPalette";
import { DiffView } from "./components/DiffView";
import { ExportModal } from "./components/ExportModal";
import { InspectorRail } from "./components/InspectorRail";
import { LyricWorkbench } from "./components/LyricWorkbench";
import { ModelVaultView } from "./components/ModelVaultView";
import { RevisionHistoryModal } from "./components/RevisionHistoryModal";
import { SettingsView } from "./components/SettingsView";
import { Sidebar } from "./components/Sidebar";
import { ToastStack } from "./components/ToastStack";
import { TopBar } from "./components/TopBar";
import { scanLyricsForensically } from "./engine/forensicScanner";
import {
  buildFullScrubPrompts,
  buildLineAlternativesPrompt,
  generateDeterministicLineAlternatives,
  parseLineAlternativesJson,
  runDeterministicQuickScrub,
} from "./engine/promptBuilder";
import {
  backend,
  DEFAULT_SETTINGS,
  isTauriDesktop,
  listenEvent,
} from "./services/backend";
import type {
  AppSettings,
  DownloadProgressEvent,
  HfRepoInspection,
  LineAlternative,
  ModelCatalogEntry,
  RevisionRecord,
  RuntimeInstallProgress,
  RuntimeStatus,
  ScrubConfig,
  SongRecord,
  SystemCapabilities,
  ToastMessage,
  ViewId,
} from "./types";

const INITIAL_RUNTIME: RuntimeStatus = {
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

export const App: React.FC = () => {
  const [activeView, setActiveView] = useState<ViewId>("workbench");
  const [songs, setSongs] = useState<SongRecord[]>([]);
  const [activeSongId, setActiveSongId] = useState<string>("");
  const [revisions, setRevisions] = useState<RevisionRecord[]>([]);
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [capabilities, setCapabilities] = useState<SystemCapabilities | null>(null);
  const [models, setModels] = useState<ModelCatalogEntry[]>([]);
  const [runtimeStatus, setRuntimeStatus] = useState<RuntimeStatus>(INITIAL_RUNTIME);
  const [activeDownloads, setActiveDownloads] = useState<Record<string, DownloadProgressEvent>>({});
  const [runtimeInstall, setRuntimeInstall] = useState<RuntimeInstallProgress | null>(null);
  const [startingModelId, setStartingModelId] = useState<string | null>(null);

  const [inspectorOpen, setInspectorOpen] = useState(true);
  const [highlightedLine, setHighlightedLine] = useState<number | null>(null);
  const [showExportModal, setShowExportModal] = useState(false);
  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [showPalette, setShowPalette] = useState(false);

  // Active scrubbing & candidate diff state
  const [isScrubbing, setIsScrubbing] = useState(false);
  const [streamingText, setStreamingText] = useState("");
  const [streamingLabel, setStreamingLabel] = useState("");
  const activeStreamIdRef = useRef<string | null>(null);
  const [pendingCandidate, setPendingCandidate] = useState<{
    songId: string;
    baseLyrics: string;
    rewrittenLyrics: string;
    modelLabel: string;
  } | null>(null);

  // Per-session scrub config (synced with settings defaults)
  const [scrubConfig, setScrubConfig] = useState<ScrubConfig>({
    intensity: "balanced",
    genre: "Indie / Folk",
    preserveStructure: true,
    matchSyllables: true,
    keepRhymeScheme: true,
    radioClean: false,
    stripStyleTags: true,
    normalizePunctuation: true,
    voiceNotes: "",
    bannedWords: DEFAULT_SETTINGS.customBannedWords,
    lockedLines: [],
  });

  const [toasts, setToasts] = useState<ToastMessage[]>([]);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const saveTimerRef = useRef<number | null>(null);

  const pushToast = useCallback(
    (tone: ToastMessage["tone"], title: string, detail?: string) => {
      const id = `toast-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
      setToasts((prev) => [...prev.slice(-3), { id, tone, title, detail }]);
      window.setTimeout(() => {
        setToasts((prev) => prev.filter((t) => t.id !== id));
      }, 4500);
    },
    []
  );

  // Initial hydration
  useEffect(() => {
    let mounted = true;
    (async () => {
      try {
        const [caps, loadedSongs, loadedSettings, loadedModels, rtStatus] = await Promise.all([
          backend.getSystemCapabilities(),
          backend.listSongs(),
          backend.loadSettings(),
          backend.listModels(),
          backend.getRuntimeStatus(),
        ]);
        if (!mounted) return;
        setCapabilities(caps);
        setSongs(loadedSongs);
        if (loadedSongs.length > 0) {
          setActiveSongId(loadedSongs[0].id);
        }
        setSettings(loadedSettings);
        setModels(loadedModels);
        setRuntimeStatus(rtStatus);
        setScrubConfig((prev) => ({
          ...prev,
          intensity: loadedSettings.defaultIntensity,
          genre: loadedSongs[0]?.genre || loadedSettings.defaultGenre,
          radioClean: loadedSettings.radioCleanDefault,
          voiceNotes: loadedSettings.customVoiceNotes,
          bannedWords: loadedSettings.customBannedWords,
          lockedLines: loadedSongs[0]?.lockedLines || [],
        }));
      } catch (err) {
        pushToast("error", "Studio initialization error", String(err));
      }
    })();
    return () => {
      mounted = false;
    };
  }, [pushToast]);

  // Apply theme attribute
  useEffect(() => {
    document.documentElement.dataset.theme = settings.theme;
  }, [settings.theme]);

  // Active song
  const activeSong = useMemo<SongRecord>(() => {
    return (
      songs.find((s) => s.id === activeSongId) ||
      songs[0] || {
        id: "draft-empty",
        title: "Untitled Song",
        artist: "",
        genre: settings.defaultGenre,
        status: "Draft",
        originalLyrics: "",
        currentLyrics: "",
        lockedLines: [],
        notes: "",
        tags: [],
        aiRiskScore: 0,
        createdAt: new Date().toISOString(),
        updatedAt: new Date().toISOString(),
      }
    );
  }, [songs, activeSongId, settings.defaultGenre]);

  // Sync song-specific fields into scrubConfig when switching songs
  useEffect(() => {
    setScrubConfig((prev) => ({
      ...prev,
      genre: activeSong.genre,
      lockedLines: activeSong.lockedLines,
      bannedWords: settings.customBannedWords,
      voiceNotes: settings.customVoiceNotes,
    }));
  }, [activeSong.id, activeSong.genre, activeSong.lockedLines, settings.customBannedWords, settings.customVoiceNotes]);

  // Load revisions whenever active song changes
  useEffect(() => {
    if (!activeSong.id || activeSong.id === "draft-empty") return;
    backend
      .listRevisions(activeSong.id)
      .then(setRevisions)
      .catch(() => {});
  }, [activeSong.id]);

  // Real-time forensic scan (runs in ~1ms)
  const currentScan = useMemo(
    () =>
      scanLyricsForensically(activeSong.currentLyrics, {
        customBannedWords: settings.customBannedWords,
        checkProfanity: true,
      }),
    [activeSong.currentLyrics, settings.customBannedWords]
  );

  const originalScan = useMemo(
    () =>
      scanLyricsForensically(activeSong.originalLyrics, {
        customBannedWords: settings.customBannedWords,
        checkProfanity: true,
      }),
    [activeSong.originalLyrics, settings.customBannedWords]
  );

  // Debounced song persistence
  const persistSongDebounced = useCallback((songToSave: SongRecord) => {
    if (saveTimerRef.current) {
      window.clearTimeout(saveTimerRef.current);
    }
    saveTimerRef.current = window.setTimeout(() => {
      backend.saveSong(songToSave).catch(() => {});
    }, 380);
  }, []);

  const updateActiveSong = useCallback(
    (patch: Partial<SongRecord>) => {
      setSongs((prev) =>
        prev.map((s) => {
          if (s.id !== activeSong.id) return s;
          const nextLyrics =
            patch.currentLyrics !== undefined ? patch.currentLyrics : s.currentLyrics;
          const nextRisk =
            patch.aiRiskScore !== undefined
              ? patch.aiRiskScore
              : patch.currentLyrics !== undefined
              ? scanLyricsForensically(nextLyrics, {
                  customBannedWords: settings.customBannedWords,
                  checkProfanity: true,
                }).aiRiskScore
              : s.aiRiskScore;
          const updated: SongRecord = {
            ...s,
            ...patch,
            aiRiskScore: nextRisk,
            updatedAt: new Date().toISOString(),
          };
          persistSongDebounced(updated);
          return updated;
        })
      );
    },
    [activeSong.id, settings.customBannedWords, persistSongDebounced]
  );

  const handleUpdateSettings = useCallback((patch: Partial<AppSettings>) => {
    setSettings((prev) => {
      const next = { ...prev, ...patch };
      backend.saveSettings(next).catch(() => {});
      return next;
    });
  }, []);

  const handleCreateSong = useCallback(async () => {
    const draft: SongRecord = {
      id: "",
      title: "Untitled Lyric Sheet",
      artist: "",
      genre: settings.defaultGenre,
      status: "Draft",
      originalLyrics: "[Verse 1]\n\n[Chorus]\n",
      currentLyrics: "[Verse 1]\n\n[Chorus]\n",
      lockedLines: [],
      notes: "",
      tags: [],
      aiRiskScore: 0,
      createdAt: "",
      updatedAt: "",
    };
    const saved = await backend.saveSong(draft);
    setSongs((prev) => [saved, ...prev]);
    setActiveSongId(saved.id);
    setActiveView("workbench");
    pushToast("info", "Created new song sheet");
  }, [settings.defaultGenre, pushToast]);

  const importLyricsContent = useCallback(
    async (filename: string, rawContent: string) => {
      const cleanTitle = filename.replace(/\.(txt|md|lrc|cho|chordpro)$/i, "").trim() || "Imported Song";
      const scan = scanLyricsForensically(rawContent, {
        customBannedWords: settings.customBannedWords,
        checkProfanity: true,
      });
      const created = await backend.saveSong({
        id: "",
        title: cleanTitle,
        artist: "Imported Draft",
        genre: settings.defaultGenre,
        status: "Draft",
        originalLyrics: rawContent,
        currentLyrics: rawContent,
        lockedLines: [],
        notes: `Imported from ${filename}`,
        tags: ["imported"],
        aiRiskScore: scan.aiRiskScore,
        createdAt: "",
        updatedAt: "",
      });
      setSongs((prev) => [created, ...prev]);
      setActiveSongId(created.id);
      setActiveView("workbench");
      pushToast(
        "success",
        `Imported "${cleanTitle}"`,
        `AI Risk Score: ${scan.aiRiskScore}/100 (${scan.issues.length} flags detected)`
      );
    },
    [settings.customBannedWords, settings.defaultGenre, pushToast]
  );

  const handleImportSong = useCallback(async () => {
    if (isTauriDesktop()) {
      const picked = await backend.pickAndReadLyricFile();
      if (picked) {
        await importLyricsContent(picked.filename, picked.content);
      }
    } else {
      fileInputRef.current?.click();
    }
  }, [importLyricsContent]);

  const handleDeleteSong = useCallback(
    async (songId: string) => {
      if (songs.length <= 1) return;
      await backend.deleteSong(songId);
      setSongs((prev) => {
        const next = prev.filter((s) => s.id !== songId);
        if (songId === activeSongId && next[0]) {
          setActiveSongId(next[0].id);
        }
        return next;
      });
      pushToast("info", "Song removed from library");
    },
    [songs.length, activeSongId, pushToast]
  );

  const handleSaveSnapshot = useCallback(
    async (label: string, modelUsed = "Manual Snapshot") => {
      const rev = await backend.addRevision(
        activeSong.id,
        label,
        activeSong.currentLyrics,
        currentScan.aiRiskScore,
        modelUsed
      );
      setRevisions((prev) => [rev, ...prev]);
      pushToast("success", "Revision snapshot saved", label);
    },
    [activeSong.id, activeSong.currentLyrics, currentScan.aiRiskScore, pushToast]
  );

  // Instant deterministic scrub for invisible watermarks, homoglyphs, AI headers & Suno tags
  const handleScrubArtifacts = useCallback(async () => {
    const report = await backend.sanitizeLyrics(
      activeSong.currentLyrics,
      scrubConfig.stripStyleTags,
      scrubConfig.normalizePunctuation
    );
    if (report.totalRemoved === 0) {
      pushToast("success", "No hidden artifacts found", "Your text is free of Unicode watermarks and AI tags.");
      return;
    }
    await backend.addRevision(
      activeSong.id,
      "Before artifact scrub",
      activeSong.currentLyrics,
      currentScan.aiRiskScore,
      "Forensic Sanitizer"
    );
    updateActiveSong({ currentLyrics: report.cleanedText });
    const nextRevs = await backend.listRevisions(activeSong.id);
    setRevisions(nextRevs);
    const parts = [
      report.watermarksRemoved > 0
        ? `${report.watermarksRemoved} watermark${report.watermarksRemoved === 1 ? "" : "s"}`
        : null,
      report.homoglyphsFixed > 0
        ? `${report.homoglyphsFixed} homoglyph${report.homoglyphsFixed === 1 ? "" : "s"}`
        : null,
      report.aiHeadersNormalized > 0
        ? `${report.aiHeadersNormalized} AI tag${report.aiHeadersNormalized === 1 ? "" : "s"}`
        : null,
      report.smartPunctuationNormalized > 0
        ? `${report.smartPunctuationNormalized} punctuation mark${report.smartPunctuationNormalized === 1 ? "" : "s"}`
        : null,
    ].filter(Boolean);

    pushToast(
      "success",
      `Scrubbed ${report.totalRemoved} hidden artifact${report.totalRemoved === 1 ? "" : "s"}`,
      parts.join(" · ")
    );
  }, [
    activeSong.id,
    activeSong.currentLyrics,
    currentScan.aiRiskScore,
    scrubConfig.stripStyleTags,
    scrubConfig.normalizePunctuation,
    updateActiveSong,
    pushToast,
  ]);

  // Full-song AI Scrub workflow
  const handleRunAiScrub = useCallback(async () => {
    if (!activeSong.currentLyrics.trim()) {
      pushToast("warning", "Add lyrics first", "Paste or import AI-generated lyrics before scrubbing.");
      return;
    }

    const reqId = `scrub-${Date.now()}`;
    activeStreamIdRef.current = reqId;
    setIsScrubbing(true);
    setStreamingText("");

    try {
      // Auto-snapshot current sheet before scrubbing
      const preRev = await backend.addRevision(
        activeSong.id,
        `Before ${scrubConfig.intensity} scrub`,
        activeSong.currentLyrics,
        currentScan.aiRiskScore,
        "Pre-Scrub Backup"
      );
      setRevisions((prev) => [preRev, ...prev]);

      // Pre-sanitize invisible Unicode watermarks & homoglyphs before handing to LLM
      const sanitized = settings.autoScrubWatermarks
        ? (
            await backend.sanitizeLyrics(
              activeSong.currentLyrics,
              scrubConfig.stripStyleTags,
              scrubConfig.normalizePunctuation
            )
          ).cleanedText
        : activeSong.currentLyrics;

      const localAiAvailable =
        runtimeStatus.serverRunning ||
        (settings.useExternalServer && settings.externalServerModel.trim().length > 0);

      if (localAiAvailable && isTauriDesktop()) {
        const modelLabel = settings.useExternalServer
          ? settings.externalServerModel
          : runtimeStatus.activeModelName || "Local Apache-2.0 AI";
        setStreamingLabel(`Rewriting locally with ${modelLabel}…`);
        const { systemPrompt, userPrompt } = buildFullScrubPrompts(
          sanitized,
          currentScan,
          scrubConfig
        );

        const resp = await backend.runAiRewrite({
          requestId: reqId,
          systemPrompt,
          userPrompt,
          temperature: settings.temperature,
          maxTokens: 2048,
          useExternalServer: settings.useExternalServer,
          externalServerUrl: settings.externalServerUrl,
          externalServerModel: settings.externalServerModel,
        });

        setPendingCandidate({
          songId: activeSong.id,
          baseLyrics: activeSong.currentLyrics,
          rewrittenLyrics: resp.content,
          modelLabel: resp.modelLabel,
        });
        setActiveView("diff");
        pushToast(
          "success",
          "Local AI scrub complete",
          `Generated ${resp.tokensGenerated} tokens in ${(resp.elapsedMs / 1000).toFixed(1)}s. Review changes in Diff Studio.`
        );
      } else {
        // Deterministic quick-scrub preview so users can test full workflow even before downloading a model
        setStreamingLabel("Running offline forensic cliché & watermark scrub preview…");
        await new Promise((r) => window.setTimeout(r, 420));
        const quickRewritten = runDeterministicQuickScrub(sanitized, scrubConfig);
        setPendingCandidate({
          songId: activeSong.id,
          baseLyrics: activeSong.currentLyrics,
          rewrittenLyrics: quickRewritten,
          modelLabel: "Offline Forensic Quick-Scrub (Load Apache-2.0 AI in Model Vault for full creative rewrites)",
        });
        setActiveView("diff");
        pushToast(
          "warning",
          "Offline Quick-Scrub Preview ready",
          "Load an approved Apache-2.0 Hugging Face model in Model Vault for full creative AI rewrites."
        );
      }
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (!msg.toLowerCase().includes("cancel")) {
        pushToast("error", "AI scrub failed", msg);
      }
    } finally {
      activeStreamIdRef.current = null;
      setIsScrubbing(false);
      setStreamingText("");
    }
  }, [
    activeSong.id,
    activeSong.currentLyrics,
    currentScan,
    scrubConfig,
    settings,
    runtimeStatus,
    pushToast,
  ]);

  const handleCancelScrub = useCallback(() => {
    backend.cancelAiRewrite().catch(() => {});
    setIsScrubbing(false);
    setStreamingText("");
    pushToast("info", "Scrub generation cancelled");
  }, [pushToast]);

  // Surgical 3-Alternative Line Rewriter
  const handleRequestLineAlternatives = useCallback(
    async (lineIndex: number): Promise<LineAlternative[]> => {
      const targetLine = activeSong.currentLyrics.split(/\r?\n/)[lineIndex] ?? "";
      const localAiAvailable =
        isTauriDesktop() &&
        (runtimeStatus.serverRunning ||
          (settings.useExternalServer && settings.externalServerModel.trim().length > 0));

      if (!localAiAvailable) {
        await new Promise((r) => window.setTimeout(r, 260));
        return generateDeterministicLineAlternatives(targetLine, scrubConfig);
      }

      const { systemPrompt, userPrompt } = buildLineAlternativesPrompt(
        activeSong.currentLyrics,
        lineIndex,
        scrubConfig
      );
      const resp = await backend.runAiRewrite({
        requestId: `alt-${Date.now()}`,
        systemPrompt,
        userPrompt,
        temperature: Math.min(0.95, settings.temperature + 0.08),
        maxTokens: 512,
        useExternalServer: settings.useExternalServer,
        externalServerUrl: settings.externalServerUrl,
        externalServerModel: settings.externalServerModel,
      });

      try {
        return parseLineAlternativesJson(resp.content);
      } catch {
        return generateDeterministicLineAlternatives(targetLine, scrubConfig);
      }
    },
    [activeSong.currentLyrics, runtimeStatus.serverRunning, settings, scrubConfig]
  );

  const handleApplyLineReplacement = useCallback(
    (lineIndex: number, newText: string) => {
      const lines = activeSong.currentLyrics.split(/\r?\n/);
      lines[lineIndex] = newText;
      updateActiveSong({ currentLyrics: lines.join("\n") });
    },
    [activeSong.currentLyrics, updateActiveSong]
  );

  const handleToggleLockLine = useCallback(
    (lineIndex: number) => {
      const exists = activeSong.lockedLines.includes(lineIndex);
      const next = exists
        ? activeSong.lockedLines.filter((i) => i !== lineIndex)
        : [...activeSong.lockedLines, lineIndex].sort((a, b) => a - b);
      updateActiveSong({ lockedLines: next });
    },
    [activeSong.lockedLines, updateActiveSong]
  );

  const handleApplyMergedDiff = useCallback(
    async (mergedLyrics: string, modelLabel: string) => {
      const newScan = scanLyricsForensically(mergedLyrics, {
        customBannedWords: settings.customBannedWords,
        checkProfanity: true,
      });
      updateActiveSong({
        currentLyrics: mergedLyrics,
        status: newScan.aiRiskScore <= 18 ? "Studio Ready" : "Scrubbed",
        aiRiskScore: newScan.aiRiskScore,
      });
      const rev = await backend.addRevision(
        activeSong.id,
        "Applied scrubbed pass",
        mergedLyrics,
        newScan.aiRiskScore,
        modelLabel
      );
      setRevisions((prev) => [rev, ...prev]);
      setPendingCandidate(null);
      setActiveView("workbench");
      pushToast(
        "success",
        "Scrubbed lyrics applied",
        `AI Risk Score is now ${newScan.aiRiskScore}/100 (${newScan.verdict}).`
      );
    },
    [activeSong.id, settings.customBannedWords, updateActiveSong, pushToast]
  );

  // Model Vault & Runtime Event Subscriptions
  useEffect(() => {
    const unsubs: Array<() => void> = [];

    listenEvent<DownloadProgressEvent>("model-download-progress", (ev) => {
      setActiveDownloads((prev) => ({ ...prev, [ev.modelId]: ev }));
      if (ev.status === "completed") {
        backend.listModels().then(setModels).catch(() => {});
        pushToast("success", "Model installed & verified", ev.message || ev.modelId);
      } else if (ev.status === "cancelled" || ev.status === "error") {
        window.setTimeout(() => {
          setActiveDownloads((prev) => {
            const copy = { ...prev };
            delete copy[ev.modelId];
            return copy;
          });
        }, 1200);
      }
    }).then((u) => unsubs.push(u));

    listenEvent<RuntimeInstallProgress>("runtime-install-progress", (ev) => {
      setRuntimeInstall(ev);
      if (ev.stage === "completed") {
        backend.getRuntimeStatus().then(setRuntimeStatus).catch(() => {});
        pushToast("success", "llama.cpp Metal runtime ready", ev.message);
        window.setTimeout(() => setRuntimeInstall(null), 2500);
      }
    }).then((u) => unsubs.push(u));

    listenEvent<{ requestId: string; delta: string; done: boolean }>("ai-stream-chunk", (ev) => {
      if (activeStreamIdRef.current && ev.requestId === activeStreamIdRef.current) {
        if (ev.delta) {
          setStreamingText((prev) => prev + ev.delta);
        }
      }
    }).then((u) => unsubs.push(u));

    return () => {
      unsubs.forEach((u) => u());
    };
  }, [pushToast]);

  // Native macOS menu events + global keyboard shortcuts
  useEffect(() => {
    const handleMenu = (action: string) => {
      switch (action) {
        case "new-song":
          handleCreateSong();
          break;
        case "import-lyrics":
          handleImportSong();
          break;
        case "save-snapshot":
          handleSaveSnapshot("Manual Snapshot");
          break;
        case "export-lyrics":
          setShowExportModal(true);
          break;
        case "run-scrub":
          handleRunAiScrub();
          break;
        case "clean-artifacts":
          handleScrubArtifacts();
          break;
        case "view-workbench":
          setActiveView("workbench");
          break;
        case "view-diff":
          setActiveView("diff");
          break;
        case "view-vault":
          setActiveView("vault");
          break;
        case "open-settings":
          setActiveView("settings");
          break;
        case "command-palette":
          setShowPalette((p) => !p);
          break;
      }
    };

    let unlistenMenu = () => {};
    listenEvent<string>("menu-action", handleMenu).then((u) => {
      unlistenMenu = u;
    });

    const onKeyDown = (e: KeyboardEvent) => {
      const mod = e.metaKey || e.ctrlKey;
      if (!mod) return;
      if (e.key.toLowerCase() === "k") {
        e.preventDefault();
        setShowPalette((p) => !p);
      } else if (e.key === "1") {
        e.preventDefault();
        setActiveView("workbench");
      } else if (e.key === "2") {
        e.preventDefault();
        setActiveView("diff");
      } else if (e.key === "3") {
        e.preventDefault();
        setActiveView("vault");
      } else if (e.key === ",") {
        e.preventDefault();
        setActiveView("settings");
      } else if (e.key === "Enter") {
        e.preventDefault();
        handleRunAiScrub();
      } else if (e.shiftKey && e.key.toLowerCase() === "f") {
        e.preventDefault();
        handleScrubArtifacts();
      } else if (e.key.toLowerCase() === "e") {
        e.preventDefault();
        setShowExportModal(true);
      }
    };

    window.addEventListener("keydown", onKeyDown);
    return () => {
      unlistenMenu();
      window.removeEventListener("keydown", onKeyDown);
    };
  }, [handleCreateSong, handleImportSong, handleSaveSnapshot, handleRunAiScrub, handleScrubArtifacts]);

  // Model Vault Handlers
  const handleInstallRuntime = async () => {
    try {
      const status = await backend.installRuntime();
      setRuntimeStatus(status);
    } catch (err) {
      setRuntimeInstall(null);
      pushToast("error", "Runtime install notice", err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadModel = async (modelId: string) => {
    try {
      await backend.downloadModel(modelId);
      setModels(await backend.listModels());
    } catch (err) {
      pushToast("error", "Model download notice", err instanceof Error ? err.message : String(err));
    }
  };

  const handleDownloadCustomHf = async (repo: HfRepoInspection, filename: string) => {
    const file = repo.files.find((f) => f.filename === filename);
    if (!file) return;
    const modelId = `hf-${repo.repoId.replace("/", "-").toLowerCase()}-${file.quantization.toLowerCase()}`;
    try {
      await backend.downloadCustomHfModel({
        modelId,
        repoId: repo.repoId,
        filename: file.filename,
        downloadUrl: file.downloadUrl,
        license: repo.license,
        quantization: file.quantization,
        sizeBytes: file.sizeBytes,
        sha256: file.sha256,
        licenseApproved: repo.licenseApproved,
      });
      setModels(await backend.listModels());
    } catch (err) {
      pushToast("error", "Hugging Face download notice", err instanceof Error ? err.message : String(err));
    }
  };

  const handleLoadModel = async (modelId: string) => {
    setStartingModelId(modelId);
    try {
      const status = await backend.startRuntime(modelId, settings.gpuLayers, settings.contextSize);
      setRuntimeStatus(status);
      handleUpdateSettings({ activeModelId: modelId });
      pushToast("success", "Local AI model loaded", `${status.activeModelName} is ready offline.`);
    } catch (err) {
      backend.getRuntimeStatus().then(setRuntimeStatus).catch(() => {});
      pushToast("error", "Could not start model", err instanceof Error ? err.message : String(err));
    } finally {
      setStartingModelId(null);
    }
  };

  const handleStopServer = async () => {
    const status = await backend.stopRuntime();
    setRuntimeStatus(status);
    pushToast("info", "Local AI model unloaded from memory");
  };

  const handleDeleteModel = async (modelId: string) => {
    try {
      await backend.deleteModel(modelId);
      setModels(await backend.listModels());
      setRuntimeStatus(await backend.getRuntimeStatus());
      pushToast("info", "Model removed from disk");
    } catch (err) {
      pushToast("error", "Delete failed", String(err));
    }
  };

  const handleVerifyModel = async (modelId: string) => {
    try {
      const ok = await backend.verifyModelIntegrity(modelId);
      setModels(await backend.listModels());
      pushToast(
        ok ? "success" : "error",
        ok ? "SHA-256 signature verified" : "SHA-256 mismatch detected",
        ok ? "Weights match the official Hugging Face Hub digest." : "Re-download recommended."
      );
    } catch (err) {
      pushToast("error", "Verification failed", String(err));
    }
  };

  const handleImportLocalGguf = async () => {
    try {
      const picked = await backend.pickLocalGgufFile();
      if (!picked) return;
      const added = await backend.importLocalModel(picked);
      setModels(await backend.listModels());
      pushToast("success", "Imported local GGUF model", added.name);
    } catch (err) {
      pushToast("error", "Import notice", err instanceof Error ? err.message : String(err));
    }
  };

  const paletteCommands: PaletteCommand[] = useMemo(
    () => [
      { id: "p-scrub", label: "Run AI Lyric Scrub", shortcut: "⌘⏎", action: handleRunAiScrub },
      { id: "p-art", label: "Scrub Watermarks & AI Artifacts", shortcut: "⌘⇧F", action: handleScrubArtifacts },
      { id: "p-new", label: "New Song Sheet", shortcut: "⌘N", action: handleCreateSong },
      { id: "p-imp", label: "Import Lyric File (.txt, .md, .lrc)", shortcut: "⌘O", action: handleImportSong },
      { id: "p-snap", label: "Save Revision Snapshot", shortcut: "⌘S", action: () => handleSaveSnapshot("Manual Snapshot") },
      { id: "p-exp", label: "Export Lyrics & Scrub Audit Report", shortcut: "⌘E", action: () => setShowExportModal(true) },
      { id: "p-v1", label: "Go to Lyric Workbench", shortcut: "⌘1", action: () => setActiveView("workbench") },
      { id: "p-v2", label: "Go to Diff Review Studio", shortcut: "⌘2", action: () => setActiveView("diff") },
      { id: "p-v3", label: "Go to Approved AI Model Vault", shortcut: "⌘3", action: () => setActiveView("vault") },
      { id: "p-v4", label: "Go to Studio Preferences", shortcut: "⌘,", action: () => setActiveView("settings") },
      {
        id: "p-theme",
        label: `Switch to ${settings.theme === "dark" ? "Editorial Light" : "Dark Studio"} Theme`,
        action: () => handleUpdateSettings({ theme: settings.theme === "dark" ? "light" : "dark" }),
      },
    ],
    [
      handleRunAiScrub,
      handleScrubArtifacts,
      handleCreateSong,
      handleImportSong,
      handleSaveSnapshot,
      settings.theme,
      handleUpdateSettings,
    ]
  );

  const totalArtifacts =
    currentScan.metrics.watermarkCount +
    currentScan.metrics.homoglyphCount +
    currentScan.metrics.artifactCount;

  const isMacDesktop = isTauriDesktop() && capabilities?.os === "macos";

  const activeModelName =
    runtimeStatus.activeModelName ||
    (settings.useExternalServer ? settings.externalServerModel : null) ||
    "Forensic Scanner";

  const hasPendingForSong =
    pendingCandidate !== null && pendingCandidate.songId === activeSong.id;

  return (
    <div className={`app-shell ${isMacDesktop ? "is-macos-desktop" : ""}`}>
      <input
        ref={fileInputRef}
        type="file"
        accept=".txt,.md,.lrc,.cho,.chordpro"
        style={{ display: "none" }}
        onChange={async (e) => {
          const file = e.target.files?.[0];
          if (file) {
            const text = await file.text();
            await importLyricsContent(file.name, text);
            e.target.value = "";
          }
        }}
      />

      <Sidebar
        activeView={activeView}
        onSelectView={setActiveView}
        songs={songs}
        activeSongId={activeSong.id}
        onSelectSong={(id) => {
          setActiveSongId(id);
          setHighlightedLine(null);
        }}
        onCreateSong={handleCreateSong}
        onImportSong={handleImportSong}
        onDeleteSong={handleDeleteSong}
        runtimeStatus={runtimeStatus}
        useExternalServer={settings.useExternalServer}
        externalServerModel={settings.externalServerModel}
        hasPendingDiff={hasPendingForSong}
      />

      <main className="main-column">
        <TopBar
          activeView={activeView}
          song={activeSong}
          artifactCount={totalArtifacts}
          revisionCount={revisions.length}
          isScrubbing={isScrubbing}
          inspectorOpen={inspectorOpen}
          theme={settings.theme}
          onUpdateSongMeta={updateActiveSong}
          onScrubArtifacts={handleScrubArtifacts}
          onRunAiScrub={handleRunAiScrub}
          onCancelScrub={handleCancelScrub}
          onOpenHistory={() => setShowHistoryModal(true)}
          onOpenExport={() => setShowExportModal(true)}
          onToggleInspector={() => setInspectorOpen((o) => !o)}
          onToggleTheme={() =>
            handleUpdateSettings({ theme: settings.theme === "dark" ? "light" : "dark" })
          }
        />

        {activeView === "workbench" && (
          <div className="workbench-layout">
            <LyricWorkbench
              lyrics={activeSong.currentLyrics}
              scan={currentScan}
              editorFont={settings.editorFont}
              lockedLines={activeSong.lockedLines}
              highlightedLine={highlightedLine}
              isScrubbing={isScrubbing}
              streamingText={streamingText}
              streamingLabel={streamingLabel}
              onChangeLyrics={(next) => updateActiveSong({ currentLyrics: next })}
              onToggleLockLine={handleToggleLockLine}
              onRequestLineAlternatives={handleRequestLineAlternatives}
              onApplyLineReplacement={handleApplyLineReplacement}
              onImportDroppedFile={importLyricsContent}
              onCopyClean={async () => {
                await backend.copyToClipboard(activeSong.currentLyrics);
                pushToast("success", "Lyrics copied to clipboard");
              }}
              onCancelScrub={handleCancelScrub}
            />

            {inspectorOpen && (
              <InspectorRail
                scan={currentScan}
                originalRiskScore={originalScan.aiRiskScore}
                config={scrubConfig}
                onChangeConfig={(patch) => setScrubConfig((prev) => ({ ...prev, ...patch }))}
                onSelectLine={(lineIdx) => setHighlightedLine(lineIdx)}
              />
            )}
          </div>
        )}

        {activeView === "diff" && (
          <DiffView
            originalText={
              hasPendingForSong ? pendingCandidate!.baseLyrics : activeSong.originalLyrics
            }
            candidateText={
              hasPendingForSong ? pendingCandidate!.rewrittenLyrics : activeSong.currentLyrics
            }
            modelLabel={hasPendingForSong ? pendingCandidate!.modelLabel : activeModelName}
            hasPendingCandidate={hasPendingForSong}
            config={scrubConfig}
            onApplyMerged={handleApplyMergedDiff}
            onDiscardCandidate={() => {
              setPendingCandidate(null);
              setActiveView("workbench");
              pushToast("info", "Discarded scrub candidate");
            }}
            onRunScrub={handleRunAiScrub}
          />
        )}

        {activeView === "vault" && (
          <ModelVaultView
            capabilities={capabilities}
            models={models}
            runtimeStatus={runtimeStatus}
            activeDownloads={activeDownloads}
            runtimeInstall={runtimeInstall}
            startingModelId={startingModelId}
            onInstallRuntime={handleInstallRuntime}
            onDownloadModel={handleDownloadModel}
            onCancelDownload={(id) => backend.cancelModelDownload(id)}
            onLoadModel={handleLoadModel}
            onStopServer={handleStopServer}
            onDeleteModel={handleDeleteModel}
            onVerifyModel={handleVerifyModel}
            onImportLocalGguf={handleImportLocalGguf}
            onInspectHfRepo={(repoId) => backend.inspectHfRepo(repoId)}
            onDownloadCustomHf={handleDownloadCustomHf}
            onOpenExternal={(url) => backend.openExternalUrl(url)}
          />
        )}

        {activeView === "settings" && (
          <SettingsView
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onTestExternalServer={(url) => backend.testExternalServer(url)}
          />
        )}
      </main>

      {showExportModal && (
        <ExportModal
          song={activeSong}
          currentScan={currentScan}
          modelUsed={activeModelName}
          onClose={() => setShowExportModal(false)}
          onCopy={async (text, label) => {
            await backend.copyToClipboard(text);
            pushToast("success", `Copied ${label} to clipboard`);
          }}
          onSaveFile={async (filename, content, ext) => {
            const saved = await backend.saveExportFile(filename, content, ext);
            if (saved) {
              pushToast("success", `Saved ${filename}`);
              setShowExportModal(false);
            }
          }}
        />
      )}

      {showHistoryModal && (
        <RevisionHistoryModal
          revisions={revisions}
          onSaveSnapshot={(label) => handleSaveSnapshot(label)}
          onRestore={(rev) => {
            updateActiveSong({ currentLyrics: rev.lyrics });
            pushToast("info", `Restored "${rev.label}"`);
          }}
          onClose={() => setShowHistoryModal(false)}
        />
      )}

      {showPalette && (
        <CommandPalette commands={paletteCommands} onClose={() => setShowPalette(false)} />
      )}

      <ToastStack
        toasts={toasts}
        onDismiss={(id) => setToasts((prev) => prev.filter((t) => t.id !== id))}
      />
    </div>
  );
};

export default App;
