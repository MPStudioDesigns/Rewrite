import {
  ABSTRACT_NOUNS,
  AI_CLICHE_PHRASES,
  AI_RHYME_CRUTCHES,
  AI_VOCAB_TELLS,
  CONCRETE_ANCHORS,
  PROFANITY_RULES,
} from "./cliches";
import {
  computeRhymeKey,
  countLineSyllables,
  detectStanzaRhymeLabels,
  getLastLyricWord,
  parseSectionHeader,
} from "./syllables";
import type {
  AnalyzedLine,
  CategoryScore,
  ForensicScanResult,
  SanitizeReport,
  ScrubIssue,
  StanzaSummary,
} from "../types";

const INVISIBLE_WATERMARK_RE =
  /[\u00AD\u034F\u061C\u180E\u200B-\u200F\u202A-\u202E\u2060-\u206F\uFEFF\u00A0\u2000-\u200A\u202F\u205F\u3000]/g;

const HOMOGLYPH_MAP: Record<string, string> = {
  "\u0430": "a",
  "\u0410": "A",
  "\u0435": "e",
  "\u0415": "E",
  "\u043E": "o",
  "\u041E": "O",
  "\u0440": "p",
  "\u0420": "P",
  "\u0441": "c",
  "\u0421": "C",
  "\u0443": "y",
  "\u0445": "x",
  "\u0425": "X",
  "\u0456": "i",
  "\u0406": "I",
  "\u03BF": "o",
  "\u03B1": "a",
};

const AI_CHATTER_RE =
  /^\s*(sure!?|here(?:'s| is| are) (?:a |the |your )?(?:revised |rewritten |new )?lyrics|certainly!?|of course!?|let me know if you(?:'d| would) like|hope you (?:like|enjoy) these lyrics).*$/i;

const MARKDOWN_SECTION_RE =
  /^\s*\*{1,2}\s*\[?\s*(intro|verse(?:\s*\d+)?|pre-?chorus|chorus(?:\s*\d+)?|post-?chorus|bridge|hook|outro|refrain|interlude)\s*\]?\s*:?\s*\*{1,2}\s*$/i;

const SUNO_VERBOSE_TAG_RE =
  /^\s*\[\s*(intro|verse(?:\s*\d+)?|pre-?chorus|chorus(?:\s*\d+)?|post-?chorus|bridge|hook|outro|refrain|interlude)\s*[:\-|]\s*[^\]]+\]\s*$/i;

export interface ScanOptions {
  customBannedWords?: string[];
  checkProfanity?: boolean;
}

/**
 * Deterministic instant client-side sanitizer mirroring the Rust backend scanner.rs
 * so live scrubbing works smoothly in both Tauri desktop and browser preview modes.
 */
