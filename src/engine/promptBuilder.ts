import { GENRE_PROFILES } from "./cliches";
import { sanitizeLyricsLocal } from "./forensicScanner";
import { countLineSyllables } from "./syllables";
import type { ForensicScanResult, LineAlternative, ScrubConfig } from "../types";

export function buildFullScrubPrompts(
  lyrics: string,
  scan: ForensicScanResult,
  config: ScrubConfig
): { systemPrompt: string; userPrompt: string } {
  const genreProfile =
    GENRE_PROFILES.find((g) => g.id === config.genre) || GENRE_PROFILES[0];

  const intensityInstructions: Record<ScrubConfig["intensity"], string> = {
    light:
      "LIGHT POLISH PASS: Keep roughly 75–85% of the songwriter's lines and core melody intact. Surgically replace flagged AI clichés, robotic phrasing, and cliché rhyme pairs with grounded, human wording while preserving original meaning.",
    balanced:
      "BALANCED HUMANIZE PASS: Thoroughly rewrite cliché lines, abstract filler, and predictable rhymes so the song reads 100% written by an experienced human lyricist. Keep the song's emotional story, hook energy, and structural flow.",
    deep:
      "DEEP STUDIO REIMAGINING: Keep the core theme, emotional arc, and section blueprint, but completely reinvent stale metaphors and generic lines using fresh, cinematic, hyper-specific everyday imagery. Make every verse feel lived-in and original.",
  };

  const lockedSection =
    config.lockedLines.length > 0
      ? `\nLOCKED LINES (MUST BE KEPT 100% VERBATIM AT THEIR EXACT POSITION):\n${config.lockedLines
          .map((idx) => {
            const txt = lyrics.split(/\r?\n/)[idx];
            return txt !== undefined ? `- Line ${idx + 1}: "${txt}"` : null;
          })
          .filter(Boolean)
          .join("\n")}`
      : "";

  const flaggedSummary = scan.issues
    .filter((i) => i.category === "cliche" || i.category === "rhyme_crutch" || i.category === "profanity")
    .slice(0, 18)
    .map(
      (i) =>
        `- Line ${i.lineIndex + 1} (${i.category}): "${i.matchedText}" → ${i.suggestion || i.explanation}`
    )
    .join("\n");

  const bannedBlock =
    config.bannedWords.length > 0
      ? `NEVER USE ANY OF THESE BANNED WORDS/PHRASES: ${config.bannedWords.join(", ")}, neon lights, shadows dance, whispers in the wind, tapestry, symphony, labyrinth, ethereal, shattered glass, echoes of the past, rising from the ashes, city sleeps.`
      : `NEVER USE ANY AI CLICHÉS SUCH AS: neon lights, shadows dance, whispers in the wind, tapestry, symphony, labyrinth, ethereal, shattered glass, echoes of the past, rising from the ashes, city sleeps, velvet night, stars align.`;

  const systemPrompt = [
    "You are an elite, Grammy-caliber human songwriter and lyric doctor working privately inside Rewrite Studio.",
    "Your mission is to scrub every trace of synthetic AI writing from the user's lyrics while making them sound authentically human, singable, emotionally grounded, and original.",
    "",
    "STRICT OUTPUT RULES:",
    "1. Return ONLY the rewritten song lyrics. No intro chatter, no explanations, no markdown code fences, no bullet notes.",
    config.preserveStructure
      ? "2. Preserve every section marker ([Verse 1], [Chorus], [Bridge], etc.) and stanza line count."
      : "2. Keep clean [Section] headers ([Verse 1], [Chorus], etc.) and cohesive song structure.",
    config.matchSyllables
      ? "3. Match each line's syllable count within ±1 syllable so it sings effortlessly over the original vocal melody."
      : "3. Prioritize natural vocal groove and breathability over rigid mechanical meter.",
    config.keepRhymeScheme
      ? "4. Preserve the song's rhyme scheme using fresh, unexpected rhymes or tasteful slant rhymes (avoid tired fire/desire, night/light, pain/rain pairs)."
      : "4. Use natural, modern slant rhymes and organic phrasing.",
    config.radioClean
      ? "5. RADIO-CLEAN MODE ENABLED: Replace any profanity or explicit words with clever, authentic, broadcast-safe lyric alternatives that fit the rhyme and rhythm (never use asterisks or [bleep])."
      : "5. Keep emotional honesty and natural voice appropriate to the genre.",
    "6. Show concrete sensory details (places, objects, weather, physical actions) instead of abstract AI nouns (destiny, void, eternity, shadows, silence).",
    "7. Never use typographic em-dashes (—) or ornate literary words people don't actually sing.",
    bannedBlock,
  ].join("\n");

  const userPrompt = [
    `GENRE & VOICE DIRECTION: ${genreProfile.label} — ${genreProfile.guidance}`,
    config.voiceNotes.trim() ? `ARTIST VOICE NOTES: ${config.voiceNotes.trim()}` : "",
    "",
    intensityInstructions[config.intensity],
    lockedSection,
    flaggedSummary
      ? `\nFORENSIC SCANNER FLAGS TO ELIMINATE:\n${flaggedSummary}`
      : "",
    "",
    "ORIGINAL LYRICS TO SCRUB:",
    lyrics,
  ]
    .filter((part) => part !== undefined && part !== "")
    .join("\n");

  return { systemPrompt, userPrompt };
}

