import React, { useEffect, useMemo, useState } from "react";
import { Check, CheckCheck, RotateCcw, Sparkles } from "lucide-react";
import {
  assembleAcceptedLyrics,
  buildLineDiff,
  type LineDiffRow,
} from "../engine/diffEngine";
import { scanLyricsForensically } from "../engine/forensicScanner";
import type { ScrubConfig } from "../types";

interface DiffViewProps {
  originalText: string;
  candidateText: string;
  modelLabel: string;
  hasPendingCandidate: boolean;
  config: ScrubConfig;
  onApplyMerged: (mergedLyrics: string, modelLabel: string) => void;
  onDiscardCandidate: () => void;
  onRunScrub: () => void;
}

export const DiffView: React.FC<DiffViewProps> = ({
  originalText,
  candidateText,
  modelLabel,
  hasPendingCandidate,
  config,
  onApplyMerged,
  onDiscardCandidate,
  onRunScrub,
}) => {
  const [rows, setRows] = useState<LineDiffRow[]>(() =>
    buildLineDiff(originalText, candidateText)
  );
  const [onlyChanged, setOnlyChanged] = useState(false);

  useEffect(() => {
    setRows(buildLineDiff(originalText, candidateText));
  }, [originalText, candidateText]);

  const mergedPreview = useMemo(() => assembleAcceptedLyrics(rows), [rows]);

  const beforeScan = useMemo(
    () =>
      scanLyricsForensically(originalText, {
        customBannedWords: config.bannedWords,
        checkProfanity: true,
      }),
    [originalText, config.bannedWords]
  );

  const afterScan = useMemo(
    () =>
      scanLyricsForensically(mergedPreview, {
        customBannedWords: config.bannedWords,
        checkProfanity: true,
      }),
    [mergedPreview, config.bannedWords]
  );

  const changedCount = rows.filter((r) => r.status !== "unchanged").length;
  const acceptedChangedCount = rows.filter(
    (r) => r.status !== "unchanged" && r.accepted
  ).length;

  const toggleRow = (index: number) => {
    setRows((prev) =>
      prev.map((r) => (r.index === index ? { ...r, accepted: !r.accepted } : r))
    );
  };

  const setAllAccepted = (accepted: boolean) => {
    setRows((prev) => prev.map((r) => ({ ...r, accepted })));
  };

  const visibleRows = onlyChanged ? rows.filter((r) => r.status !== "unchanged") : rows;

  return (
    <div className="page-scroll">
      <div className="page-container">
        <div className="page-header">
          <div>
            <h1 className="page-title">Diff Review Studio</h1>
            <p className="page-subtitle">
              {hasPendingCandidate
                ? `Reviewing scrub candidate from ${modelLabel} · Toggle individual lines before applying.`
                : "Comparing original AI draft against your current lyric sheet."}
            </p>
          </div>

          <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
            {hasPendingCandidate ? (
              <>
                <button
                  id="btn-discard-diff"
                  type="button"
                  className="btn btn-secondary"
                  onClick={onDiscardCandidate}
                >
                  <RotateCcw size={13} />
                  <span>Discard Pass</span>
                </button>
                <button
                  id="btn-apply-diff"
                  type="button"
                  className="btn btn-primary"
                  onClick={() => onApplyMerged(mergedPreview, modelLabel)}
                >
                  <CheckCheck size={14} />
                  <span>
                    Apply Selected ({acceptedChangedCount}/{changedCount})
                  </span>
                </button>
              </>
            ) : (
              <button type="button" className="btn btn-primary" onClick={onRunScrub}>
                <Sparkles size={14} />
                <span>Run New AI Scrub</span>
              </button>
            )}
          </div>
        </div>

        {/* Before vs After Forensic Delta Strip */}
        <div className="delta-strip">
          <div className="delta-card">
            <div className="delta-label">AI Risk Score</div>
            <div className="delta-values">
              <span className="delta-main">{afterScan.aiRiskScore}</span>
              <span
                className="delta-change"
                style={{
                  color:
                    afterScan.aiRiskScore <= beforeScan.aiRiskScore
                      ? "var(--ok)"
                      : "var(--danger)",
                }}
              >
                was {beforeScan.aiRiskScore}
              </span>
            </div>
          </div>

          <div className="delta-card">
            <div className="delta-label">AI Clichés</div>
            <div className="delta-values">
              <span className="delta-main">{afterScan.metrics.clicheCount}</span>
              <span className="delta-change">was {beforeScan.metrics.clicheCount}</span>
            </div>
          </div>

          <div className="delta-card">
            <div className="delta-label">Watermarks &amp; Tags</div>
            <div className="delta-values">
              <span className="delta-main">
                {afterScan.metrics.watermarkCount +
                  afterScan.metrics.homoglyphCount +
                  afterScan.metrics.artifactCount}
              </span>
              <span className="delta-change">
                was{" "}
                {beforeScan.metrics.watermarkCount +
                  beforeScan.metrics.homoglyphCount +
                  beforeScan.metrics.artifactCount}
              </span>
            </div>
          </div>

          <div className="delta-card">
            <div className="delta-label">Changed Lines</div>
            <div className="delta-values">
              <span className="delta-main">{changedCount}</span>
              <span className="delta-change" style={{ color: "var(--text-secondary)" }}>
                of {rows.length} lines
              </span>
            </div>
          </div>
        </div>

        {/* Filter & Bulk Controls */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            flexWrap: "wrap",
            gap: 10,
          }}
        >
          <div className="segmented">
            <button
              type="button"
              className={`segmented-btn ${!onlyChanged ? "active" : ""}`}
              onClick={() => setOnlyChanged(false)}
            >
              Full Sheet ({rows.length})
            </button>
            <button
              type="button"
              className={`segmented-btn ${onlyChanged ? "active" : ""}`}
              onClick={() => setOnlyChanged(true)}
            >
              Changed Only ({changedCount})
            </button>
          </div>

          {hasPendingCandidate && (
            <div style={{ display: "flex", gap: 6 }}>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setAllAccepted(true)}
              >
                Accept All
              </button>
              <button
                type="button"
                className="btn btn-ghost btn-sm"
                onClick={() => setAllAccepted(false)}
              >
                Keep All Original
              </button>
            </div>
          )}
        </div>

        {/* Side-by-side Diff Table */}
        <div className="diff-table">
          <div className="diff-table-head">
            <span>Line</span>
            <span>Original AI Draft</span>
            <span>Scrubbed Rewrite</span>
            <span style={{ textAlign: "right" }}>Decision</span>
          </div>

          {visibleRows.length === 0 ? (
            <div
              style={{
                padding: "42px 20px",
                textAlign: "center",
                color: "var(--text-muted)",
                fontSize: 13,
              }}
            >
              No line differences yet. Run <strong>AI Scrub Lyrics</strong> or{" "}
              <strong>Scrub Artifacts</strong> to inspect changes side by side.
            </div>
          ) : (
            visibleRows.map((row) => {
              const isChanged = row.status !== "unchanged";
              return (
                <div
                  key={row.index}
                  className={`diff-row status-${row.status} ${
                    isChanged && !row.accepted ? "rejected" : ""
                  }`}
                >
                  <span className="gutter-num" style={{ textAlign: "left" }}>
                    {row.index + 1}
                  </span>

                  <div className="selectable" style={{ color: "var(--text-secondary)" }}>
                    {isChanged
                      ? row.wordTokens
                          .filter((t) => t.type !== "added")
                          .map((tok, i) =>
                            tok.type === "removed" ? (
                              <span key={i} className="diff-del">
                                {tok.value}
                              </span>
                            ) : (
                              <span key={i}>{tok.value}</span>
                            )
                          )
                      : row.originalLine || "\u00A0"}
                  </div>

                  <div className="selectable">
                    {isChanged
                      ? row.wordTokens
                          .filter((t) => t.type !== "removed")
                          .map((tok, i) =>
                            tok.type === "added" ? (
                              <span key={i} className="diff-add">
                                {tok.value}
                              </span>
                            ) : (
                              <span key={i}>{tok.value}</span>
                            )
                          )
                      : row.rewrittenLine || "\u00A0"}
                  </div>

                  <div style={{ textAlign: "right" }}>
                    {isChanged ? (
                      <button
                        type="button"
                        className={`accept-toggle ${row.accepted ? "accepted" : ""}`}
                        onClick={() => toggleRow(row.index)}
                      >
                        {row.accepted ? (
                          <span style={{ display: "inline-flex", alignItems: "center", gap: 3 }}>
                            <Check size={11} /> Use
                          </span>
                        ) : (
                          "Keep Old"
                        )}
                      </button>
                    ) : (
                      <span
                        style={{
                          fontFamily: "var(--font-mono)",
                          fontSize: 10.5,
                          color: "var(--text-muted)",
                        }}
                      >
                        Same
                      </span>
                    )}
                  </div>
                </div>
              );
            })
          )}
        </div>
      </div>
    </div>
  );
};
