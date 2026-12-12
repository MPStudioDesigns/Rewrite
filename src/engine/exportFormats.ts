import type { ForensicScanResult, SongRecord } from "../types";

export function formatAsPlainText(song: SongRecord): string {
  const header = `${song.title}${song.artist ? ` — ${song.artist}` : ""}\n`;
  return `${header}${"-".repeat(Math.min(48, header.length))}\n\n${song.currentLyrics.trim()}\n`;
}

export function formatAsMarkdown(song: SongRecord, scan: ForensicScanResult): string {
  return [
    `# ${song.title}`,
    song.artist ? `**Artist:** ${song.artist}  ` : "",
    `**Genre:** ${song.genre} · **Status:** ${song.status} · **AI Risk Score:** ${scan.aiRiskScore}/100 (${scan.verdict})`,
    "",
    "---",
    "",
    song.currentLyrics
      .split(/\r?\n/)
      .map((line) => (/^\s*\[.+\]\s*$/.test(line) ? `### ${line.trim()}` : line))
      .join("\n"),
    "",
  ]
    .filter((l) => l !== undefined)
    .join("\n");
}

export function formatAsLrcTemplate(song: SongRecord): string {
  const lines = [
    `[ti:${song.title}]`,
    `[ar:${song.artist || "Unknown Artist"}]`,
    `[by:Rewrite Studio — Scrubbed Lyric Sheet]`,
    "",
  ];
  let sec = 0;
  for (const raw of song.currentLyrics.split(/\r?\n/)) {
    const trimmed = raw.trim();
    if (!trimmed) continue;
    if (/^\[.+\]$/.test(trimmed)) {
      lines.push(`# ${trimmed}`);
      continue;
    }
    const mm = String(Math.floor(sec / 60)).padStart(2, "0");
    const ss = String(sec % 60).padStart(2, "0");
    lines.push(`[${mm}:${ss}.00]${trimmed}`);
    sec += 4;
  }
  return lines.join("\n") + "\n";
}

export function formatAsAuditJson(
  song: SongRecord,
  originalScan: ForensicScanResult,
  currentScan: ForensicScanResult,
  modelUsed: string
): string {
  return JSON.stringify(
    {
      schema: "rewrite-studio/scrub-audit/v1",
      generatedAt: new Date().toISOString(),
      song: {
        id: song.id,
        title: song.title,
        artist: song.artist,
        genre: song.genre,
        status: song.status,
      },
      modelEngine: modelUsed,
      before: {
        aiRiskScore: originalScan.aiRiskScore,
        verdict: originalScan.verdict,
        cliches: originalScan.metrics.clicheCount,
        watermarks: originalScan.metrics.watermarkCount + originalScan.metrics.homoglyphCount,
        artifacts: originalScan.metrics.artifactCount,
        rhymeCrutches: originalScan.metrics.rhymeCrutchCount,
      },
      after: {
        aiRiskScore: currentScan.aiRiskScore,
        humanNaturalnessScore: currentScan.humanNaturalnessScore,
        verdict: currentScan.verdict,
        cliches: currentScan.metrics.clicheCount,
        watermarks: currentScan.metrics.watermarkCount + currentScan.metrics.homoglyphCount,
        artifacts: currentScan.metrics.artifactCount,
        rhymeCrutches: currentScan.metrics.rhymeCrutchCount,
        lexicalDiversityPct: currentScan.metrics.lexicalDiversity,
        concreteImageryPct: currentScan.metrics.concreteImageryRatio,
      },
      lyrics: song.currentLyrics,
    },
    null,
    2
  );
}

export function formatAsPrintableHtmlReport(
  song: SongRecord,
  originalScan: ForensicScanResult,
  currentScan: ForensicScanResult,
  modelUsed: string
): string {
  const esc = (s: string) =>
    s
      .replace(/&/g, "&amp;")
      .replace(/</g, "&lt;")
      .replace(/>/g, "&gt;");

  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8" />
<title>Scrub Audit Report — ${esc(song.title)}</title>
<style>
  body { font-family: -apple-system, BlinkMacSystemFont, "Inter", sans-serif; color: #191817; background: #faf9f6; max-width: 760px; margin: 40px auto; padding: 0 24px 64px; line-height: 1.6; }
  header { border-bottom: 1px solid #e2dfd7; padding-bottom: 18px; margin-bottom: 24px; display: flex; justify-content: space-between; align-items: flex-end; }
  h1 { font-family: Georgia, serif; font-size: 30px; margin: 0 0 4px; font-weight: 500; }
  .meta { font-size: 13px; color: #67635c; }
  .badge { font-size: 12px; font-weight: 600; padding: 4px 10px; border-radius: 999px; background: #e9f3eb; color: #1f5c34; border: 1px solid #c5e0cd; }
  .grid { display: grid; grid-template-columns: repeat(4, 1fr); gap: 12px; margin-bottom: 28px; }
  .stat { background: #fff; border: 1px solid #e6e2d9; border-radius: 10px; padding: 14px; }
  .stat-label { font-size: 11px; text-transform: uppercase; letter-spacing: .06em; color: #7a756d; }
  .stat-val { font-size: 22px; font-weight: 600; margin-top: 4px; }
  .stat-delta { font-size: 12px; color: #2b6e42; }
  pre { font-family: Georgia, serif; font-size: 16px; white-space: pre-wrap; background: #fff; border: 1px solid #e6e2d9; border-radius: 12px; padding: 28px 32px; line-height: 1.8; }
  footer { margin-top: 28px; font-size: 12px; color: #7a756d; border-top: 1px solid #e2dfd7; padding-top: 14px; }
</style>
</head>
<body>
  <header>
    <div>
      <h1>${esc(song.title)}</h1>
      <div class="meta">${esc(song.artist || "Studio Draft")} · ${esc(song.genre)} · Generated ${new Date().toLocaleDateString()}</div>
    </div>
    <span class="badge">${esc(currentScan.verdict)} · ${currentScan.humanNaturalnessScore}% Human</span>
  </header>
  <div class="grid">
    <div class="stat"><div class="stat-label">AI Risk Score</div><div class="stat-val">${currentScan.aiRiskScore}/100</div><div class="stat-delta">Was ${originalScan.aiRiskScore}/100</div></div>
    <div class="stat"><div class="stat-label">AI Clichés</div><div class="stat-val">${currentScan.metrics.clicheCount}</div><div class="stat-delta">Was ${originalScan.metrics.clicheCount}</div></div>
    <div class="stat"><div class="stat-label">Watermarks</div><div class="stat-val">${currentScan.metrics.watermarkCount + currentScan.metrics.homoglyphCount}</div><div class="stat-delta">Was ${originalScan.metrics.watermarkCount + originalScan.metrics.homoglyphCount}</div></div>
    <div class="stat"><div class="stat-label">Lexical Diversity</div><div class="stat-val">${currentScan.metrics.lexicalDiversity}%</div><div class="stat-delta">${currentScan.metrics.wordCount} words</div></div>
  </div>
  <pre>${esc(song.currentLyrics.trim())}</pre>
  <footer>
    Verified locally on-device by <strong>Rewrite Studio</strong> · Engine: ${esc(modelUsed)} · Zero cloud telemetry.
  </footer>
</body>
</html>`;
}
