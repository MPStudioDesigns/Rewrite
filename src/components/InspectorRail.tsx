import React, { useMemo, useState } from "react";
import { ShieldCheck, Sparkles } from "lucide-react";
import type {
  ForensicScanResult,
  IssueCategory,
  ScrubConfig,
  ScrubIntensity,
} from "../types";

interface InspectorRailProps {
  scan: ForensicScanResult;
  originalRiskScore: number;
  config: ScrubConfig;
  onChangeConfig: (patch: Partial<ScrubConfig>) => void;
  onSelectLine: (lineIndex: number) => void;
}

const CATEGORY_FILTERS: Array<{ id: "all" | IssueCategory; label: string }> = [
  { id: "all", label: "All" },
  { id: "cliche", label: "Clichés" },
  { id: "watermark", label: "Watermarks" },
  { id: "rhyme_crutch", label: "Rhymes" },
  { id: "artifact", label: "AI Tags" },
  { id: "cadence", label: "Meter" },
  { id: "profanity", label: "Explicit" },
];

export const InspectorRail: React.FC<InspectorRailProps> = ({
  scan,
  originalRiskScore,
  config,
  onChangeConfig,
  onSelectLine,
}) => {
  const [filter, setFilter] = useState<"all" | IssueCategory>("all");

  const filteredIssues = useMemo(() => {
    if (filter === "all") return scan.issues;
    return scan.issues.filter((i) => i.category === filter);
  }, [scan.issues, filter]);

  // Hairline circular progress gauge math
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const progress = (scan.humanNaturalnessScore / 100) * circumference;
  const gaugeColor =
    scan.aiRiskScore <= 18
      ? "var(--ok)"
      : scan.aiRiskScore <= 45
      ? "var(--warn)"
      : "var(--danger)";

  const improvedDelta = Math.round(originalRiskScore - scan.aiRiskScore);

  return (
    <aside className="inspector-rail" aria-label="Forensic Lyric Inspector">
      {/* Composite Score Block */}
      <div className="inspector-block">
        <div className="score-header">
          <div className="gauge-wrap" aria-label={`Human Naturalness ${scan.humanNaturalnessScore}%`}>
            <svg width="68" height="68" viewBox="0 0 68 68">
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke="var(--border-subtle)"
                strokeWidth="4.5"
              />
              <circle
                cx="34"
                cy="34"
                r={radius}
                fill="none"
                stroke={gaugeColor}
                strokeWidth="4.5"
                strokeLinecap="round"
                strokeDasharray={`${progress} ${circumference}`}
                transform="rotate(-90 34 34)"
                style={{ transition: "stroke-dasharray 260ms ease, stroke 260ms ease" }}
              />
            </svg>
            <div className="gauge-center">
              <span className="gauge-num" style={{ color: gaugeColor }}>
                {scan.aiRiskScore}
              </span>
              <span className="gauge-sub">AI Risk</span>
            </div>
          </div>

          <div className="score-summary">
            <div className="verdict-label">{scan.verdict}</div>
            <div className="verdict-sub">
              {scan.humanNaturalnessScore}% naturalness · {scan.issues.length} forensic{" "}
              {scan.issues.length === 1 ? "flag" : "flags"}
            </div>
            {improvedDelta > 0 && (
              <div style={{ marginTop: 4, fontSize: 11.5, color: "var(--ok)", fontWeight: 500 }}>
                ↓ {improvedDelta} pts cleaner than original draft
              </div>
            )}
          </div>
        </div>

        <div className="mini-metrics-row">
          <div className="mini-metric">
            <div className="mini-metric-label">Clichés</div>
            <div className="mini-metric-val">{scan.metrics.clicheCount}</div>
          </div>
          <div className="mini-metric">
            <div className="mini-metric-label">Diversity</div>
            <div className="mini-metric-val">{scan.metrics.lexicalDiversity}%</div>
          </div>
          <div className="mini-metric">
            <div className="mini-metric-label">Concrete</div>
            <div className="mini-metric-val">{scan.metrics.concreteImageryRatio}%</div>
          </div>
        </div>
      </div>

      {/* Scrub Pass Controls */}
      <div className="inspector-block">
        <div className="control-label">
          <span>Scrub Intensity</span>
          <span style={{ color: "var(--accent)", textTransform: "capitalize" }}>
            {config.intensity}
          </span>
        </div>
        <div className="intensity-grid">
          {(["light", "balanced", "deep"] as ScrubIntensity[]).map((level) => (
            <button
              key={level}
              id={`intensity-${level}`}
              type="button"
              className={`intensity-btn ${config.intensity === level ? "active" : ""}`}
              onClick={() => onChangeConfig({ intensity: level })}
            >
              {level === "light" ? "Light" : level === "balanced" ? "Balanced" : "Deep"}
            </button>
          ))}
        </div>

        <div className="control-label">
          <span>Constraint Locks</span>
        </div>
        <div className="toggle-pills">
          <button
            type="button"
            className={`toggle-pill ${config.matchSyllables ? "on" : ""}`}
            onClick={() => onChangeConfig({ matchSyllables: !config.matchSyllables })}
          >
            <span className="pill-dot" />
            <span>Match Syllables</span>
          </button>
          <button
            type="button"
            className={`toggle-pill ${config.keepRhymeScheme ? "on" : ""}`}
            onClick={() => onChangeConfig({ keepRhymeScheme: !config.keepRhymeScheme })}
          >
            <span className="pill-dot" />
            <span>Keep Rhymes</span>
          </button>
          <button
            type="button"
            className={`toggle-pill ${config.preserveStructure ? "on" : ""}`}
            onClick={() => onChangeConfig({ preserveStructure: !config.preserveStructure })}
          >
            <span className="pill-dot" />
            <span>Keep Sections</span>
          </button>
          <button
            id="toggle-radio-clean"
            type="button"
            className={`toggle-pill ${config.radioClean ? "on" : ""}`}
            onClick={() => onChangeConfig({ radioClean: !config.radioClean })}
          >
            <span className="pill-dot" />
            <span>Radio-Clean</span>
          </button>
        </div>
      </div>

      {/* Stanza Rhyme Architecture */}
      {scan.stanzas.length > 0 && (
        <div className="inspector-block">
          <div className="section-kicker" style={{ marginBottom: 8 }}>
            Stanza Architecture
          </div>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {scan.stanzas.map((st) => (
              <button
                key={st.index}
                type="button"
                className="meta-chip"
                onClick={() => onSelectLine(st.startLine)}
                title={`Lines ${st.startLine + 1}–${st.endLine + 1} · Avg ${st.avgSyllables} syl`}
              >
                {st.label}: <strong>{st.rhymeScheme}</strong> · ~{st.avgSyllables}s
              </button>
            ))}
          </div>
        </div>
      )}

      {/* Forensic Diagnostics List */}
      <div className="inspector-block" style={{ borderBottom: "none", flex: 1 }}>
        <div className="control-label">
          <span className="section-kicker">Forensic Flags ({filteredIssues.length})</span>
        </div>

        <div className="filter-chips">
          {CATEGORY_FILTERS.map((cat) => {
            const count =
              cat.id === "all"
                ? scan.issues.length
                : scan.issues.filter((i) => i.category === cat.id).length;
            if (cat.id !== "all" && count === 0) return null;
            return (
              <button
                key={cat.id}
                type="button"
                className={`filter-chip ${filter === cat.id ? "active" : ""}`}
                onClick={() => setFilter(cat.id)}
              >
                {cat.label} ({count})
              </button>
            );
          })}
        </div>

        {filteredIssues.length === 0 ? (
          <div
            style={{
              padding: "22px 12px",
              textAlign: "center",
              color: "var(--text-muted)",
              fontSize: 12.5,
            }}
          >
            <ShieldCheck
              size={22}
              style={{ color: "var(--ok)", marginBottom: 6, display: "inline-block" }}
            />
            <div style={{ color: "var(--text-primary)", fontWeight: 500 }}>
              No flags in this category
            </div>
            <div style={{ marginTop: 3 }}>
              Your lyrics read cleanly without synthetic AI markers.
            </div>
          </div>
        ) : (
          <div className="issues-list">
            {filteredIssues.map((iss) => (
              <button
                key={iss.id}
                type="button"
                className="issue-card"
                onClick={() => onSelectLine(iss.lineIndex)}
              >
                <div className="issue-card-top">
                  <span className="issue-title">{iss.title}</span>
                  <span className="issue-line-tag">L{iss.lineIndex + 1}</span>
                </div>
                <div className="issue-desc">{iss.explanation}</div>
                {iss.suggestion && (
                  <div className="issue-tip">
                    <Sparkles size={10} style={{ display: "inline", marginRight: 4 }} />
                    {iss.suggestion}
                  </div>
                )}
              </button>
            ))}
          </div>
        )}
      </div>
    </aside>
  );
};
