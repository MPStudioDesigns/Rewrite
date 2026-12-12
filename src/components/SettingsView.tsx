import React, { useState } from "react";
import { Check, Loader2, Plus, Plug, X } from "lucide-react";
import { GENRE_PROFILES } from "../engine/cliches";
import type { AppSettings, ScrubIntensity } from "../types";

interface SettingsViewProps {
  settings: AppSettings;
  onUpdateSettings: (patch: Partial<AppSettings>) => void;
  onTestExternalServer: (url: string) => Promise<string[]>;
}

export const SettingsView: React.FC<SettingsViewProps> = ({
  settings,
  onUpdateSettings,
  onTestExternalServer,
}) => {
  const [newWord, setNewWord] = useState("");
  const [testing, setTesting] = useState(false);
  const [discoveredModels, setDiscoveredModels] = useState<string[]>([]);
  const [testError, setTestError] = useState<string | null>(null);

  const addBannedWord = (e: React.FormEvent) => {
    e.preventDefault();
    const cleaned = newWord.trim().toLowerCase();
    if (!cleaned) return;
    if (!settings.customBannedWords.includes(cleaned)) {
      onUpdateSettings({
        customBannedWords: [...settings.customBannedWords, cleaned],
      });
    }
    setNewWord("");
  };

  const removeBannedWord = (word: string) => {
    onUpdateSettings({
      customBannedWords: settings.customBannedWords.filter((w) => w !== word),
    });
  };

  const handleTestExternal = async () => {
    setTesting(true);
    setTestError(null);
    setDiscoveredModels([]);
    try {
      const list = await onTestExternalServer(settings.externalServerUrl);
      setDiscoveredModels(list);
      if (list.length > 0 && !settings.externalServerModel) {
        onUpdateSettings({ externalServerModel: list[0] });
      }
    } catch (err) {
      setTestError(err instanceof Error ? err.message : String(err));
    } finally {
      setTesting(false);
    }
  };

  return (
    <div className="page-scroll">
      <div className="page-container" style={{ maxWidth: 820 }}>
        <div className="page-header">
          <div>
            <h1 className="page-title">Studio Preferences</h1>
            <p className="page-subtitle">
              Tailor appearance, songwriter voice rules, custom banned AI clichés, and Apple Metal
              inference parameters.
            </p>
          </div>
        </div>

        {/* Appearance & Typography */}
        <section className="settings-group">
          <div className="settings-group-header">Appearance &amp; Lyric Typography</div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Studio Theme</div>
              <div className="settings-row-desc">
                Warm dark studio console or crisp archival light paper.
              </div>
            </div>
            <div className="segmented">
              <button
                type="button"
                className={`segmented-btn ${settings.theme === "dark" ? "active" : ""}`}
                onClick={() => onUpdateSettings({ theme: "dark" })}
              >
                Dark Studio
              </button>
              <button
                type="button"
                className={`segmented-btn ${settings.theme === "light" ? "active" : ""}`}
                onClick={() => onUpdateSettings({ theme: "light" })}
              >
                Editorial Light
              </button>
            </div>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Lyric Sheet Font</div>
              <div className="settings-row-desc">
                Choose how lyrics render inside the Workbench and Diff Review.
              </div>
            </div>
            <div className="segmented">
              {(
                [
                  ["serif", "Editorial Serif"],
                  ["sans", "Clean Sans"],
                  ["mono", "Studio Mono"],
                ] as const
              ).map(([fontId, label]) => (
                <button
                  key={fontId}
                  type="button"
                  className={`segmented-btn ${settings.editorFont === fontId ? "active" : ""}`}
                  onClick={() => onUpdateSettings({ editorFont: fontId })}
                >
                  {label}
                </button>
              ))}
            </div>
          </div>
        </section>

        {/* Songwriting Rules & Banned Clichés */}
        <section className="settings-group">
          <div className="settings-group-header">Songwriting Voice &amp; Banned Clichés</div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Default Genre Profile</div>
              <div className="settings-row-desc">
                Applied automatically when creating or importing a new lyric sheet.
              </div>
            </div>
            <select
              className="topbar-select"
              value={settings.defaultGenre}
              onChange={(e) => onUpdateSettings({ defaultGenre: e.target.value })}
            >
              {GENRE_PROFILES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Default Scrub Intensity</div>
              <div className="settings-row-desc">
                Controls how deeply the local AI reimagines flagged verses.
              </div>
            </div>
            <div className="segmented">
              {(["light", "balanced", "deep"] as ScrubIntensity[]).map((lvl) => (
                <button
                  key={lvl}
                  type="button"
                  className={`segmented-btn ${settings.defaultIntensity === lvl ? "active" : ""}`}
                  onClick={() => onUpdateSettings({ defaultIntensity: lvl })}
                >
                  {lvl.charAt(0).toUpperCase() + lvl.slice(1)}
                </button>
              ))}
            </div>
          </div>

          <div className="settings-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <div className="settings-row-info">
              <div className="settings-row-title">Custom Artist Voice Notes</div>
              <div className="settings-row-desc">
                Passed directly into your local AI prompt (e.g., “Write like understated Pacific
                Northwest indie folk, use plain everyday verbs, avoid romantic melodrama.”).
              </div>
            </div>
            <textarea
              id="textarea-voice-notes"
              className="text-input"
              rows={3}
              placeholder="Optional songwriting style & voice direction…"
              value={settings.customVoiceNotes}
              onChange={(e) => onUpdateSettings({ customVoiceNotes: e.target.value })}
            />
          </div>

          <div className="settings-row" style={{ flexDirection: "column", alignItems: "stretch" }}>
            <div className="settings-row-info">
              <div className="settings-row-title">Personal Banned Words &amp; Phrases</div>
              <div className="settings-row-desc">
                Always flagged by the forensic scanner and forbidden during AI scrubbing.
              </div>
            </div>

            <form onSubmit={addBannedWord} style={{ display: "flex", gap: 8, marginTop: 6 }}>
              <input
                id="input-banned-word"
                type="text"
                className="text-input"
                placeholder="Add a cliché or word to ban (e.g. 'velvet', 'heartbeat')…"
                value={newWord}
                onChange={(e) => setNewWord(e.target.value)}
              />
              <button type="submit" className="btn btn-secondary">
                <Plus size={14} />
                <span>Add</span>
              </button>
            </form>

            <div className="tag-cloud">
              {settings.customBannedWords.map((word) => (
                <span key={word} className="banned-chip">
                  <span>{word}</span>
                  <button
                    type="button"
                    aria-label={`Remove ${word}`}
                    onClick={() => removeBannedWord(word)}
                    style={{ display: "inline-flex", color: "var(--text-muted)" }}
                  >
                    <X size={12} />
                  </button>
                </span>
              ))}
            </div>
          </div>
        </section>

        {/* Local AI & Metal GPU Tuning */}
        <section className="settings-group">
          <div className="settings-group-header">Local Metal AI &amp; Optional Server Bridge</div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">
                Metal GPU Offload Layers ({settings.gpuLayers})
              </div>
              <div className="settings-row-desc">
                99 offloads all transformer layers to Apple Silicon Unified Memory GPU for maximum
                speed.
              </div>
            </div>
            <input
              type="range"
              min={0}
              max={99}
              value={settings.gpuLayers}
              onChange={(e) => onUpdateSettings({ gpuLayers: Number(e.target.value) })}
              style={{ width: 160, accentColor: "var(--accent)" }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">
                Creative Temperature ({settings.temperature.toFixed(2)})
              </div>
              <div className="settings-row-desc">
                Lower (0.55) stays stricter to original structure; higher (0.88) invents bolder
                imagery.
              </div>
            </div>
            <input
              type="range"
              min={0.35}
              max={1.05}
              step={0.05}
              value={settings.temperature}
              onChange={(e) => onUpdateSettings({ temperature: Number(e.target.value) })}
              style={{ width: 160, accentColor: "var(--accent)" }}
            />
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Context Window Size</div>
              <div className="settings-row-desc">
                4096 tokens handles full multi-verse songs comfortably; raise to 8192 for long epics.
              </div>
            </div>
            <select
              className="topbar-select"
              value={settings.contextSize}
              onChange={(e) => onUpdateSettings({ contextSize: Number(e.target.value) })}
            >
              <option value={2048}>2,048 tokens (Low RAM)</option>
              <option value={4096}>4,096 tokens (Recommended)</option>
              <option value={8192}>8,192 tokens (Extended)</option>
            </select>
          </div>

          <div className="settings-row">
            <div className="settings-row-info">
              <div className="settings-row-title">Use External Local Server (Ollama / LM Studio)</div>
              <div className="settings-row-desc">
                Optional: route scrubs to an already-running OpenAI-compatible local server instead
                of Rewrite&apos;s managed llama.cpp runtime.
              </div>
            </div>
            <button
              type="button"
              className={`toggle-pill ${settings.useExternalServer ? "on" : ""}`}
              onClick={() =>
                onUpdateSettings({ useExternalServer: !settings.useExternalServer })
              }
            >
              <span className="pill-dot" />
              <span>{settings.useExternalServer ? "Enabled" : "Off"}</span>
            </button>
          </div>

          {settings.useExternalServer && (
            <div
              className="settings-row"
              style={{ flexDirection: "column", alignItems: "stretch", gap: 10 }}
            >
              <div style={{ display: "flex", gap: 8 }}>
                <input
                  type="text"
                  className="text-input"
                  placeholder="http://127.0.0.1:11434/v1"
                  value={settings.externalServerUrl}
                  onChange={(e) => onUpdateSettings({ externalServerUrl: e.target.value })}
                />
                <button
                  type="button"
                  className="btn btn-secondary"
                  disabled={testing}
                  onClick={handleTestExternal}
                >
                  {testing ? <Loader2 size={14} className="spin" /> : <Plug size={14} />}
                  <span>Test</span>
                </button>
              </div>

              <input
                type="text"
                className="text-input"
                placeholder="Model identifier (e.g. qwen3:8b or mistral-nemo)"
                value={settings.externalServerModel}
                onChange={(e) => onUpdateSettings({ externalServerModel: e.target.value })}
              />

              {testError && (
                <div style={{ fontSize: 12, color: "var(--danger)" }}>{testError}</div>
              )}

              {discoveredModels.length > 0 && (
                <div style={{ display: "flex", flexWrap: "wrap", gap: 6, alignItems: "center" }}>
                  <span style={{ fontSize: 11.5, color: "var(--ok)", display: "inline-flex", gap: 4, alignItems: "center" }}>
                    <Check size={12} /> Connected — pick model:
                  </span>
                  {discoveredModels.map((m) => (
                    <button
                      key={m}
                      type="button"
                      className="meta-chip"
                      onClick={() => onUpdateSettings({ externalServerModel: m })}
                    >
                      {m}
                    </button>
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
