import React, { useMemo, useState } from "react";
import { Copy, Download, FileCheck2, X } from "lucide-react";
import {
  formatAsAuditJson,
  formatAsLrcTemplate,
  formatAsMarkdown,
  formatAsPlainText,
  formatAsPrintableHtmlReport,
} from "../engine/exportFormats";
import { scanLyricsForensically } from "../engine/forensicScanner";
import type { ForensicScanResult, SongRecord } from "../types";

interface ExportModalProps {
  song: SongRecord;
  currentScan: ForensicScanResult;
  modelUsed: string;
  onClose: () => void;
  onCopy: (text: string, label: string) => void;
  onSaveFile: (filename: string, content: string, ext: string) => void;
}

type ExportFormat = "txt" | "md" | "lrc" | "json" | "html";

export const ExportModal: React.FC<ExportModalProps> = ({
  song,
  currentScan,
  modelUsed,
  onClose,
  onCopy,
  onSaveFile,
}) => {
  const [format, setFormat] = useState<ExportFormat>("txt");

  const originalScan = useMemo(
    () => scanLyricsForensically(song.originalLyrics),
    [song.originalLyrics]
  );

  const slug = (song.title || "untitled-song")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");

  const output = useMemo(() => {
    switch (format) {
      case "txt":
        return formatAsPlainText(song);
      case "md":
        return formatAsMarkdown(song, currentScan);
      case "lrc":
        return formatAsLrcTemplate(song);
      case "json":
        return formatAsAuditJson(song, originalScan, currentScan, modelUsed);
      case "html":
        return formatAsPrintableHtmlReport(song, originalScan, currentScan, modelUsed);
    }
  }, [format, song, originalScan, currentScan, modelUsed]);

  return (
    <div className="modal-backdrop" onClick={onClose}>
      <div
        className="modal-card"
        role="dialog"
        aria-modal="true"
        aria-label="Export Lyrics and Scrub Audit"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="modal-header">
          <div className="modal-title" style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <FileCheck2 size={16} style={{ color: "var(--accent)" }} />
            <span>Export Lyric Sheet &amp; Scrub Certificate</span>
          </div>
          <button type="button" className="icon-btn" onClick={onClose} aria-label="Close">
            <X size={15} />
          </button>
        </div>

        <div className="modal-body">
          <div className="segmented" style={{ alignSelf: "flex-start", flexWrap: "wrap" }}>
            {(
              [
                ["txt", "Plain .txt"],
                ["md", "Markdown .md"],
                ["lrc", "Synced .lrc"],
                ["json", "Audit .json"],
                ["html", "Printable Report"],
              ] as const
            ).map(([id, label]) => (
              <button
                key={id}
                type="button"
                className={`segmented-btn ${format === id ? "active" : ""}`}
                onClick={() => setFormat(id)}
              >
                {label}
              </button>
            ))}
          </div>

          <div
            style={{
              display: "flex",
              gap: 14,
              fontSize: 12,
              color: "var(--text-secondary)",
              background: "var(--bg-surface-elevated)",
              padding: "10px 12px",
              borderRadius: "var(--radius-sm)",
              border: "1px solid var(--border-hairline)",
            }}
          >
            <span>
              AI Risk: <strong>{originalScan.aiRiskScore} → {currentScan.aiRiskScore}</strong>
            </span>
            <span>
              Watermarks:{" "}
              <strong>
                {currentScan.metrics.watermarkCount + currentScan.metrics.homoglyphCount}
              </strong>
            </span>
            <span>
              Verdict: <strong style={{ color: "var(--ok)" }}>{currentScan.verdict}</strong>
            </span>
          </div>

          <pre
            className="selectable"
            style={{
              margin: 0,
              padding: 14,
              borderRadius: "var(--radius-md)",
              background: "var(--bg-input)",
              border: "1px solid var(--border-hairline)",
              fontFamily: "var(--font-mono)",
              fontSize: 11.5,
              maxHeight: 280,
              overflow: "auto",
              whiteSpace: "pre-wrap",
              color: "var(--text-secondary)",
            }}
          >
            {output}
          </pre>
        </div>

        <div className="modal-footer">
          <button
            type="button"
            className="btn btn-secondary"
            onClick={() => onCopy(output, format.toUpperCase())}
          >
            <Copy size={13} />
            <span>Copy Output</span>
          </button>
          <button
            id="btn-confirm-export"
            type="button"
            className="btn btn-primary"
            onClick={() => onSaveFile(`${slug}.${format}`, output, format)}
          >
            <Download size={13} />
            <span>Save .{format} File</span>
          </button>
        </div>
      </div>
    </div>
  );
};