export function buildLineAlternativesPrompt(
  fullLyrics: string,
  lineIndex: number,
  config: ScrubConfig
): { systemPrompt: string; userPrompt: string } {
  const lines = fullLyrics.split(/\r?\n/);
  const target = lines[lineIndex] ?? "";
  const prevLine = lines[lineIndex - 1] ?? "";
  const nextLine = lines[lineIndex + 1] ?? "";
  const targetSyllables = countLineSyllables(target);
  const genreProfile =
    GENRE_PROFILES.find((g) => g.id === config.genre) || GENRE_PROFILES[0];

  const systemPrompt = [
    "You are an expert human songwriter offering 3 sharp, non-cliché lyric replacements for a single line.",
    "Respond ONLY with valid JSON array containing exactly 3 objects with keys: style, text, rationale.",
    'Example: [{"style":"Concrete & Grounded","text":"...","rationale":"..."},{"style":"Subtle & Poetic","text":"...","rationale":"..."},{"style":"Conversational Hook","text":"...","rationale":"..."}]',
    "Do not include markdown fences or extra text outside the JSON array.",
    "Avoid all AI clichés (neon, shadows, echoes, whispers, tapestry, symphony, shattered glass, fire/desire).",
    config.radioClean ? "All 3 options must be 100% radio-clean / profanity-free." : "",
  ]
    .filter(Boolean)
    .join("\n");

  const userPrompt = [
    `Genre: ${genreProfile.label} (${genreProfile.guidance})`,
    `Target syllable count: around ${targetSyllables} syllables (±1).`,
    prevLine ? `Previous line: "${prevLine}"` : "",
    `Line to replace (Line ${lineIndex + 1}): "${target}"`,
    nextLine ? `Next line: "${nextLine}"` : "",
    config.bannedWords.length > 0
      ? `Avoid banned words: ${config.bannedWords.join(", ")}`
      : "",
    "",
    "Generate 3 distinct, authentically human alternatives that fit seamlessly between the surrounding lines:",
    "1) Concrete & Grounded (tactile real-world imagery)",
    "2) Subtle & Poetic (understated emotional subtext)",
    "3) Conversational Hook (natural spoken-sung rhythm)",
  ]
    .filter(Boolean)
    .join("\n");

  return { systemPrompt, userPrompt };
}