export function sanitizeLyricsLocal(
  input: string,
  stripStyleTags = true,
  normalizeSmartPunctuation = true
): SanitizeReport {
  let watermarksRemoved = 0;
  let homoglyphsFixed = 0;
  let aiHeadersNormalized = 0;
  let smartPunctuationNormalized = 0;

  let stage1 = "";
  for (const ch of input) {
    const code = ch.codePointAt(0) ?? 0;
    const isInvisible =
      code === 0x00ad ||
      code === 0x034f ||
      code === 0x061c ||
      code === 0x180e ||
      (code >= 0x200b && code <= 0x200f) ||
      (code >= 0x202a && code <= 0x202e) ||
      (code >= 0x2060 && code <= 0x206f) ||
      code === 0xfeff ||
      (code >= 0xe0000 && code <= 0xe007f);

    if (isInvisible) {
      watermarksRemoved++;
      continue;
    }

    if (
      code === 0x00a0 ||
      (code >= 0x2000 && code <= 0x200a) ||
      code === 0x202f ||
      code === 0x205f ||
      code === 0x3000
    ) {
      watermarksRemoved++;
      stage1 += " ";
      continue;
    }

    if (HOMOGLYPH_MAP[ch]) {
      homoglyphsFixed++;
      stage1 += HOMOGLYPH_MAP[ch];
      continue;
    }

    if (normalizeSmartPunctuation) {
      if (ch === "\u2018" || ch === "\u2019" || ch === "\u2032") {
        smartPunctuationNormalized++;
        stage1 += "'";
        continue;
      }
      if (ch === "\u201C" || ch === "\u201D" || ch === "\u2033") {
        smartPunctuationNormalized++;
        stage1 += '"';
        continue;
      }
      if (ch === "\u2014" || ch === "\u2013") {
        smartPunctuationNormalized++;
        stage1 += " - ";
        continue;
      }
      if (ch === "\u2026") {
        smartPunctuationNormalized++;
        stage1 += "...";
        continue;
      }
    }

    stage1 += ch;
  }

  const outLines: string[] = [];
  for (const rawLine of stage1.split(/\r?\n/)) {
    const trimmed = rawLine.trim();
    if (AI_CHATTER_RE.test(trimmed)) {
      aiHeadersNormalized++;
      continue;
    }
    const mdMatch = trimmed.match(MARKDOWN_SECTION_RE);
    if (mdMatch) {
      aiHeadersNormalized++;
      outLines.push(`[${titleCaseSection(mdMatch[1])}]`);
      continue;
    }
    if (stripStyleTags) {
      const sunoMatch = trimmed.match(SUNO_VERBOSE_TAG_RE);
      if (sunoMatch) {
        aiHeadersNormalized++;
        outLines.push(`[${titleCaseSection(sunoMatch[1])}]`);
        continue;
      }
    }
    outLines.push(rawLine.replace(/\s+$/g, "").replace(/ {2,}- {2,}/g, " - "));
  }

  while (outLines.length > 0 && outLines[0].trim() === "") outLines.shift();
  while (outLines.length > 0 && outLines[outLines.length - 1].trim() === "") outLines.pop();

  return {
    cleanedText: outLines.join("\n"),
    totalRemoved:
      watermarksRemoved + homoglyphsFixed + aiHeadersNormalized + smartPunctuationNormalized,
    watermarksRemoved,
    homoglyphsFixed,
    aiHeadersNormalized,
    smartPunctuationNormalized,
  };
}

function titleCaseSection(raw: string): string {
  return raw
    .trim()
    .split(/\s+/)
    .map((part) =>
      part
        .split("-")
        .map((sub) => (sub ? sub[0].toUpperCase() + sub.slice(1).toLowerCase() : ""))
        .join("-")
    )
    .join(" ");
}

/**
 * Full 6-layer deterministic forensic scan of song lyrics.
 * Runs in < 3ms per full song so songwriters get real-time studio feedback while typing.
 */
