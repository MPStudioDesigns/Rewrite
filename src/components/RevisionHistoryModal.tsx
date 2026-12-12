import React, { useState } from "react";
import { BookmarkPlus, History, RotateCcw, X } from "lucide-react";
import type { RevisionRecord } from "../types";

interface RevisionHistoryModalProps {
  revisions: RevisionRecord[];
  onSaveSnapshot: (label: string) => void;
  onRestore: (revision: RevisionRecord) => void;
  onClose: () => void;
}

export const RevisionHistoryModal: React.FC<RevisionHistoryModalProps> = ({
  revisions,
  onSaveSnapshot,
  onRestore,
  onClose,
}) => {
  const [label, setLabel] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(revisions[0]?.id ?? null);

  const selected = revisions.find((r) => r.id === selectedId) ?? revisions[0] ?? null;

  const handleSave = (e: React.FormEvent) => {
    e.preventDefault();
    onSaveSnapshot(label.trim() || `Checkpoint ${revisions.length + 1}`);
    setLabel("");
  };

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        style={{ maxWidth: 740 }}
        role="dialog"
        aria-modal="true"
        aria-label="Revision History"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <History size={16} style={{ color: "var(--accent)" }} />
            <span>Revision Snapshots ({revisions.length})</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <form onSubmit={handleSave} style={{ display: "flex", gap: 8 }}>
            <input
              type="text"
              className="text-input"
              placeholder="Name a new checkpoint (e.g. 'After chorus rewrite')…"
              value={label}
              onChange={(e) => setLabel(e.target.value)}
            />
            <button type="submit" className="btn btn-primary">
              <BookmarkPlus size={14} />
              <span>Save Snapshot</span>
            </button>
          </form>

          {revisions.length === 0 ? (
            <div style={{ padding: "28px 12px", textAlign: "center", color: "var(--text-muted)" }}>
              No snapshots saved for this song yet. Rewrite automatically snapshots before every AI
              scrub pass, or save a manual checkpoint above.
            </div>
          ) : (
            <div style={{ display: "grid", gridTemplateColumns: "230px 1fr", gap: 14, minHeight: 280 }}>
              <div style={{ display: "flex", flexDirection: "column", gap: 5, overflowY: "auto", maxHeight: 340 }}>
                {revisions.map((rev) => (
                  <button
                    key={rev.id}
                    type="button"
                    className={`song-item ${selected?.id === rev.id ? "selected" : ""}`}
                    onClick={() => setSelectedId(rev.id)}
                  >
                    <div className="song-item-top">
                      <span className="song-item-title">{rev.label}</span>
                      <span
                        className={`risk-pill ${
                          rev.aiRiskScore <= 18
                            ? "clean"
                            : rev.aiRiskScore <= 45
                            ? "warn"
                            : "danger"
                        }`}
                      >
                        {Math.round(rev.aiRiskScore)}
                      </span>
                    </div>
                    <div className="song-item-meta">
                      <span>{new Date(rev.createdAt).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" })}</span>
                      <span>{rev.modelUsed || "Manual"}</span>
                    </div>
                  </button>
                ))}
              </div>

              {selected && (
                <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
                  <pre
                    className="selectable"
                    style={{
                      margin: 0,
                      flex: 1,
                      maxHeight: 290,
                      overflow: "auto",
                      padding: 14,
                      background: "var(--bg-input)",
                      border: "1px solid var(--border-hairline)",
                      borderRadius: "var(--radius-md)",
                      fontFamily: "var(--font-lyric-serif)",
                      fontSize: 14.5,
                      whiteSpace: "pre-wrap",
                      lineHeight: 1.65,
                    }}
                  >
                    {selected.lyrics}
                  </pre>
                  <div style={{ display: "flex", justifyContent: "flex-end" }}>
                    <button
                      type="button"
                      className="btn btn-secondary"
                      onClick={() => {
                        onRestore(selected);
                        onClose();
                      }}
                    >
                      <RotateCcw size={13} />
                      <span>Restore This Snapshot</span>
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
