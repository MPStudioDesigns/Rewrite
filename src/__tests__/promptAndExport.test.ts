import { describe, expect, it } from "vitest";
import {
  formatAsAuditJson,
  formatAsLrcTemplate,
  formatAsMarkdown,
  formatAsPrintableHtmlReport,
} from "../engine/exportFormats";
import { scanLyricsForensically } from "../engine/forensicScanner";
import {
  buildFullScrubPrompts,
  parseLineAlternativesJson,
  runDeterministicQuickScrub,
} from "../engine/promptBuilder";
import { createSampleSongs } from "../engine/sampleSongs";
import type { ScrubConfig } from "../types";

const BASE_CONFIG: ScrubConfig = {
  intensity: "balanced",
  genre: "Indie / Folk",
  preserveStructure: true,
  matchSyllables: true,
  keepRhymeScheme: true,
  radioClean: true,
  stripStyleTags: true,
  normalizePunctuation: true,
  voiceNotes: "Keep phrasing understated and grounded.",
  bannedWords: ["neon", "tapestry"],
  lockedLines: [1],
};

describe("promptBuilder & exportFormats", () => {
  it("builds structured songwriter scrub prompts respecting locked lines and radio-clean mode", () => {
    const song = createSampleSongs()[0];
    const scan = scanLyricsForensically(song.originalLyrics);
    const { systemPrompt, userPrompt } = buildFullScrubPrompts(
      song.originalLyrics,
      scan,
      BASE_CONFIG
    );

    expect(systemPrompt).toContain("RADIO-CLEAN MODE ENABLED");
    expect(systemPrompt).toContain("Match each line's syllable count");
    expect(userPrompt).toContain("LOCKED LINES");
    expect(userPrompt).toContain("FORENSIC SCANNER FLAGS");
  });

  it("parses JSON line alternatives even when wrapped in markdown fences", () => {
    const raw =
      '```json\n[{"style":"Concrete & Grounded","text":"Porch lamp buzzing over wet gravel","rationale":"Replaces neon cliché"}]\n```';
    const parsed = parseLineAlternativesJson(raw);
    expect(parsed).toHaveLength(1);
    expect(parsed[0].text).toBe("Porch lamp buzzing over wet gravel");
    expect(parsed[0].syllables).toBeGreaterThan(0);
  });

  it("runs deterministic offline quick-scrub and dramatically lowers AI risk", () => {
    const song = createSampleSongs()[0];
    const before = scanLyricsForensically(song.originalLyrics);
    const scrubbed = runDeterministicQuickScrub(song.originalLyrics, BASE_CONFIG);
    const after = scanLyricsForensically(scrubbed);

    expect(after.aiRiskScore).toBeLessThan(before.aiRiskScore);
    expect(after.metrics.watermarkCount).toBe(0);
    expect(after.metrics.homoglyphCount).toBe(0);
  });

  it("generates valid LRC, Markdown, JSON certificate, and HTML audit report", () => {
    const song = createSampleSongs()[2];
    const scan = scanLyricsForensically(song.currentLyrics);

    expect(formatAsLrcTemplate(song)).toContain("[00:00.00]");
    expect(formatAsMarkdown(song, scan)).toContain(`# ${song.title}`);

    const cert = JSON.parse(formatAsAuditJson(song, scan, scan, "Qwen3 8B Lyricist"));
    expect(cert.schema).toBe("rewrite-studio/scrub-audit/v1");
    expect(cert.after.watermarks).toBe(0);

    const html = formatAsPrintableHtmlReport(song, scan, scan, "Qwen3 8B Lyricist");
    expect(html).toContain("<!doctype html>");
    expect(html).toContain("Fourth &amp; Pine (Scrubbed Example)");
  });
});