export function scanLyricsForensically(
  text: string,
  options: ScanOptions = {}
): ForensicScanResult {
  const customBanned = (options.customBannedWords || [])
    .map((w) => w.trim().toLowerCase())
    .filter((w) => w.length >= 2);
  const checkProfanity = options.checkProfanity ?? true;

  const rawLines = text.split(/\r?\n/);
  const issues: ScrubIssue[] = [];
  let issueSeq = 0;
  const nextId = () => `iss-${++issueSeq}`;

  let watermarkCount = 0;
  let homoglyphCount = 0;
  let artifactCount = 0;
  let clicheCount = 0;
  let rhymeCrutchCount = 0;
  let profanityCount = 0;
  let cadenceIssueCount = 0;
  let duplicateLineCount = 0;

  let totalWords = 0;
  const allWordSet = new Set<string>();
  let abstractHits = 0;
  let concreteHits = 0;

  // Build base line structures
  const lines: AnalyzedLine[] = rawLines.map((lineText, idx) => {
    const trimmed = lineText.trim();
    const isBlank = trimmed.length === 0;
    const sectionName = parseSectionHeader(lineText);
    const isSectionHeader = sectionName !== null;
    const words = isBlank || isSectionHeader ? [] : trimmed.match(/[A-Za-z']+/g) || [];
    const syllables = isBlank || isSectionHeader ? 0 : countLineSyllables(lineText);
    const lastWord = isBlank || isSectionHeader ? null : getLastLyricWord(lineText);
    const rhymeKey = computeRhymeKey(lastWord);

    if (!isBlank && !isSectionHeader) {
      totalWords += words.length;
      for (const w of words) {
        const lower = w.toLowerCase().replace(/^'+|'+$/g, "");
        if (lower.length > 1) {
          allWordSet.add(lower);
          if (ABSTRACT_NOUNS.has(lower)) abstractHits++;
          if (CONCRETE_ANCHORS.has(lower)) concreteHits++;
        }
      }
    }

    return {
      lineIndex: idx,
      text: lineText,
      isBlank,
      isSectionHeader,
      sectionName,
      syllables,
      wordCount: words.length,
      rhymeKey,
      rhymeLabel: null,
      issues: [],
    };
  });

  const pushIssue = (issue: Omit<ScrubIssue, "id">) => {
    const full: ScrubIssue = { ...issue, id: nextId() };
    issues.push(full);
    lines[issue.lineIndex]?.issues.push(full);
  };

  // Pass 1: Line-by-line watermarks, homoglyphs, artifacts, clichés, banned words, profanity
  const normalizedLineHistory = new Map<string, { firstIdx: number; section: string }>();
  let currentSection = "Opening";

  for (const line of lines) {
    const raw = line.text;
    const trimmed = raw.trim();

    if (line.isSectionHeader && line.sectionName) {
      currentSection = line.sectionName;
      if (MARKDOWN_SECTION_RE.test(trimmed)) {
        artifactCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: 0,
          endCol: raw.length,
          matchedText: trimmed,
          category: "artifact",
          severity: "warning",
          title: "Markdown AI header wrapper",
          explanation: "LLMs often wrap section labels in **bold** markdown instead of clean [Bracket] studio markers.",
          suggestion: "Use Instant Scrub Artifacts to normalize to clean [Section] headers.",
        });
      } else if (SUNO_VERBOSE_TAG_RE.test(trimmed)) {
        artifactCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: 0,
          endCol: raw.length,
          matchedText: trimmed,
          category: "artifact",
          severity: "warning",
          title: "AI generator production tag",
          explanation: "Verbose Suno/Udio prompt instructions inside section brackets reveal AI-generated origin.",
          suggestion: "Strip prompt metadata to leave a clean section marker.",
        });
      }
    }

    if (AI_CHATTER_RE.test(trimmed)) {
      artifactCount++;
      pushIssue({
        lineIndex: line.lineIndex,
        startCol: 0,
        endCol: raw.length,
        matchedText: trimmed,
        category: "artifact",
        severity: "critical",
        title: "AI assistant conversational preamble",
        explanation: "Chat assistant intro/outro text was pasted along with the lyrics.",
        suggestion: "Remove this line completely.",
      });
    }

    // Invisible Unicode watermarks & exotic whitespace
    INVISIBLE_WATERMARK_RE.lastIndex = 0;
    let wmMatch: RegExpExecArray | null;
    while ((wmMatch = INVISIBLE_WATERMARK_RE.exec(raw)) !== null) {
      watermarkCount++;
      const cp = (wmMatch[0].codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
      pushIssue({
        lineIndex: line.lineIndex,
        startCol: wmMatch.index,
        endCol: wmMatch.index + wmMatch[0].length,
        matchedText: `U+${cp}`,
        category: "watermark",
        severity: "critical",
        title: `Hidden Unicode watermark (U+${cp})`,
        explanation:
          "Zero-width or exotic Unicode characters can act as invisible AI text watermarks and break lyric distribution parsers.",
        suggestion: "Click 'Scrub Artifacts' to strip all invisible characters immediately.",
      });
    }

    // Homoglyph detection
    for (let ci = 0; ci < raw.length; ci++) {
      const ch = raw[ci];
      if (HOMOGLYPH_MAP[ch]) {
        homoglyphCount++;
        const cp = (ch.codePointAt(0) ?? 0).toString(16).toUpperCase().padStart(4, "0");
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: ci,
          endCol: ci + 1,
          matchedText: ch,
          category: "watermark",
          severity: "critical",
          title: `Unicode homoglyph spoofing (U+${cp})`,
          explanation: `Non-Latin lookalike character disguised as '${HOMOGLYPH_MAP[ch]}' — often used in text watermarking or messy copy-pastes.`,
          suggestion: `Replace with standard ASCII '${HOMOGLYPH_MAP[ch]}'.`,
        });
      }
    }

    // Smart em-dash AI punctuation overuse on lyric lines
    if (!line.isBlank && !line.isSectionHeader && /[\u2014]/.test(raw)) {
      artifactCount++;
      const dashIdx = raw.indexOf("\u2014");
      pushIssue({
        lineIndex: line.lineIndex,
        startCol: dashIdx,
        endCol: dashIdx + 1,
        matchedText: "—",
        category: "artifact",
        severity: "info",
        title: "LLM typographic em-dash",
        explanation: "Frequent em-dashes (—) are a well-known stylistic tell in ChatGPT/Claude lyric drafts.",
        suggestion: "Break into natural breath punctuation or two shorter vocal phrases.",
      });
    }

    if (line.isBlank || line.isSectionHeader) continue;

    // Duplicate non-chorus lyric line check (originality / AI repetition tell)
    const normLine = trimmed.toLowerCase().replace(/[^a-z0-9\s]/g, "").replace(/\s+/g, " ");
    const isChorusLike = /chorus|hook|refrain|outro/i.test(currentSection);
    if (normLine.length > 14 && !isChorusLike) {
      const prev = normalizedLineHistory.get(normLine);
      if (prev && !/chorus|hook|refrain/i.test(prev.section)) {
        duplicateLineCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: 0,
          endCol: raw.length,
          matchedText: trimmed,
          category: "originality",
          severity: "warning",
          title: "Recycled verse line",
          explanation: `Repeats line ${prev.firstIdx + 1} outside of a chorus/hook — AI lyric generators frequently recycle earlier verse phrasing.`,
          suggestion: "Write a fresh narrative development for this verse.",
        });
      } else if (!prev) {
        normalizedLineHistory.set(normLine, { firstIdx: line.lineIndex, section: currentSection });
      }
    }

    const lowerLine = raw.toLowerCase();
    const matchedSpans: Array<[number, number]> = [];
    const overlaps = (s: number, e: number) =>
      matchedSpans.some(([ms, me]) => s < me && e > ms);

    // Multi-word AI cliché phrases
    for (const rule of AI_CLICHE_PHRASES) {
      const escaped = escapeRegex(rule.phrase);
      const re = new RegExp(`\\b${escaped}\\b`, "gi");
      let m: RegExpExecArray | null;
      while ((m = re.exec(lowerLine)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (overlaps(start, end)) continue;
        matchedSpans.push([start, end]);
        clicheCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: start,
          endCol: end,
          matchedText: raw.slice(start, end),
          category: "cliche",
          severity: rule.weight >= 3 ? "critical" : "warning",
          title: `AI lyric cliché: "${raw.slice(start, end)}"`,
          explanation: rule.note,
          suggestion: rule.hint,
        });
      }
    }

    // Custom user banned phrases/words
    for (const banned of customBanned) {
      const escaped = escapeRegex(banned);
      const re = new RegExp(`\\b${escaped}\\b`, "gi");
      let m: RegExpExecArray | null;
      while ((m = re.exec(lowerLine)) !== null) {
        const start = m.index;
        const end = start + m[0].length;
        if (overlaps(start, end)) continue;
        matchedSpans.push([start, end]);
        clicheCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: start,
          endCol: end,
          matchedText: raw.slice(start, end),
          category: "cliche",
          severity: "warning",
          title: `Custom banned phrase: "${raw.slice(start, end)}"`,
          explanation: "Matches your personal Studio Banned Words list in Settings.",
          suggestion: "Rewrite this line using fresh, concrete vocabulary.",
        });
      }
    }

    // Single-word AI vocabulary tells + Profanity check
    const wordRe = /\b[A-Za-z']+\b/g;
    let wm: RegExpExecArray | null;
    while ((wm = wordRe.exec(raw)) !== null) {
      const wordRaw = wm[0];
      const wordLower = wordRaw.toLowerCase();
      const start = wm.index;
      const end = start + wordRaw.length;

      if (!overlaps(start, end) && AI_VOCAB_TELLS[wordLower]) {
        const tell = AI_VOCAB_TELLS[wordLower];
        matchedSpans.push([start, end]);
        clicheCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: start,
          endCol: end,
          matchedText: wordRaw,
          category: "cliche",
          severity: tell.weight >= 3 ? "warning" : "info",
          title: `High-frequency AI word: "${wordRaw}"`,
          explanation: "Statistically over-represented in LLM-generated lyrics compared to human catalogues.",
          suggestion: tell.hint,
        });
      }

      if (checkProfanity && PROFANITY_RULES[wordLower]) {
        const pr = PROFANITY_RULES[wordLower];
        profanityCount++;
        pushIssue({
          lineIndex: line.lineIndex,
          startCol: start,
          endCol: end,
          matchedText: wordRaw,
          category: "profanity",
          severity: pr.severity,
          title: `Explicit language: "${wordRaw}"`,
          explanation: "Flagged for Radio-Clean / broadcast-safe lyric review.",
          suggestion: `Consider rhyme-friendly clean options like: ${pr.cleanAlt}.`,
        });
      }
    }
  }

  // Pass 2: Stanza grouping, rhyme schemes, AI rhyme crutches, and robotic meter checks
  const stanzas: StanzaSummary[] = [];
  let stanzaLines: AnalyzedLine[] = [];
  let stanzaLabel = "Verse";

  const flushStanza = () => {
    if (stanzaLines.length === 0) return;

    const rhymeKeys = stanzaLines.map((l) => l.rhymeKey);
    const { labels, scheme } = detectStanzaRhymeLabels(rhymeKeys);
    stanzaLines.forEach((l, i) => {
      l.rhymeLabel = labels[i];
    });

    const sylls = stanzaLines.map((l) => l.syllables).filter((n) => n > 0);
    const avgSyllables =
      sylls.length > 0 ? Math.round((sylls.reduce((a, b) => a + b, 0) / sylls.length) * 10) / 10 : 0;
    const minS = sylls.length > 0 ? Math.min(...sylls) : 0;
    const maxS = sylls.length > 0 ? Math.max(...sylls) : 0;
    const spread = maxS - minS;

    stanzas.push({
      index: stanzas.length,
      label: stanzaLabel,
      startLine: stanzaLines[0].lineIndex,
      endLine: stanzaLines[stanzaLines.length - 1].lineIndex,
      rhymeScheme: scheme,
      avgSyllables,
      syllableSpread: spread,
      lineCount: stanzaLines.length,
    });

    // Detect AI cliché end-rhyme pairs within stanza (window of 3 lines)
    const endWords = stanzaLines.map((l) => getLastLyricWord(l.text));
    const flaggedPairsInStanza = new Set<string>();
    for (let i = 0; i < stanzaLines.length; i++) {
      const w1 = endWords[i];
      if (!w1) continue;
      for (let j = i + 1; j < Math.min(stanzaLines.length, i + 4); j++) {
        const w2 = endWords[j];
        if (!w2 || w1 === w2) continue;
        const pairMatch = AI_RHYME_CRUTCHES.find(
          ([a, b]) => (w1 === a && w2 === b) || (w1 === b && w2 === a)
        );
        if (pairMatch) {
          const pairKey = [w1, w2].sort().join("|");
          if (flaggedPairsInStanza.has(pairKey)) continue;
          flaggedPairsInStanza.add(pairKey);
          rhymeCrutchCount++;
          const targetLine = stanzaLines[j];
          const col = Math.max(0, targetLine.text.toLowerCase().lastIndexOf(w2));
          pushIssue({
            lineIndex: targetLine.lineIndex,
            startCol: col,
            endCol: Math.min(targetLine.text.length, col + w2.length),
            matchedText: targetLine.text.slice(col, col + w2.length),
            category: "rhyme_crutch",
            severity: "warning",
            title: `Predictable AI rhyme pair: "${w1}" / "${w2}"`,
            explanation: `The "${w1} / ${w2}" rhyme coupling is heavily overused by AI songwriters.`,
            suggestion: "Try a slant rhyme or pivot the end word to an unexpected concrete image.",
          });
        }
      }
    }

    // Robotic meter monotony check (4+ consecutive lines with exact same syllable count)
    if (stanzaLines.length >= 4 && spread === 0 && avgSyllables >= 6) {
      cadenceIssueCount++;
      const midLine = stanzaLines[Math.floor(stanzaLines.length / 2)];
      pushIssue({
        lineIndex: midLine.lineIndex,
        startCol: 0,
        endCol: midLine.text.length,
        matchedText: midLine.text,
        category: "cadence",
        severity: "info",
        title: `Robotic cadence uniformity (${avgSyllables} syllables × ${stanzaLines.length} lines)`,
        explanation:
          "Every line in this stanza has the exact same syllable count — human vocalists naturally vary phrasing by ±1–2 syllables for groove and breath.",
        suggestion: "Vary one line's pickup beat or let a phrase spill gently across the bar.",
      });
    }

    // Singability break check (single line > +5 syllables beyond stanza median)
    if (sylls.length >= 3) {
      const sorted = [...sylls].sort((a, b) => a - b);
      const median = sorted[Math.floor(sorted.length / 2)];
      for (const l of stanzaLines) {
        if (l.syllables >= median + 6) {
          cadenceIssueCount++;
          pushIssue({
            lineIndex: l.lineIndex,
            startCol: 0,
            endCol: l.text.length,
            matchedText: l.text,
            category: "cadence",
            severity: "warning",
            title: `Singability / meter spike (${l.syllables} syl vs ~${median} avg)`,
            explanation:
              "This line packs significantly more syllables than neighboring lines, which can rush the vocal delivery.",
            suggestion: "Trim filler words or split into an internal pause.",
          });
        }
      }
    }

    stanzaLines = [];
  };

  for (const line of lines) {
    if (line.isSectionHeader) {
      flushStanza();
      stanzaLabel = line.sectionName || "Section";
    } else if (line.isBlank) {
      flushStanza();
    } else {
      stanzaLines.push(line);
    }
  }
  flushStanza();

  // Compute lexical diversity & concrete imagery ratio
  const lyricLines = lines.filter((l) => !l.isBlank && !l.isSectionHeader).length;
  const lexicalDiversity =
    totalWords > 0 ? Math.min(100, Math.round((allWordSet.size / totalWords) * 100)) : 100;
  const totalImagery = abstractHits + concreteHits;
  const concreteImageryRatio =
    totalImagery > 0 ? Math.round((concreteHits / totalImagery) * 100) : 65;

  // Abstractness penalty if song is heavy on abstractions with almost no concrete anchors
  let abstractPenalty = 0;
  if (lyricLines >= 6 && abstractHits >= 4 && concreteImageryRatio < 30) {
    abstractPenalty = 10;
  }

  // Weighted AI Risk Score (0..100)
  const clichePoints = Math.min(42, clicheCount * 6.5);
  const rhymePoints = Math.min(18, rhymeCrutchCount * 6);
  const watermarkPoints = Math.min(20, (watermarkCount + homoglyphCount) * 8);
  const artifactPoints = Math.min(14, artifactCount * 4.5);
  const cadencePoints = Math.min(10, cadenceIssueCount * 4);
  const originalityPoints = Math.min(16, duplicateLineCount * 6 + abstractPenalty);

  const rawRisk =
    lyricLines === 0
      ? 0
      : Math.round(
          Math.min(
            100,
            clichePoints +
              rhymePoints +
              watermarkPoints +
              artifactPoints +
              cadencePoints +
              originalityPoints
          )
        );

  const humanNaturalnessScore = Math.max(0, 100 - rawRisk);
  const verdict: ForensicScanResult["verdict"] =
    rawRisk <= 18
      ? "Studio Clean"
      : rawRisk <= 40
      ? "Minor AI Tells"
      : rawRisk <= 68
      ? "Needs Scrubbing"
      : "High AI Fingerprint";

  const categoryBreakdown: CategoryScore[] = [
    {
      category: "cliche",
      label: "AI Clichés & Tropes",
      count: clicheCount,
      riskPoints: Math.round(clichePoints),
    },
    {
      category: "rhyme_crutch",
      label: "Rhyme Crutches",
      count: rhymeCrutchCount,
      riskPoints: Math.round(rhymePoints),
    },
    {
      category: "watermark",
      label: "Watermarks & Unicode",
      count: watermarkCount + homoglyphCount,
      riskPoints: Math.round(watermarkPoints),
    },
    {
      category: "artifact",
      label: "AI Tags & Formatting",
      count: artifactCount,
      riskPoints: Math.round(artifactPoints),
    },
    {
      category: "cadence",
      label: "Meter & Cadence",
      count: cadenceIssueCount,
      riskPoints: Math.round(cadencePoints),
    },
    {
      category: "originality",
      label: "Originality & Depth",
      count: duplicateLineCount + (abstractPenalty > 0 ? 1 : 0),
      riskPoints: Math.round(originalityPoints),
    },
  ];

  if (checkProfanity) {
    categoryBreakdown.push({
      category: "profanity",
      label: "Explicit / Radio-Clean",
      count: profanityCount,
      riskPoints: 0,
    });
  }

  return {
    aiRiskScore: rawRisk,
    humanNaturalnessScore,
    verdict,
    lines,
    stanzas,
    issues,
    categoryBreakdown,
    metrics: {
      totalLines: lines.length,
      lyricLines,
      wordCount: totalWords,
      uniqueWords: allWordSet.size,
      lexicalDiversity,
      concreteImageryRatio,
      watermarkCount,
      homoglyphCount,
      artifactCount,
      clicheCount,
      rhymeCrutchCount,
      profanityCount,
      cadenceIssueCount,
      duplicateLineCount,
    },
  };
}

function escapeRegex(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}