export function parseLineAlternativesJson(raw: string): LineAlternative[] {
  const cleaned = raw
    .trim()
    .replace(/^```json\s*/i, "")
    .replace(/^```\s*/i, "")
    .replace(/```\s*$/, "")
    .trim();

  const start = cleaned.indexOf("[");
  const end = cleaned.lastIndexOf("]");
  if (start === -1 || end === -1 || end <= start) {
    throw new Error("Model did not return a JSON array of alternatives.");
  }

  const parsed = JSON.parse(cleaned.slice(start, end + 1)) as Array<{
    style?: string;
    text?: string;
    rationale?: string;
  }>;

  return parsed
    .filter((item) => item && typeof item.text === "string" && item.text.trim().length > 0)
    .slice(0, 3)
    .map((item, idx) => ({
      style: item.style || ["Concrete & Grounded", "Subtle & Poetic", "Conversational Hook"][idx] || "Alternative",
      text: item.text!.trim(),
      syllables: countLineSyllables(item.text!.trim()),
      rationale: item.rationale || "Humanized replacement preserving meter.",
    }));
}

/**
 * Smart deterministic local cliché & artifact scrub fallback used ONLY when a user clicks
 * "Offline Quick-Scrub" before downloading a Hugging Face model (or in browser preview).
 */
const DETERMINISTIC_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bneon lights\b/gi, "amber streetlights"],
  [/\bneon glow\b/gi, "brake-light glow"],
  [/\bneon signs\b/gi, "diner signs"],
  [/\bshadows dance\b/gi, "headlights sweep"],
  [/\bwhispering shadows\b/gi, "half-lit corners"],
  [/\blost in the shadows\b/gi, "stuck in the back booth"],
  [/\bwhispers? in the wind\b/gi, "screen door rattling loose"],
  [/\bechoes of the past\b/gi, "scratches on the dash"],
  [/\bechoes in the dark\b/gi, "footsteps down the hall"],
  [/\bsymphony of\b/gi, "steady hum of"],
  [/\btapestry of\b/gi, "patchwork of"],
  [/\bshattered glass\b/gi, "cracked windshield"],
  [/\bchasing ghosts\b/gi, "checking empty rooms"],
  [/\bchasing shadows\b/gi, "circling the block"],
  [/\bdancing in the dark\b/gi, "swaying by the stove"],
  [/\bwhile the city sleeps\b/gi, "past the 3 AM bus stop"],
  [/\bcity sleeps\b/gi, "avenue goes quiet"],
  [/\bfor the stars align\b/gi, "for green lights to turn"],
  [/\bstars align\b/gi, "green lights turn"],
  [/\brising from the ashes\b/gi, "stepping past the wreckage"],
  [/\brise from the ashes\b/gi, "walk out on steady feet"],
  [/\bdrowning in silence\b/gi, "hearing the radiator hum"],
  [/\bconcrete jungle\b/gi, "cracked downtown pavement"],
  [/\bvelvet night\b/gi, "humid July air"],
  [/\bvelvet sky\b/gi, "low overcast sky"],
  [/\belectric veins\b/gi, "restless pulse"],
  [/\blabyrinth of\b/gi, "tangle of"],
  [/\bcrimson sky\b/gi, "rust-red sky"],
  [/\bghosts of yesterday\b/gi, "keys left on the counter"],
  [/\btears like rain\b/gi, "salt on a wool sleeve"],
  [/\bfading embers\b/gi, "cold grey ashes"],
  [/\bembers glow\b/gi, "porch lights dim"],
  [/\bpaper crowns\b/gi, "borrowed coats"],
  [/\bhollow echo\b/gi, "empty stairwell"],
  [/\bdigital ghost\b/gi, "unread message thread"],
  [/\bscars on my soul\b/gi, "miles on my boots"],
  [/\bfire in my veins\b/gi, "coffee in my veins"],
  [/\bpieces of my heart\b/gi, "boxes by the door"],
  [/\bin the dead of night\b/gi, "half past two AM"],
  [/\bbroken wings\b/gi, "worn-out boots"],
  [/\bbreaking these chains\b/gi, "leaving my keys"],
  [/\bmidnight rain\b/gi, "cold November rain"],
  [/\bethereal\b/gi, "weightless"],
  [/\bkaleidoscope\b/gi, "stained-glass"],
  [/\bobsidian\b/gi, "wet-tar"],
  [/\bephemeral\b/gi, "short-lived"],
  [/\bsolitude\b/gi, "quiet rooms"],
  [/\bcacophony\b/gi, "clatter"],
  [/\blabyrinth\b/gi, "backstreet maze"],
  [/\bneon\b/gi, "sodium"],
];

const CLEAN_EDIT_REPLACEMENTS: Array<[RegExp, string]> = [
  [/\bmotherfucker\b/gi, "heavy hitter"],
  [/\bfucking\b/gi, "endless"],
  [/\bfucked\b/gi, "wrecked"],
  [/\bfuck\b/gi, "wreck"],
  [/\bbullshit\b/gi, "tall tales"],
  [/\bshitty\b/gi, "rotten"],
  [/\bshit\b/gi, "static"],
  [/\bbitches\b/gi, "vultures"],
  [/\bbitch\b/gi, "cold heart"],
  [/\basshole\b/gi, "deadbeat"],
  [/\bgoddamn\b/gi, "stone-cold"],
  [/\bdamn\b/gi, "cold"],
  [/\bhell\b/gi, "smoke"],
];

export function runDeterministicQuickScrub(lyrics: string, config: ScrubConfig): string {
  const sanitized = sanitizeLyricsLocal(
    lyrics,
    config.stripStyleTags,
    config.normalizePunctuation
  ).cleanedText;

  const locked = new Set(config.lockedLines);
  return sanitized
    .split(/\r?\n/)
    .map((line, idx) => {
      if (locked.has(idx) || /^\s*\[/.test(line) || !line.trim()) return line;
      let out = line;
      for (const [pattern, replacement] of DETERMINISTIC_REPLACEMENTS) {
        out = out.replace(pattern, (match) => preserveCase(match, replacement));
      }
      if (config.radioClean) {
        for (const [pattern, replacement] of CLEAN_EDIT_REPLACEMENTS) {
          out = out.replace(pattern, (match) => preserveCase(match, replacement));
        }
      }
      return out;
    })
    .join("\n");
}

export function generateDeterministicLineAlternatives(
  line: string,
  config: ScrubConfig
): LineAlternative[] {
  const cleanLine = sanitizeLyricsLocal(line, true, true).cleanedText;
  const scrubbed = runDeterministicQuickScrub(cleanLine, { ...config, lockedLines: [] });
  const base =
    scrubbed !== cleanLine
      ? scrubbed
      : cleanLine.replace(/\b(shadows|echoes|whispers|neon)\b/gi, "streetlights");

  const concrete =
    base !== cleanLine
      ? base
      : `${cleanLine.replace(/[.!?]+$/, "")} by the kitchen door`;

  const poeticCandidate = cleanLine
    .replace(/\bneon lights\b/gi, "pale porch lamps")
    .replace(/\bshadows dance\b/gi, "curtains drift")
    .replace(/\bshattered glass\b/gi, "chipped porcelain")
    .replace(/\bchasing ghosts\b/gi, "replaying tape")
    .replace(/\bcity sleeps\b/gi, "last train clears");
  const poetic =
    poeticCandidate !== cleanLine
      ? poeticCandidate
      : scrubbed.replace(/\b(the|my)\b/i, "this");

  const hookCandidate = cleanLine
    .replace(/\bneon lights\b/gi, "red taillights")
    .replace(/\bshadows dance\b/gi, "headlights roll")
    .replace(/\bwhispers in the wind\b/gi, "static on the dash")
    .replace(/\bechoes of the past\b/gi, "half-kept promises");
  const hooky =
    hookCandidate !== cleanLine
      ? hookCandidate
      : /\btonight\b$/i.test(scrubbed)
      ? scrubbed.replace(/\btonight$/i, "past midnight")
      : `${scrubbed.replace(/[,.;]+$/, "")}, still awake`;

  const unique = Array.from(new Set([concrete, poetic, hooky].map((s) => s.trim()).filter(Boolean)));
  while (unique.length < 3) {
    unique.push(`${base.replace(/[,.;]+$/, "")} (take ${unique.length + 1})`);
  }

  const styles = ["Concrete & Grounded", "Subtle & Poetic", "Conversational Hook"];
  const rationales = [
    "Replaces synthetic AI phrasing with tactile, real-world detail (offline preview — load an Apache-2.0 model in Model Vault for bespoke rewrites).",
    "Softens melodrama into understated, singable songwriter phrasing.",
    "Tightens vocal rhythm for natural breath and hook readability.",
  ];

  return unique.slice(0, 3).map((text, idx) => ({
    style: styles[idx] || "Alternative",
    text,
    syllables: countLineSyllables(text),
    rationale: rationales[idx] || "Cleaned alternative.",
  }));
}

function preserveCase(source: string, replacement: string): string {
  if (source[0] && source[0] === source[0].toUpperCase() && source[0] !== source[0].toLowerCase()) {
    return replacement[0].toUpperCase() + replacement.slice(1);
  }
  return replacement;
}
