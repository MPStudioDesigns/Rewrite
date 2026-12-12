import { describe, expect, it } from "vitest";
import {
  computeRhymeKey,
  countLineSyllables,
  countWordSyllables,
  detectStanzaRhymeLabels,
  parseSectionHeader,
} from "../engine/syllables";

describe("syllables & rhyme analyzer", () => {
  it("accurately counts tricky English songwriting words", () => {
    expect(countWordSyllables("night")).toBe(1);
    expect(countWordSyllables("fire")).toBe(2);
    expect(countWordSyllables("desire")).toBe(3);
    expect(countWordSyllables("memories")).toBe(3);
    expect(countWordSyllables("quiet")).toBe(2);
    expect(countWordSyllables("bottle")).toBe(2);
    expect(countWordSyllables("walked")).toBe(1);
    expect(countWordSyllables("faded")).toBe(2);
  });

  it("ignores section headers when counting line syllables", () => {
    expect(parseSectionHeader("[Verse 1]")).toBe("Verse 1");
    expect(parseSectionHeader("**Chorus:**")).toBe("Chorus");
    expect(countLineSyllables("[Chorus]")).toBe(0);
    expect(countLineSyllables("Rain hits the tin roof at two")).toBe(7);
  });

  it("detects AABB and ABAB stanza rhyme schemes", () => {
    const keysAabb = ["night", "light", "rain", "pain"].map((w) => computeRhymeKey(w));
    expect(detectStanzaRhymeLabels(keysAabb).scheme).toBe("AABB");

    const keysAbab = ["street", "night", "feet", "bright"].map((w) => computeRhymeKey(w));
    expect(detectStanzaRhymeLabels(keysAbab).scheme).toBe("ABAB");
  });
});
