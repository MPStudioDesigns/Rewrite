import React, { useMemo, useState } from "react";
import {
  Cpu,
  FileDiff,
  FilePlus2,
  FolderOpen,
  PenLine,
  Search,
  Settings,
  Trash2,
} from "lucide-react";
import type { RuntimeStatus, SongRecord, ViewId } from "../types";

interface SidebarProps {
  activeView: ViewId;
  onSelectView: (view: ViewId) => void;
  songs: SongRecord[];
  activeSongId: string;
  onSelectSong: (songId: string) => void;
  onCreateSong: () => void;
  onImportSong: () => void;
  onDeleteSong: (songId: string) => void;
  runtimeStatus: RuntimeStatus;
  useExternalServer: boolean;
  externalServerModel: string;
  hasPendingDiff: boolean;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeView,
  onSelectView,
  songs,
  activeSongId,
  onSelectSong,
  onCreateSong,
  onImportSong,
  onDeleteSong,
  runtimeStatus,
  useExternalServer,
  externalServerModel,
  hasPendingDiff,
}) => {
  const [query, setQuery] = useState("");

  const filteredSongs = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return songs;
    return songs.filter(
      (s) =>
        s.title.toLowerCase().includes(q) ||
        s.genre.toLowerCase().includes(q) ||
        s.artist.toLowerCase().includes(q)
    );
  }, [songs, query]);

  const engineReady = runtimeStatus.serverRunning || (useExternalServer && !!externalServerModel);
  const engineTitle = runtimeStatus.serverRunning
    ? runtimeStatus.activeModelName || "Local AI Active"
    : useExternalServer
    ? externalServerModel || "External Local Server"
    : "Local AI Standby";
  const engineSub = runtimeStatus.serverRunning
    ? runtimeStatus.metalAccelerated
      ? "Metal GPU · 100% Offline"
      : "Local llama.cpp · Offline"
    : useExternalServer
    ? "OpenAI-compatible endpoint"
    : "Open Model Vault to load AI";

  const riskClass = (score: number) =>
    score <= 18 ? "clean" : score <= 45 ? "warn" : "danger";

  return (
    <aside className="sidebar" aria-label="Studio Navigation">
      <div className="sidebar-brand" data-tauri-drag-region>
        <div className="brand-lockup">
          <img src="/app-icon.png" alt="Rewrite" className="brand-icon" />
          <div>
            <div className="brand-name">Rewrite</div>
            <div className="brand-tag">Lyric Studio</div>
          </div>
        </div>
      </div>

      <nav className="sidebar-nav" aria-label="Primary Views">
        <button
          id="nav-workbench"
          type="button"
          className={`nav-item ${activeView === "workbench" ? "active" : ""}`}
          onClick={() => onSelectView("workbench")}
        >
          <span className="nav-item-left">
            <PenLine size={15} className="nav-icon" />
            <span>Workbench</span>
          </span>
          <span className="kbd-hint">⌘1</span>
        </button>

        <button
          id="nav-diff"
          type="button"
          className={`nav-item ${activeView === "diff" ? "active" : ""}`}
          onClick={() => onSelectView("diff")}
        >
          <span className="nav-item-left">
            <FileDiff size={15} className="nav-icon" />
            <span>Diff Review</span>
          </span>
          {hasPendingDiff ? (
            <span className="risk-pill warn">Draft</span>
          ) : (
            <span className="kbd-hint">⌘2</span>
          )}
        </button>

        <button
          id="nav-vault"
          type="button"
          className={`nav-item ${activeView === "vault" ? "active" : ""}`}
          onClick={() => onSelectView("vault")}
        >
          <span className="nav-item-left">
            <Cpu size={15} className="nav-icon" />
            <span>Model Vault</span>
          </span>
          <span className="kbd-hint">⌘3</span>
        </button>

        <button
          id="nav-settings"
          type="button"
          className={`nav-item ${activeView === "settings" ? "active" : ""}`}
          onClick={() => onSelectView("settings")}
        >
          <span className="nav-item-left">
            <Settings size={15} className="nav-icon" />
            <span>Settings</span>
          </span>
          <span className="kbd-hint">⌘,</span>
        </button>
      </nav>

      <div className="library-section">
        <div className="library-header">
          <span className="section-kicker">Songs ({songs.length})</span>
          <div className="library-actions">
            <button
              id="btn-import-song"
              type="button"
              className="icon-btn"
              title="Import lyric file (.txt, .md, .lrc)"
              onClick={onImportSong}
            >
              <FolderOpen size={14} />
            </button>
            <button
              id="btn-new-song"
              type="button"
              className="icon-btn"
              title="New song sheet (⌘N)"
              onClick={onCreateSong}
            >
              <FilePlus2 size={14} />
            </button>
          </div>
        </div>

        <div className="search-box">
          <Search size={13} />
          <input
            id="input-song-search"
            type="text"
            className="search-input"
            placeholder="Filter songs…"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
          />
        </div>

        <div className="song-list" role="listbox" aria-label="Song Library">
          {filteredSongs.map((song) => {
            const selected = song.id === activeSongId;
            return (
              <div
                key={song.id}
                role="option"
                aria-selected={selected}
                tabIndex={0}
                className={`song-item ${selected ? "selected" : ""}`}
                onClick={() => {
                  onSelectSong(song.id);
                  if (activeView === "vault" || activeView === "settings") {
                    onSelectView("workbench");
                  }
                }}
                onKeyDown={(e) => {
                  if (e.key === "Enter" || e.key === " ") {
                    e.preventDefault();
                    onSelectSong(song.id);
                  }
                }}
              >
                <div className="song-item-top">
                  <span className="song-item-title">{song.title || "Untitled Song"}</span>
                  <span
                    className={`risk-pill ${riskClass(song.aiRiskScore)}`}
                    title={`AI Risk Score: ${Math.round(song.aiRiskScore)}/100`}
                  >
                    {Math.round(song.aiRiskScore)}
                  </span>
                </div>
                <div className="song-item-meta">
                  <span>{song.genre}</span>
                  {songs.length > 1 && (
                    <button
                      type="button"
                      className="icon-btn"
                      style={{ width: 20, height: 20 }}
                      title="Delete song"
                      onClick={(e) => {
                        e.stopPropagation();
                        onDeleteSong(song.id);
                      }}
                    >
                      <Trash2 size={11} />
                    </button>
                  )}
                </div>
              </div>
            );
          })}
          {filteredSongs.length === 0 && (
            <div style={{ padding: "16px 8px", fontSize: 12, color: "var(--text-muted)", textAlign: "center" }}>
              No matching songs.
            </div>
          )}
        </div>
      </div>

      <div className="sidebar-footer">
        <button
          id="btn-engine-status"
          type="button"
          className="engine-status-pill"
          onClick={() => onSelectView("vault")}
          title="Manage local Apache-2.0 AI models"
        >
          <span className={`status-dot ${engineReady ? "online" : "standby"}`} />
          <div className="engine-status-text">
            <div className="engine-status-title">{engineTitle}</div>
            <div className="engine-status-sub">{engineSub}</div>
          </div>
        </button>
      </div>
    </aside>
  );
};
