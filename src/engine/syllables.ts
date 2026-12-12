const SYLLABLE_OVERRIDES: Record<string, number> = {
  fire: 2,
  desire: 3,
  wire: 2,
  tired: 2,
  hour: 2,
  our: 1,
  flower: 2,
  power: 2,
  tower: 2,
  every: 2,
  everything: 3,
  everyone: 3,
  somewhere: 2,
  nowhere: 2,
  forever: 3,
  different: 2,
  evening: 2,
  beautiful: 3,
  quiet: 2,
  riot: 2,
  radio: 3,
  neon: 2,
  real: 1,
  really: 2,
  poetry: 3,
  memory: 3,
  memories: 3,
  melody: 3,
  symphony: 3,
  silhouettes: 3,
  silhouette: 3,
  maybe: 2,
  baby: 2,
  crazy: 2,
  lonely: 2,
  only: 2,
  people: 2,
  little: 2,
  bottle: 2,
  middle: 2,
  simple: 2,
  table: 2,
  trouble: 2,
  double: 2,
  circle: 2,
  purple: 2,
  breathe: 1,
  breath: 1,
  clothes: 1,
  smiled: 1,
  called: 1,
  walked: 1,
  talked: 1,
  watched: 1,
  danced: 1,
  loved: 1,
  lived: 1,
  moved: 1,
  turned: 1,
  burned: 1,
  changed: 1,
  stayed: 1,
  played: 1,
  faded: 2,
  waited: 2,
  wanted: 2,
  needed: 2,
  started: 2,
  broken: 2,
  spoken: 2,
  open: 2,
  heaven: 2,
  seven: 2,
  eleven: 3,
  rhythm: 2,
  prism: 2,
  chasm: 2,
  world: 1,
  girl: 1,
  through: 1,
  thought: 1,
  though: 1,
  enough: 2,
  laugh: 1,
  night: 1,
  light: 1,
  heart: 1,
  eyes: 1,
  skies: 1,
  lies: 1,
  youre: 1,
  dont: 1,
  cant: 1,
  wont: 1,
  im: 1,
  ive: 1,
  id: 1,
  ill: 1,
  thats: 1,
  theres: 1,
  didnt: 2,
  doesnt: 2,
  couldnt: 2,
  wouldnt: 2,
  shouldnt: 2,
  isnt: 2,
  wasnt: 2,
  arent: 1,
  werent: 1,
  gonna: 2,
  wanna: 2,
  gotta: 2,
  kinda: 2,
  outta: 2,
  cuz: 1,
  til: 1,
};

const SECTION_HEADER_RE =
  /^\s*(?:\*{1,2}\s*)?\[([^\]]{1,64})\](?:\s*:?\s*\*{1,2})?\s*$|^\s*(?:\*{1,2}\s*)?(intro|verse(?:\s*\d+)?|pre-?chorus|chorus(?:\s*\d+)?|post-?chorus|bridge|hook|outro|refrain|interlude)\s*:?\s*(?:\*{1,2})?\s*$/i;

export function parseSectionHeader(line: string): string | null {
  const match = line.match(SECTION_HEADER_RE);
  if (!match) return null;
  return (match[1] || match[2] || "").trim();
}

