import React from "react";
import {
  Download,
  History,
  Loader2,
  Moon,
  PanelRight,
  Sparkles,
  Square,
  Sun,
  Wand2,
} from "lucide-react";
import { GENRE_PROFILES } from "../engine/cliches";
import type { SongRecord, SongStatus, ViewId } from "../types";

interface TopBarProps {
  activeView: ViewId;
  song: SongRecord;
  artifactCount: number;
  revisionCount: number;
  isScrubbing: boolean;
  inspectorOpen: boolean;
  theme: "dark" | "light";
  onUpdateSongMeta: (patch: Partial<SongRecord>) => void;
  onScrubArtifacts: () => void;
  onRunAiScrub: () => void;
  onCancelScrub: () => void;
  onOpenHistory: () => void;
  onOpenExport: () => void;
  onToggleInspector: () => void;
  onToggleTheme: () => void;
}

const STATUSES: SongStatus[] = ["Draft", "Scanning", "Scrubbed", "Studio Ready"];

export const TopBar: React.FC<TopBarProps> = ({
  activeView,
  song,
  artifactCount,
  revisionCount,
  isScrubbing,
  inspectorOpen,
  theme,
  onUpdateSongMeta,
  onScrubArtifacts,
  onRunAiScrub,
  onCancelScrub,
  onOpenHistory,
  onOpenExport,
  onToggleInspector,
  onToggleTheme,
}) => {
  const showSongControls = activeView === "workbench" || activeView === "diff";

  return (
    <header className="topbar" data-tauri-drag-region>
      <div className="topbar-left">
        {showSongControls ? (
          <>
            <input
              id="input-song-title"
              type="text"
              className="title-input"
              value={song.title}
              aria-label="Song Title"
              placeholder="Untitled Song"
              onChange={(e) => onUpdateSongMeta({ title: e.target.value })}
            />
            <select
              id="select-song-genre"
              className="topbar-select"
              aria-label="Song Genre"
              value={song.genre}
              onChange={(e) => onUpdateSongMeta({ genre: e.target.value })}
            >
              {GENRE_PROFILES.map((g) => (
                <option key={g.id} value={g.id}>
                  {g.label}
                </option>
              ))}
            </select>
            <select
              id="select-song-status"
              className="topbar-select"
              aria-label="Song Status"
              value={song.status}
              onChange={(e) => onUpdateSongMeta({ status: e.target.value as SongStatus })}
            >
              {STATUSES.map((st) => (
                <option key={st} value={st}>
                  {st}
                </option>
              ))}
            </select>
          </>
        ) : (
          <div style={{ fontSize: 13.5, fontWeight: 600, color: "var(--text-secondary)" }}>
            {activeView === "vault" ? "Approved Local AI Model Vault" : "Studio Preferences"}
          </div>
        )}
      </div>

      <div className="topbar-actions">
        {showSongControls && (
          <>
            <button
              id="btn-scrub-artifacts"
              type="button"
              className="btn btn-secondary"
              onClick={onScrubArtifacts}
              title="Strip hidden Unicode watermarks, homoglyphs, AI headers, and style tags (⌘⇧F)"
            >
              <Wand2 size={14} />
              <span>Scrub Artifacts</span>
              {artifactCount > 0 && <span className="badge-count">{artifactCount}</span>}
            </button>

            <button
              id="btn-history"
              type="button"
              className="btn btn-ghost"
              onClick={onOpenHistory}
              title="Revision snapshots"
            >
              <History size={14} />
              <span>History</span>
              {revisionCount > 0 && (
                <span className="meta-chip" style={{ padding: "0 5px", fontSize: 10.5 }}>
                  {revisionCount}
                </span>
              )}
            </button>

            <button
              id="btn-export"
              type="button"
              className="btn btn-ghost"
              onClick={onOpenExport}
              title="Export lyrics & Scrub Audit Report (⌘E)"
            >
              <Download size={14} />
              <span>Export</span>
            </button>

            {isScrubbing ? (
              <button
                id="btn-cancel-scrub"
                type="button"
                className="btn btn-danger"
                onClick={onCancelScrub}
              >
                <Square size={12} />
                <span>Stop</span>
              </button>
            ) : (
              <button
                id="btn-ai-scrub"
                type="button"
                className="btn btn-primary"
                onClick={onRunAiScrub}
                title="Run AI Lyric Scrub pass (⌘⏎)"
              >
                <Sparkles size={14} />
                <span>AI Scrub Lyrics</span>
              </button>
            )}

            {activeView === "workbench" && (
              <button
                id="btn-toggle-inspector"
                type="button"
                className="icon-btn"
                onClick={onToggleInspector}
                title={inspectorOpen ? "Hide Forensic Inspector" : "Show Forensic Inspector"}
                style={{
                  color: inspectorOpen ? "var(--accent)" : "var(--text-muted)",
                }}
              >
                <PanelRight size={16} />
              </button>
            )}
          </>
        )}

        <button
          id="btn-toggle-theme"
          type="button"
          className="icon-btn"
          onClick={onToggleTheme}
          title={theme === "dark" ? "Switch to Editorial Light" : "Switch to Dark Studio"}
        >
          {theme === "dark" ? <Sun size={15} /> : <Moon size={15} />}
        </button>

        {isScrubbing && <Loader2 size={14} className="spin" style={{ color: "var(--accent)" }} />}
      </div>
    </header>
  );
};
