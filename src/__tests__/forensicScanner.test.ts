import { describe, expect, it } from "vitest";
import { sanitizeLyricsLocal, scanLyricsForensically } from "../engine/forensicScanner";
import { createSampleSongs } from "../engine/sampleSongs";

describe("forensicScanner", () => {
  it("flags AI clichés, rhyme crutches, watermarks, homoglyphs, and Suno tags", () => {
    const dirtyDraft = createSampleSongs()[0].originalLyrics;
    const scan = scanLyricsForensically(dirtyDraft);

    expect(scan.aiRiskScore).toBeGreaterThanOrEqual(75);
    expect(scan.metrics.clicheCount).toBeGreaterThanOrEqual(8);
    expect(scan.metrics.watermarkCount).toBeGreaterThanOrEqual(1);
    expect(scan.metrics.homoglyphCount).toBeGreaterThanOrEqual(1);
    expect(scan.metrics.artifactCount).toBeGreaterThanOrEqual(3);
    expect(scan.metrics.rhymeCrutchCount).toBeGreaterThanOrEqual(2);
  });

  it("scores grounded human lyrics cleanly", () => {
    const cleanRef = createSampleSongs()[2].currentLyrics;
    const scan = scanLyricsForensically(cleanRef);

    expect(scan.aiRiskScore).toBeLessThanOrEqual(20);
    expect(scan.verdict).toBe("Studio Clean");
    expect(scan.metrics.watermarkCount).toBe(0);
    expect(scan.metrics.clicheCount).toBe(0);
  });

  it("strips hidden zero-width characters, homoglyphs, and AI headers cleanly", () => {
    const dirty =
      "Sure! Here are your lyrics:\n**Verse 1:**\nWalking\u200B under n\u0435on lights\u2014cold\n[Chorus: Acoustic Indie]\nHome again";
    const report = sanitizeLyricsLocal(dirty, true, true);

    expect(report.watermarksRemoved).toBe(1);
    expect(report.homoglyphsFixed).toBe(1);
    expect(report.aiHeadersNormalized).toBe(3);
    expect(report.cleanedText).toContain("[Verse 1]");
    expect(report.cleanedText).toContain("[Chorus]");
    expect(report.cleanedText).not.toContain("\u200B");
    expect(report.cleanedText).not.toContain("\u0435");
    expect(report.cleanedText).not.toContain("Acoustic Indie");
  });

  it("flags profanity for radio-clean review and respects custom banned words", () => {
    const text = "[Verse 1]\nThis damn engine broke down in the neon haze";
    const scan = scanLyricsForensically(text, {
      customBannedWords: ["haze"],
      checkProfanity: true,
    });
    expect(scan.metrics.profanityCount).toBe(1);
    expect(scan.issues.some((i) => i.matchedText.toLowerCase() === "haze")).toBe(true);
  });
});