export function countWordSyllables(rawWord: string): number {
  const clean = rawWord.toLowerCase().replace(/[^a-z']/g, "");
  if (!clean) return 0;

  const noApos = clean.replace(/'/g, "");
  if (SYLLABLE_OVERRIDES[noApos] !== undefined) {
    return SYLLABLE_OVERRIDES[noApos];
  }

  if (noApos.length <= 3) return 1;

  let word = noApos;
  // Trailing silent -e (unless -le preceded by consonant)
  if (word.endsWith("e") && !word.endsWith("le") && !word.endsWith("ye")) {
    word = word.slice(0, -1);
  }
  // Silent -ed unless preceded by t or d
  if (
    word.endsWith("ed") &&
    word.length > 3 &&
    !word.endsWith("ted") &&
    !word.endsWith("ded")
  ) {
    word = word.slice(0, -2);
  }
  // Silent -es unless sibilant
  if (
    word.endsWith("es") &&
    word.length > 3 &&
    !/(?:s|z|x|ch|sh|g|c)es$/.test(word)
  ) {
    word = word.slice(0, -2);
  }

  const vowelGroups = word.match(/[aeiouy]+/g);
  let count = vowelGroups ? vowelGroups.length : 1;

  // Common hiatus patterns that split across syllables (ia, io, ua, eo, ie inside word)
  if (/(?:ia|io|ua|eo|iu|uo)/.test(word) && !/(?:tion|sion|cious|tious)/.test(word)) {
    count += 1;
  }
  // Consonant + le ending adds a syllable (bottle, little, candle)
  if (/[^aeiouy]le$/.test(noApos)) {
    count += 1;
  }

  return Math.max(1, count);
}

export function countLineSyllables(line: string): number {
  if (!line.trim() || parseSectionHeader(line)) return 0;
  // Remove inline ad-lib markers in parens only if empty; keep sung backing vocals
  const words = line
    .replace(/[-—–/]/g, " ")
    .split(/\s+/)
    .filter(Boolean);
  return words.reduce((acc, w) => acc + countWordSyllables(w), 0);
}

export function getLastLyricWord(line: string): string | null {
  const cleaned = line
    .replace(/\([^)]*\)\s*$/, "") // ignore trailing parenthetical ad-lib for primary end-rhyme
    .trim();
  const tokens = cleaned.match(/[A-Za-z']+/g);
  if (!tokens || tokens.length === 0) return null;
  return tokens[tokens.length - 1].toLowerCase().replace(/^'+|'+$/g, "");
}

/**
 * Extracts a phonetic-ish tail signature from an English word for fast, reliable
 * end-rhyme grouping (perfect rhymes & close lyric slant rhymes).
 */
export function computeRhymeKey(rawWord: string | null): string | null {
  if (!rawWord) return null;
  let w = rawWord.toLowerCase().replace(/[^a-z]/g, "");
  if (w.length < 2) return w || null;

  // Normalize common English rhyme spelling equivalences
  w = w
    .replace(/ight$/, "ite")
    .replace(/igh$/, "ie")
    .replace(/eigh$/, "ay")
    .replace(/ough$/, "o")
    .replace(/ould$/, "ood")
    .replace(/tion$/, "shun")
    .replace(/sion$/, "shun")
    .replace(/ck$/, "k")
    .replace(/ph/, "f")
    .replace(/kn/, "n")
    .replace(/wr/, "r")
    .replace(/mb$/, "m")
    .replace(/ll$/, "l")
    .replace(/ss$/, "s")
    .replace(/ee([a-z]?)$/, "ea$1")
    .replace(/y$/, "ie");

  // Take from the last stressed vowel cluster to the end of the word
  const withoutSilentE =
    w.length > 3 && w.endsWith("e") && !/[aeiou]e$/.test(w)
      ? w.slice(0, -1)
      : w;

  const match = withoutSilentE.match(/([aeiouy]+[bcdfghjklmnpqrstvwxz]*)$/);
  if (match) {
    // Keep silent-e hint if it changes vowel length (e.g., fate vs fat)
    const suffix = w.endsWith("e") && withoutSilentE !== w ? `${match[1]}e` : match[1];
    return suffix;
  }

  return w.slice(-3);
}

export function detectStanzaRhymeLabels(
  rhymeKeys: Array<string | null>
): { labels: Array<string | null>; scheme: string } {
  const keyToLetter = new Map<string, string>();
  const keyCounts = new Map<string, number>();

  for (const k of rhymeKeys) {
    if (k) keyCounts.set(k, (keyCounts.get(k) || 0) + 1);
  }

  let nextCode = 65; // 'A'
  const labels: Array<string | null> = [];

  for (const k of rhymeKeys) {
    if (!k) {
      labels.push(null);
      continue;
    }
    let letter = keyToLetter.get(k);
    if (!letter) {
      letter = String.fromCharCode(nextCode);
      nextCode = nextCode < 90 ? nextCode + 1 : 65;
      keyToLetter.set(k, letter);
    }
    labels.push(letter);
  }

  const scheme = labels.filter(Boolean).join("");
  return { labels, scheme: scheme || "Free" };
}
