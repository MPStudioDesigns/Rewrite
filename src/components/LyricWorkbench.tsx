import React, { useEffect, useRef, useState } from "react";
import {
  Check,
  Copy,
  Edit3,
  Eye,
  FileUp,
  Loader2,
  Lock,
  Sparkles,
  Unlock,
  X,
} from "lucide-react";
import type {
  AnalyzedLine,
  ForensicScanResult,
  LineAlternative,
  ScrubIssue,
} from "../types";

interface LyricWorkbenchProps {
  lyrics: string;
  scan: ForensicScanResult;
  editorFont: "serif" | "sans" | "mono";
  lockedLines: number[];
  highlightedLine: number | null;
  isScrubbing: boolean;
  streamingText: string;
  streamingLabel: string;
  onChangeLyrics: (next: string) => void;
  onToggleLockLine: (lineIndex: number) => void;
  onRequestLineAlternatives: (lineIndex: number) => Promise<LineAlternative[]>;
  onApplyLineReplacement: (lineIndex: number, newText: string) => void;
  onImportDroppedFile: (filename: string, content: string) => void;
  onCopyClean: () => void;
  onCancelScrub: () => void;
}

export const LyricWorkbench: React.FC<LyricWorkbenchProps> = ({
  lyrics,
  scan,
  editorFont,
  lockedLines,
  highlightedLine,
  isScrubbing,
  streamingText,
  streamingLabel,
  onChangeLyrics,
  onToggleLockLine,
  onRequestLineAlternatives,
  onApplyLineReplacement,
  onImportDroppedFile,
  onCopyClean,
  onCancelScrub,
}) => {
  const [mode, setMode] = useState<"inspect" | "write">("inspect");
  const [editingLine, setEditingLine] = useState<number | null>(null);
  const [editingDraft, setEditingDraft] = useState("");
  const [altLine, setAltLine] = useState<number | null>(null);
  const [altLoading, setAltLoading] = useState(false);
  const [alternatives, setAlternatives] = useState<LineAlternative[]>([]);
  const [isDragging, setIsDragging] = useState(false);
  const lineRefs = useRef<Map<number, HTMLDivElement>>(new Map());

  const lockedSet = new Set(lockedLines);

  useEffect(() => {
    if (highlightedLine !== null) {
      const el = lineRefs.current.get(highlightedLine);
      if (el) {
        el.scrollIntoView({ behavior: "smooth", block: "center" });
      }
    }
  }, [highlightedLine]);

  const startInlineEdit = (line: AnalyzedLine) => {
    setEditingLine(line.lineIndex);
    setEditingDraft(line.text);
  };

  const commitInlineEdit = () => {
    if (editingLine !== null) {
      onApplyLineReplacement(editingLine, editingDraft);
      setEditingLine(null);
    }
  };

  const openAlternatives = async (lineIndex: number) => {
    if (altLine === lineIndex && !altLoading) {
      setAltLine(null);
      return;
    }
    setAltLine(lineIndex);
    setAltLoading(true);
    setAlternatives([]);
    try {
      const res = await onRequestLineAlternatives(lineIndex);
      setAlternatives(res);
    } catch {
      setAltLine(null);
    } finally {
      setAltLoading(false);
    }
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
    const file = e.dataTransfer.files?.[0];
    if (!file) return;
    const text = await file.text();
    onImportDroppedFile(file.name, text);
  };

  const renderAnnotatedText = (line: AnalyzedLine) => {
    const inlineIssues = line.issues
      .filter((iss) => iss.endCol > iss.startCol && iss.endCol <= line.text.length)
      .sort((a, b) => a.startCol - b.startCol);

    if (inlineIssues.length === 0) {
      return line.text;
    }

    const nodes: React.ReactNode[] = [];
    let cursor = 0;

    for (const iss of inlineIssues) {
      if (iss.startCol < cursor) continue;
      if (iss.startCol > cursor) {
        nodes.push(line.text.slice(cursor, iss.startCol));
      }
      const chunk = line.text.slice(iss.startCol, iss.endCol);
      nodes.push(
        <span
          key={iss.id}
          className={`span-issue cat-${iss.category}`}
          title={`${iss.title} — ${iss.suggestion || iss.explanation}`}
          onClick={(e) => {
            e.stopPropagation();
            openAlternatives(line.lineIndex);
          }}
        >
          {chunk}
        </span>
      );
      cursor = iss.endCol;
    }

    if (cursor < line.text.length) {
      nodes.push(line.text.slice(cursor));
    }
    return nodes;
  };

  const summarizeLineIssueBadge = (issues: ScrubIssue[]) => {
    if (issues.length === 0) return null;
    const hasCritical = issues.some((i) => i.severity === "critical");
    return (
      <span
        className={`risk-pill ${hasCritical ? "danger" : "warn"}`}
        title={issues.map((i) => i.title).join(" • ")}
      >
        {issues.length}
      </span>
    );
  };

  return (
    <div
      className="sheet-column"
      onDragOver={(e) => {
        e.preventDefault();
        setIsDragging(true);
      }}
      onDragLeave={() => setIsDragging(false)}
      onDrop={handleDrop}
    >
      {isDragging && (
        <div className="drop-overlay">
          <FileUp size={28} style={{ color: "var(--accent)" }} />
          <div style={{ fontSize: 15, fontWeight: 600 }}>Drop lyric file to import</div>
          <div style={{ fontSize: 12, color: "var(--text-secondary)" }}>
            Supports .txt, .md, .lrc, and .chordpro sheets
          </div>
        </div>
      )}

      <div className="sheet-subbar">
        <div className="segmented" role="tablist" aria-label="Editor Mode">
          <button
            id="mode-inspect"
            type="button"
            role="tab"
            aria-selected={mode === "inspect"}
            className={`segmented-btn ${mode === "inspect" ? "active" : ""}`}
            onClick={() => setMode("inspect")}
          >
            <Eye size={13} />
            <span>Inspect &amp; Rewrite</span>
          </button>
          <button
            id="mode-write"
            type="button"
            role="tab"
            aria-selected={mode === "write"}
            className={`segmented-btn ${mode === "write" ? "active" : ""}`}
            onClick={() => setMode("write")}
          >
            <Edit3 size={13} />
            <span>Write &amp; Paste</span>
          </button>
        </div>

        <div className="sheet-stats">
          <span>{scan.metrics.lyricLines} lines</span>
          <span>{scan.metrics.wordCount} words</span>
          <span>{lockedLines.length} locked</span>
          <button
            id="btn-copy-sheet"
            type="button"
            className="btn btn-ghost btn-sm"
            onClick={onCopyClean}
            title="Copy current lyrics to clipboard"
          >
            <Copy size={13} />
            <span>Copy</span>
          </button>
        </div>
      </div>

      {isScrubbing && (
        <div className="streaming-banner" role="status" aria-live="polite">
          <div className="streaming-banner-head">
            <div style={{ display: "flex", alignItems: "center", gap: 8, fontSize: 12.5, fontWeight: 600 }}>
              <Loader2 size={14} className="spin" style={{ color: "var(--accent)" }} />
              <span>{streamingLabel || "Scrubbing lyrics locally…"}</span>
            </div>
            <button type="button" className="btn btn-ghost btn-sm" onClick={onCancelScrub}>
              Cancel
            </button>
          </div>
          {streamingText && <div className="streaming-preview">{streamingText}</div>}
        </div>
      )}

      <div className="sheet-scroll">
        <div className={`lyric-sheet-paper font-${editorFont}`}>
          {mode === "inspect" ? (
            <div className="annotated-lines">
              {scan.lines.map((line) => {
                if (line.isBlank) {
                  return <div key={line.lineIndex} className="lyric-row is-blank" />;
                }

                const isLocked = lockedSet.has(line.lineIndex);
                const isHighlighted = highlightedLine === line.lineIndex;
                const isEditing = editingLine === line.lineIndex;
                const showAltDrawer = altLine === line.lineIndex;

                return (
                  <div
                    key={line.lineIndex}
                    ref={(el) => {
                      if (el) lineRefs.current.set(line.lineIndex, el);
                      else lineRefs.current.delete(line.lineIndex);
                    }}
                    className={`lyric-row ${line.isSectionHeader ? "is-section" : ""} ${
                      isLocked ? "is-locked" : ""
                    } ${isHighlighted ? "highlighted" : ""}`}
                  >
                    <span className="gutter-num">{line.lineIndex + 1}</span>
                    <span className="gutter-syl" title="Syllable count">
                      {line.syllables > 0 ? line.syllables : ""}
                    </span>
                    <span className="gutter-rhyme" title="Detected stanza rhyme group">
                      {line.rhymeLabel || ""}
                    </span>

                    <div
                      className="lyric-text-flow selectable"
                      onDoubleClick={() => startInlineEdit(line)}
                    >
                      {isEditing ? (
                        <input
                          type="text"
                          className="inline-line-input"
                          value={editingDraft}
                          autoFocus
                          onChange={(e) => setEditingDraft(e.target.value)}
                          onBlur={commitInlineEdit}
                          onKeyDown={(e) => {
                            if (e.key === "Enter") commitInlineEdit();
                            if (e.key === "Escape") setEditingLine(null);
                          }}
                        />
                      ) : line.isSectionHeader ? (
                        <span className="section-header-label">{renderAnnotatedText(line)}</span>
                      ) : (
                        <span>{renderAnnotatedText(line)}</span>
                      )}
                    </div>

                    <div className="row-tools">
                      {summarizeLineIssueBadge(line.issues)}
                      {!line.isSectionHeader && (
                        <>
                          <button
                            type="button"
                            className="row-tool-btn"
                            title="Generate 3 human lyric alternatives for this line"
                            onClick={() => openAlternatives(line.lineIndex)}
                          >
                            <Sparkles size={11} />
                            <span>3 Alts</span>
                          </button>
                          <button
                            type="button"
                            className={`row-tool-btn ${isLocked ? "locked-active" : ""}`}
                            title={
                              isLocked
                                ? "Unlock line for AI scrubbing"
                                : "Lock line verbatim during AI scrub"
                            }
                            onClick={() => onToggleLockLine(line.lineIndex)}
                          >
                            {isLocked ? <Lock size={11} /> : <Unlock size={11} />}
                          </button>
                          <button
                            type="button"
                            className="row-tool-btn"
                            title="Edit line inline"
                            onClick={() => startInlineEdit(line)}
                          >
                            <Edit3 size={11} />
                          </button>
                        </>
                      )}
                    </div>

                    {showAltDrawer && (
                      <div className="alt-drawer">
                        <div className="alt-drawer-header">
                          <span className="alt-drawer-title">
                            <Sparkles size={13} style={{ color: "var(--accent)" }} />
                            <span>
                              Surgical Alternatives for Line {line.lineIndex + 1} ({line.syllables} syl)
                            </span>
                          </span>
                          <button
                            type="button"
                            className="icon-btn"
                            onClick={() => setAltLine(null)}
                            aria-label="Close alternatives"
                          >
                            <X size={13} />
                          </button>
                        </div>

                        {altLoading ? (
                          <div
                            style={{
                              display: "flex",
                              alignItems: "center",
                              gap: 8,
                              padding: "12px 4px",
                              fontSize: 12,
                              color: "var(--text-secondary)",
                            }}
                          >
                            <Loader2 size={14} className="spin" />
                            <span>Drafting 3 human alternatives matched to your meter…</span>
                          </div>
                        ) : (
                          <div className="alt-list">
                            {alternatives.map((alt, i) => (
                              <button
                                key={i}
                                type="button"
                                className="alt-option"
                                onClick={() => {
                                  onApplyLineReplacement(line.lineIndex, alt.text);
                                  setAltLine(null);
                                }}
                              >
                                <div className="alt-option-top">
                                  <span className="alt-style-tag">{alt.style}</span>
                                  <span
                                    className="meta-chip"
                                    style={{
                                      display: "inline-flex",
                                      gap: 4,
                                      alignItems: "center",
                                      color:
                                        Math.abs(alt.syllables - line.syllables) <= 1
                                          ? "var(--ok)"
                                          : "var(--text-secondary)",
                                    }}
                                  >
                                    <span>{alt.syllables} syl</span>
                                    {Math.abs(alt.syllables - line.syllables) <= 1 && (
                                      <Check size={10} />
                                    )}
                                  </span>
                                </div>
                                <div className="alt-lyric-text">{alt.text}</div>
                                <div className="alt-rationale">{alt.rationale}</div>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                );
              })}

              {scan.lines.length === 0 || (scan.lines.length === 1 && scan.lines[0].isBlank) ? (
                <div style={{ padding: "48px 16px", textAlign: "center", color: "var(--text-muted)" }}>
                  <p style={{ marginBottom: 12 }}>
                    Paste AI-generated lyrics in <strong>Write &amp; Paste</strong> mode, or drop a{" "}
                    <code>.txt</code> / <code>.lrc</code> file here.
                  </p>
                  <button
                    type="button"
                    className="btn btn-secondary"
                    onClick={() => setMode("write")}
                  >
                    Switch to Write &amp; Paste
                  </button>
                </div>
              ) : null}
            </div>
          ) : (
            <div className="raw-editor-wrap">
              <div className="raw-gutter" aria-hidden="true">
                {scan.lines.map((l) => (
                  <span key={l.lineIndex} style={{ lineHeight: editorFont === "mono" ? "24.3px" : "29.75px" }}>
                    {l.syllables > 0 ? l.syllables : "·"}
                  </span>
                ))}
              </div>
              <textarea
                id="textarea-lyrics"
                className="raw-editor-textarea"
                value={lyrics}
                spellCheck={false}
                placeholder="[Verse 1]&#10;Paste your AI-generated lyrics here to scan and scrub them..."
                onChange={(e) => onChangeLyrics(e.target.value)}
                rows={Math.max(22, scan.lines.length + 4)}
              />
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
